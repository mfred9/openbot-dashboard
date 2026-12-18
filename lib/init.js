// Inicialização automática da D1 na primeira utilização autenticada.
// A Console D1 rejeita schema multi-statement, por isso cada statement de
// schema.sql é enviado separadamente via REST. schema.sql continua a ser a
// única fonte das tabelas e do seed.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { d1Query } = require('./d1');

const SCHEMA_PATH = path.join(__dirname, '..', 'schema.sql');
const SEED_VERSION = '1.0';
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

module.exports = { ensureInitialized, splitSqlStatements };
