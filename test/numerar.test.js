const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');
const { migrateCardNumbers } = require('../lib/init.js');
const { matches } = require('../card-search.js');

const schema = fs.readFileSync(path.join(__dirname, '..', 'schema.sql'), 'utf8');
const adapter = (db) => async (sql, params = []) => {
  const st = db.prepare(sql);
  if (/^\s*(SELECT|PRAGMA|WITH)/i.test(sql) || /RETURNING/i.test(sql)) return st.all(...params);
  st.run(...params); return [];
};

test('backfill atómico por criação, índice antes, idempotente', async () => {
  const db = new DatabaseSync(':memory:');
  db.exec(`CREATE TABLE cards(id TEXT PRIMARY KEY,title TEXT,created_at TEXT);
    INSERT INTO cards VALUES('b','B','2026-12-18 10:00'),('a','A','2026-12-18 09:00'),('c','C','2026-12-18 10:00');`);
  await migrateCardNumbers(adapter(db));
  await migrateCardNumbers(adapter(db));
  const rows = db.prepare('SELECT id,number FROM cards ORDER BY number').all()
    .map((r) => [r.id, r.number]);
  assert.deepStrictEqual(rows, [['a', 1], ['b', 2], ['c', 3]]);
  assert.throws(() => db.prepare("INSERT INTO cards(id,title,number) VALUES('x','X',2)").run());
  assert.strictEqual(
    db.prepare("SELECT value FROM schema_meta WHERE key='card_number_counter'").get().value, '3');
});

test('contador atómico: atualizações concorrentes geram números distintos', async () => {
  const db = new DatabaseSync(':memory:'); db.exec(schema);
  const query = adapter(db);
  const next = () => query(
    `UPDATE schema_meta SET value = CAST(value AS INTEGER) + 1
     WHERE key='card_number_counter' RETURNING CAST(value AS INTEGER) AS n`);
  const [a, b] = await Promise.all([next(), next()]);
  assert.deepStrictEqual([a[0].n, b[0].n].sort((x, y) => x - y), [8, 9]);
  // contador nunca abaixo de MAX(number)
  assert.ok(Number(db.prepare(
    "SELECT value FROM schema_meta WHERE key='card_number_counter'").get().value) >= 9);
  assert.strictEqual(
    db.prepare("SELECT value FROM schema_meta WHERE key='seed_version'").get().value, '1.4');
});

test('pesquisa por número, título e number null', () => {
  const card = { title: 'Wake automático', number: 12 };
  assert.ok(matches(card, '#012')); assert.ok(matches(card, '12'));
  assert.ok(matches(card, '012')); assert.ok(matches(card, 'wake'));
  assert.ok(!matches(card, '13')); assert.ok(!matches(card, '#'));
  assert.ok(!matches({ title: 'X', number: null }, 'null'));
  assert.ok(!matches({ title: 'X', number: null }, '#'));
  assert.ok(matches({ title: 'X', number: null }, ''));
});

test('projeto obrigatório no handler (app inválido rejeitado)', async () => {
  process.env.DASH_PASSWORD = 'fake-test';
  const Module = require('module');
  const d1Query = async (sql) => {
    if (sql.includes('card_number_counter')) return [{ n: 30 }];
    if (sql.startsWith('SELECT * FROM cards')) return [{ id: 'c1', title: 'T', app: 'Outra', column_name: 'backlog' }];
    return [];
  };
  const orig = Module._load;
  Module._load = function (r, ...a) {
    if (r === '../lib/d1') return { d1Query };
    if (r === '../lib/init') return { ensureInitialized: async () => {} };
    if (r === '../lib/auth') return { isAuthed: () => true, checkPassword: () => false, expectedHash: () => 'x' };
    return orig.call(this, r, ...a);
  };
  try {
    delete require.cache[require.resolve('../api/cards.js')];
    const handler = require('../api/cards.js');
    const call = async (body) => {
      const res = { setHeader() {}, end(s) { this.body = JSON.parse(s); } };
      await handler({ method: 'POST', body, query: {} }, res); return res;
    };
    assert.strictEqual((await call({ action: 'create', title: 'X' })).statusCode, 400);
    assert.strictEqual((await call({ action: 'create', title: 'X', app: 'Inventado' })).statusCode, 400);
    assert.strictEqual((await call({ action: 'create', title: 'X', app: 'Treino App' })).body.number, 30);
    assert.strictEqual((await call({ action: 'update', id: 'c1', title: 'Y', app: '' })).statusCode, 400);
  } finally { Module._load = orig; }
});
