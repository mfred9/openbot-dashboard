// API única do dashboard v1.4. Regras de segurança validadas no servidor.
const { d1Query } = require('../lib/d1');
const { ensureInitialized } = require('../lib/init');
const { isAuthed, checkPassword, expectedHash } = require('../lib/auth');

const COLUMNS = ['backlog', 'sprint', 'em_curso', 'revisao', 'pronto_deploy', 'publicado', 'concluido_decidido', 'bloqueado'];
const APPS = ['Painel Solar', 'Treino App', 'OpenBot/Infra', 'Outra'];
const TYPES = ['correcao', 'melhoria', 'teste', 'infra', 'investigacao'];
const PRIORITIES = ['alta', 'media', 'baixa'];
const EFFORTS = ['S', 'M', 'L'];
const AGENTS = ['', 'Coordenador', 'Programador', 'Revisor', 'Investigador'];

function send(res, status, body) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}
function fail(res, status, error) { send(res, status, { ok: false, error }); }
function clean(v, max = 2000) { return String(v == null ? '' : v).trim().slice(0, max); }
function pick(v, allowed, fallback) { return allowed.includes(v) ? v : fallback; }

async function history(cardId, actor, action, detail) {
  await d1Query('INSERT INTO card_history (card_id, actor, action, detail) VALUES (?,?,?,?)',
    [cardId, clean(actor, 60) || 'Fred', action, clean(detail, 1000)]);
}

async function getCard(id) {
  const rows = await d1Query('SELECT * FROM cards WHERE id = ?', [id]);
  return rows[0] || null;
}

// Regras: Sprint exige aprovação Fred + critérios; Pronto e
// Concluído/Decidido exigem evidência; Publicado exige aprovação deploy
// + evidência; só 1 Em curso.
async function validateMove(card, target) {
  if (!COLUMNS.includes(target)) return 'Coluna inválida.';
  if (target === 'sprint') {
    if (!clean(card.acceptance_criteria)) return 'Sem critérios de aceitação não entra no Sprint.';
    const ap = await d1Query("SELECT id FROM approvals WHERE card_id=? AND kind='sprint' AND status='active'", [card.id]);
    if (!ap.length) return 'Sem aprovação do Fred não entra no Sprint.';
  }
  if (target === 'pronto_deploy') {
    const ev = await d1Query('SELECT id FROM evidence WHERE card_id=? LIMIT 1', [card.id]);
    if (!ev.length) return 'Sem evidência de teste não entra em Pronto para deploy.';
  }
  if (target === 'concluido_decidido') {
    const ev = await d1Query('SELECT id FROM evidence WHERE card_id=? LIMIT 1', [card.id]);
    if (!ev.length) return 'Sem evidência não fica Concluído/Decidido.';
  }
  if (target === 'publicado') {
    const ap = await d1Query("SELECT id FROM approvals WHERE card_id=? AND kind='deploy' AND status='active'", [card.id]);
    if (!ap.length) return 'Deploy de produção só com aprovação explícita do Fred.';
    const ev = await d1Query('SELECT id FROM evidence WHERE card_id=? LIMIT 1', [card.id]);
    if (!ev.length) return 'Sem evidência não fica Publicado.';
  }
  if (target === 'em_curso') {
    const cur = await d1Query("SELECT id, title FROM cards WHERE column_name='em_curso' AND id<>?", [card.id]);
    if (cur.length) return `Já há um cartão Em curso: ${cur[0].title}`;
  }
  return null;
}

module.exports = async (req, res) => {
  try {
    if (!process.env.DASH_PASSWORD) return fail(res, 503, 'DASH_PASSWORD não configurada. Acesso fechado.');

    const body = req.method === 'POST' ? (typeof req.body === 'object' && req.body ? req.body : JSON.parse(req.body || '{}')) : {};
    const action = clean(body.action || (req.query && req.query.action) || 'list', 40);

    if (action === 'login') {
      if (!checkPassword(body.password)) return fail(res, 401, 'Password errada.');
      res.setHeader('Set-Cookie', `dash_auth=${expectedHash()}; HttpOnly; Secure; SameSite=Lax; Path=/; Max-Age=2592000`);
      return send(res, 200, { ok: true });
    }
    if (!isAuthed(req)) return fail(res, 401, 'Não autenticado.');

    // Primeira utilização autenticada: cria tabelas + seed D1 a partir de
    // schema.sql. Nas seguintes, a marca seed_version torna isto um no-op.
    await ensureInitialized();

    if (action === 'list') {
      const [cards, evidence, approvals, hist, agents, machine, quotas] = await Promise.all([
        d1Query('SELECT * FROM cards ORDER BY priority, created_at'),
        d1Query('SELECT * FROM evidence ORDER BY created_at DESC'),
        d1Query('SELECT * FROM approvals'),
        d1Query('SELECT * FROM card_history ORDER BY created_at DESC, id DESC LIMIT 500'),
        d1Query('SELECT * FROM agents ORDER BY name'),
        d1Query('SELECT * FROM machine_status WHERE id=1'),
        d1Query('SELECT * FROM quota_snapshots ORDER BY created_at DESC LIMIT 20'),
      ]);
      return send(res, 200, { ok: true, version: '1.4', cards, evidence, approvals, history: hist, agents, machine: machine[0] || null, quotas });
    }

    if (action === 'create') {
      const title = clean(body.title, 160);
      if (!title) return fail(res, 400, 'Título obrigatório.');
      if (!APPS.includes(body.app)) return fail(res, 400, 'Projeto obrigatório: selecionar Painel Solar, Treino App, OpenBot/Infra ou Outra.');
      const id = 'card-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 8);
      const column = pick(body.column_name, COLUMNS, 'backlog');
      const card = {
        id, title, description: clean(body.description), app: body.app,
        type: pick(body.type, TYPES, 'melhoria'), priority: pick(body.priority, PRIORITIES, 'media'),
        effort: pick(body.effort, EFFORTS, 'M'), agent: pick(body.agent, AGENTS, ''),
        column_name: 'backlog', acceptance_criteria: clean(body.acceptance_criteria),
        risks: clean(body.risks), blocked_reason: clean(body.blocked_reason, 300),
      };
      // Contador atómico em schema_meta: UPDATE...RETURNING serializa
      // criações simultâneas sem duplicar números.
      const counter = await d1Query(
        `UPDATE schema_meta SET value = CAST(value AS INTEGER) + 1, updated_at = datetime('now')
         WHERE key = 'card_number_counter' RETURNING CAST(value AS INTEGER) AS n`);
      if (!counter.length) return fail(res, 500, 'Contador de cartões não inicializado.');
      card.number = counter[0].n;
      await d1Query(
        `INSERT INTO cards (id,number,title,description,app,type,priority,effort,agent,column_name,acceptance_criteria,risks,blocked_reason)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)`,
        [card.id, card.number, card.title, card.description, card.app, card.type, card.priority, card.effort, card.agent, card.column_name, card.acceptance_criteria, card.risks, card.blocked_reason]);
      await history(id, body.actor, 'criado', `#${String(card.number).padStart(3, '0')} ${title}`);
      if (column !== 'backlog') {
        const err = await validateMove(card, column);
        if (err) return fail(res, 422, `Cartão criado em Backlog. ${err}`);
        await d1Query("UPDATE cards SET column_name=?, updated_at=datetime('now') WHERE id=?", [column, id]);
        await history(id, body.actor, 'movido', `backlog → ${column}`);
      }
      return send(res, 200, { ok: true, id, number: card.number });
    }

    const id = clean(body.id, 120);
    if (!id) return fail(res, 400, 'id obrigatório.');
    const card = await getCard(id);
    if (!card) return fail(res, 404, 'Cartão não encontrado.');

    if (action === 'update') {
      if (body.app !== undefined && !APPS.includes(body.app)) {
        return fail(res, 400, 'Projeto obrigatório: selecionar Painel Solar, Treino App, OpenBot/Infra ou Outra.');
      }
      const next = {
        title: clean(body.title, 160) || card.title,
        description: clean(body.description), app: pick(body.app, APPS, card.app),
        type: pick(body.type, TYPES, card.type), priority: pick(body.priority, PRIORITIES, card.priority),
        effort: pick(body.effort, EFFORTS, card.effort), agent: pick(body.agent, AGENTS, card.agent),
        acceptance_criteria: clean(body.acceptance_criteria), risks: clean(body.risks),
        blocked_reason: clean(body.blocked_reason, 300), quota_model: clean(body.quota_model, 200),
        version: clean(body.version, 60),
      };
      await d1Query(
        `UPDATE cards SET title=?,description=?,app=?,type=?,priority=?,effort=?,agent=?,
         acceptance_criteria=?,risks=?,blocked_reason=?,quota_model=?,version=?,updated_at=datetime('now') WHERE id=?`,
        [next.title, next.description, next.app, next.type, next.priority, next.effort, next.agent,
         next.acceptance_criteria, next.risks, next.blocked_reason, next.quota_model, next.version, id]);
      await history(id, body.actor, 'editado', next.title);
      return send(res, 200, { ok: true });
    }

    if (action === 'move') {
      const target = clean(body.column_name, 40);
      const err = await validateMove(card, target);
      if (err) return fail(res, 422, err);
      const reason = target === 'bloqueado' ? clean(body.blocked_reason, 300) : card.blocked_reason;
      await d1Query("UPDATE cards SET column_name=?, blocked_reason=?, updated_at=datetime('now') WHERE id=?", [target, reason, id]);
      await history(id, body.actor, 'movido', `${card.column_name} → ${target}${clean(body.detail, 300) ? ': ' + clean(body.detail, 300) : ''}`);
      return send(res, 200, { ok: true });
    }

    if (action === 'approve' || action === 'revoke_approval') {
      const kind = pick(body.kind, ['sprint', 'deploy'], '');
      if (!kind) return fail(res, 400, 'Tipo de aprovação inválido.');
      if (clean(body.approved_by, 60) !== 'Fred') return fail(res, 403, 'Só o Fred aprova/revoga Sprint/deploy.');
      const active = await d1Query(
        "SELECT id FROM approvals WHERE card_id=? AND kind=? AND status='active'", [id, kind]);
      if (action === 'revoke_approval') {
        if (!active.length) return fail(res, 422, 'Sem aprovação ativa para revogar.');
        await d1Query(
          "UPDATE approvals SET status='revoked', revoked_at=? WHERE id=? AND status='active'",
          [Math.floor(Date.now() / 1000), active[0].id]);
        await history(id, 'Fred', 'aprovação revogada', `${kind} #${active[0].id}`);
        return send(res, 200, { ok: true, revoked_id: active[0].id });
      }
      if (active.length) return send(res, 200, { ok: true, approval_id: active[0].id, already_active: true });
      const inserted = await d1Query(
        "INSERT INTO approvals (card_id, kind, approved_by, status) VALUES (?,?,?,'active') RETURNING id",
        [id, kind, 'Fred']);
      const newId = inserted[0] && inserted[0].id;
      // Aprovações revogadas anteriores ficam substituídas pela nova,
      // preservando histórico e gerando novo dedupe para o Wake.
      await d1Query(
        "UPDATE approvals SET status='superseded', superseded_by=? WHERE card_id=? AND kind=? AND status='revoked'",
        [newId, id, kind]);
      await history(id, 'Fred', 'aprovado', `${kind} #${newId}`);
      return send(res, 200, { ok: true, approval_id: newId });
    }

    if (action === 'evidence') {
      const summary = clean(body.summary, 1000);
      if (!summary) return fail(res, 400, 'Resumo da evidência obrigatório.');
      await d1Query('INSERT INTO evidence (card_id, kind, summary, link, created_by) VALUES (?,?,?,?,?)',
        [id, pick(body.kind, ['teste', 'relatorio', 'preview', 'outro'], 'teste'), summary,
         clean(body.link, 500), clean(body.actor, 60) || 'Revisor']);
      await history(id, body.actor, 'evidência', summary);
      return send(res, 200, { ok: true });
    }

    return fail(res, 400, 'Ação desconhecida.');
  } catch (e) {
    return fail(res, e.status || 500, e.message || 'Erro interno.');
  }
};
