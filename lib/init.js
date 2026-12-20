// Inicialização automática da D1 na primeira utilização autenticada.
// A Console D1 rejeita schema multi-statement, por isso cada statement de
// schema.sql é enviado separadamente via REST. schema.sql continua a ser a
// única fonte das tabelas e do seed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { d1Query } = require('./d1');

const SCHEMA_PATH = path.join(__dirname, '..', 'schema.sql');
const SEED_VERSION = '1.4';
let initPromise = null;

function splitSqlStatements(sql) {
  const statements = [];
  let current = '';
  let inString = false;
  let inLineComment = false;
  let inBlockComment = false;

  for (let i = 0; i < sql.length; i += 1) {
    const ch = sql[i];
    const next = sql[i + 1] || '';

    if (inLineComment) {
      if (ch === '\n') {
        inLineComment = false;
        current += ch;
      }
      continue;
    }
    if (inBlockComment) {
      if (ch === '*' && next === '/') {
        inBlockComment = false;
        i += 1;
      }
      continue;
    }
    if (inString) {
      current += ch;
      if (ch === "'") {
        if (next === "'") {
          current += next;
          i += 1;
        } else {
          inString = false;
        }
      }
      continue;
    }
    if (ch === '-' && next === '-') {
      inLineComment = true;
      i += 1;
      continue;
    }
    if (ch === '/' && next === '*') {
      inBlockComment = true;
      i += 1;
      continue;
    }
    if (ch === "'") {
      inString = true;
      current += ch;
      continue;
    }
    if (ch === ';') {
      // CREATE TRIGGER ... BEGIN ...; END; — não partir no ; interno.
      const begins = (current.match(/\bBEGIN\b/gi) || []).length;
      const ends = (current.match(/\bEND\b/gi) || []).length;
      if (/^\s*CREATE\s+TRIGGER\b/i.test(current) && begins > ends) {
        current += ch;
        continue;
      }
      const statement = current.trim();
      if (statement) statements.push(statement);
      current = '';
      continue;
    }
    current += ch;
  }

  const tail = current.trim();
  if (tail) statements.push(tail);
  return statements;
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function readMeta(query, key) {
  try {
    const rows = await query('SELECT value FROM schema_meta WHERE key = ?', [key]);
    return rows[0] ? rows[0].value : null;
  } catch (e) {
    if (/no such table:\s*schema_meta/i.test(e.message || '')) return null;
    throw e;
  }
}


// v1.2: revogação fiável de aprovações. Bases antigas têm
// UNIQUE(card_id,kind) sem status; reconstrói a tabela preservando ids e
// histórico. Corre antes do schema/seed_version: se falhar, a próxima
// utilização tenta outra vez. Recupera crash entre DROP e RENAME.
async function migrateApprovals(query) {
  const cols = await query('PRAGMA table_info(approvals)');
  if (!cols.length) {
    const pending = await query(
      "SELECT name FROM sqlite_master WHERE type='table' AND name='approvals_new'");
    if (pending.length) await query('ALTER TABLE approvals_new RENAME TO approvals');
    return;
  }
  if (cols.some((c) => c.name === 'status')) return;
  await query(`CREATE TABLE IF NOT EXISTS approvals_new (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    card_id TEXT NOT NULL REFERENCES cards(id),
    kind TEXT NOT NULL CHECK(kind IN ('sprint','deploy')),
    approved_by TEXT NOT NULL DEFAULT 'Fred',
    created_at TEXT NOT NULL DEFAULT (datetime('now')),
    status TEXT NOT NULL DEFAULT 'active' CHECK(status IN ('active','revoked','superseded')),
    revoked_at INTEGER CHECK(revoked_at IS NULL OR revoked_at >= 0),
    superseded_by INTEGER REFERENCES approvals(id)
  )`);
  await query(`INSERT OR IGNORE INTO approvals_new
    (id, card_id, kind, approved_by, created_at, status)
    SELECT id, card_id, kind, approved_by, created_at, 'active' FROM approvals`);
  await query('DROP TABLE approvals');
  await query('ALTER TABLE approvals_new RENAME TO approvals');
  await query(`CREATE UNIQUE INDEX IF NOT EXISTS idx_approvals_one_active
    ON approvals(card_id, kind) WHERE status = 'active'`);
  await query('CREATE INDEX IF NOT EXISTS idx_approvals_card ON approvals(card_id)');
}


// v1.4: numeração estável dos cartões (#001...). Backfill atómico numa
// só instrução por ordem de criação; contador atómico na API, nunca reutiliza.
async function migrateCardNumbers(query) {
  const cols = await query('PRAGMA table_info(cards)');
  if (!cols.length) return;
  if (!cols.some((c) => c.name === 'number')) {
    await query('ALTER TABLE cards ADD COLUMN number INTEGER');
  }
  // Índice único antes do backfill: duplicados impossíveis mesmo com
  // inicializações concorrentes (NULLs múltiplos são permitidos).
  await query('CREATE UNIQUE INDEX IF NOT EXISTS idx_cards_number ON cards(number)');
  // Backfill atómico numa só instrução: base MAX + posição por criação.
  await query(`WITH pending AS MATERIALIZED (
      SELECT id, ROW_NUMBER() OVER (ORDER BY created_at, id) AS rn
      FROM cards WHERE number IS NULL
    ), base AS MATERIALIZED (SELECT COALESCE(MAX(number),0) AS m FROM cards)
    UPDATE cards SET number = (SELECT m FROM base) + (SELECT rn FROM pending WHERE pending.id = cards.id)
    WHERE number IS NULL`);
  await query(`CREATE TABLE IF NOT EXISTS schema_meta (
    key TEXT PRIMARY KEY, value TEXT NOT NULL,
    updated_at TEXT NOT NULL DEFAULT (datetime('now')))`);
  const maxAfter = await query('SELECT COALESCE(MAX(number),0) AS m FROM cards');
  await query(
    `INSERT INTO schema_meta (key, value) VALUES ('card_number_counter', ?)
     ON CONFLICT(key) DO UPDATE SET value = MAX(CAST(value AS INTEGER), CAST(excluded.value AS INTEGER))`,
    [String(maxAfter[0] ? maxAfter[0].m : 0)]);
}

async function initialize(query) {
  const statements = splitSqlStatements(fs.readFileSync(SCHEMA_PATH, 'utf8'));
  const metaTable = statements.find((s) => /CREATE TABLE IF NOT EXISTS schema_meta\b/i.test(s));
  if (!metaTable) throw new Error('schema.sql sem tabela schema_meta.');

  if ((await readMeta(query, 'seed_version')) === SEED_VERSION) return;

  // Garante a tabela de controlo antes de reclamar a inicialização. Isto
  // evita duas instâncias serverless a aplicarem o seed ao mesmo tempo.
  await query(metaTable);
  if ((await readMeta(query, 'seed_version')) === SEED_VERSION) return;

  const token = `${Date.now()}:${crypto.randomUUID()}`;
  await query(
    "INSERT OR IGNORE INTO schema_meta (key, value, updated_at) VALUES ('seed_claim', ?, datetime('now'))",
    [token]
  );
  let claim = await readMeta(query, 'seed_claim');

  if (claim !== token) {
    // Outra instância está a inicializar: espera pela conclusão. Se a
    // reclamação ficar órfã por falha/timeout, assume-a após 60 segundos.
    for (let attempt = 0; attempt < 50; attempt += 1) {
      await sleep(200);
      if ((await readMeta(query, 'seed_version')) === SEED_VERSION) return;
      claim = await readMeta(query, 'seed_claim');
      if (!claim) break;
      const claimedAt = Number(String(claim).split(':')[0]);
      if (Number.isFinite(claimedAt) && Date.now() - claimedAt > 60000) {
        await query(
          "UPDATE schema_meta SET value = ?, updated_at = datetime('now') WHERE key = 'seed_claim' AND value = ?",
          [token, claim]
        );
        claim = await readMeta(query, 'seed_claim');
        break;
      }
    }
    if (claim !== token) {
      if ((await readMeta(query, 'seed_version')) === SEED_VERSION) return;
      if (claim) {
        const e = new Error('Inicialização D1 em curso. Tenta novamente.');
        e.status = 503;
        throw e;
      }
      await query(
        "INSERT OR IGNORE INTO schema_meta (key, value, updated_at) VALUES ('seed_claim', ?, datetime('now'))",
        [token]
      );
      claim = await readMeta(query, 'seed_claim');
      if (claim !== token) {
        const e = new Error('Inicialização D1 em curso. Tenta novamente.');
        e.status = 503;
        throw e;
      }
    }
  }

  try {
    await migrateApprovals(query);
    await migrateCardNumbers(query);
    // Reutiliza schema.sql integralmente, um statement de cada vez. Os
    // INSERT OR IGNORE / WHERE NOT EXISTS do seed tornam uma retoma segura.
    for (const statement of statements) {
      await query(statement);
    }
    await query("DELETE FROM schema_meta WHERE key = 'seed_claim' AND value = ?", [token]);
  } catch (e) {
    await query("DELETE FROM schema_meta WHERE key = 'seed_claim' AND value = ?", [token]).catch(() => {});
    throw e;
  }
}

function ensureInitialized(query = d1Query) {
  if (!initPromise) {
    initPromise = initialize(query).catch((e) => {
      initPromise = null;
      throw e;
    });
  }
  return initPromise;
}

module.exports = { ensureInitialized, splitSqlStatements, migrateApprovals, migrateCardNumbers };
