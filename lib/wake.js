// Wake Fase 1 v4 — núcleo inativo por omissão, sem cron nem chamadas
// externas ligadas. Só avança com ambos os kill switches ligados:
// env WAKE_ENABLED='1' E wake_control.enabled=1. Qualquer dúvida bloqueia.
// Adapters externos (InstaBox/webhook) são injetados por quem ativar;
// este módulo nunca os cria nem guarda segredos.
const crypto = require('crypto');

const AGENT_PROVIDER = {
  Coordenador: ['Gemini', 'gemini-flash-lite-latest'],
  Programador: ['OpenRouter', 'z-ai/glm-5.3:free'],
  Revisor: ['NVIDIA', 'z-ai/glm-5.3-flash'],
  Investigador: ['Gemini', 'gemini-flash-lite-latest'],
};
const ACTIVE_STATES = ['claimed', 'wake_requested', 'waiting_online', 'webhook_sent', 'waiting_quota'];
const QUOTA_MAX_AGE_S = 900; // snapshot available com mais de 15 min bloqueia
const LEASE_S = 600;

function verifyWebhookSignature({ secret, timestamp, body, signature, now }) {
  if (!secret || !signature || !Number.isFinite(timestamp)) return false;
  if (Math.abs(now - timestamp) > 300) return false;
  const expected = crypto.createHmac('sha256', secret)
    .update(`${timestamp}.${body}`).digest('hex');
  const a = Buffer.from(expected), b = Buffer.from(String(signature));
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

async function killSwitchesOn(query, env) {
  if (!env || env.WAKE_ENABLED !== '1') return false;
  try {
    const rows = await query('SELECT enabled FROM wake_control WHERE id=1');
    return rows.length === 1 && rows[0].enabled === 1;
  } catch { return false; }
}

async function latestQuota(query, provider, model) {
  const rows = await query(
    `SELECT * FROM quota_status WHERE provider=? AND model=?
     ORDER BY observed_at DESC LIMIT 1`, [provider, model]);
  return rows[0] || null;
}

function quotaOk(q, now) {
  return !!q && q.state === 'available'
    && now - q.observed_at >= 0 && now - q.observed_at <= QUOTA_MAX_AGE_S
    && (q.reset_at == null || q.reset_at <= now);
}

// Revalidação completa de um cartão/aprovação. Devolve {ok} ou {ok:false, reason, quota}.
async function validateCard(query, cardId, approvalId, now) {
  const cards = await query('SELECT * FROM cards WHERE id=?', [cardId]);
  const card = cards[0];
  if (!card) return { ok: false, reason: 'cartao_inexistente' };
  if (!['sprint', 'em_curso'].includes(card.column_name)) return { ok: false, reason: 'coluna_invalida' };
  if (!String(card.acceptance_criteria || '').trim()) return { ok: false, reason: 'sem_criterios' };
  const mapped = AGENT_PROVIDER[card.agent];
  if (!mapped) return { ok: false, reason: 'agente_fora_allowlist' };
  const ap = await query(
    "SELECT id FROM approvals WHERE id=? AND card_id=? AND kind='sprint' AND status='active'",
    [approvalId, cardId]);
  if (!ap.length) return { ok: false, reason: 'aprovacao_nao_ativa' };
  const other = await query(
    "SELECT id FROM cards WHERE column_name='em_curso' AND id<>?", [cardId]);
  if (other.length) return { ok: false, reason: 'outro_em_curso' };
  const [provider, model] = mapped;
  const quota = await latestQuota(query, provider, model);
  if (!quotaOk(quota, now)) return { ok: false, reason: 'quota', quota, card, provider, model };
  return { ok: true, card, provider, model, quota };
}

async function transition(query, id, from, to, now, sets = {}, params = []) {
  const extra = Object.keys(sets).map((k) => `, ${k}=?`).join('');
  const rows = await query(
    `UPDATE wake_jobs_v2 SET state=?, updated_at=?, lease_expires_at=?${extra}
     WHERE id=? AND state=? RETURNING id`,
    [to, now, now + LEASE_S, ...Object.values(sets), ...params, id, from]);
  return rows.length === 1;
}

async function claim(query, v, approvalId, now) {
  const dedupe = `wake:${v.card.id}:${approvalId}`;
  const id = 'wake-' + crypto.randomUUID();
  await query(
    `INSERT OR IGNORE INTO wake_jobs_v2
     (id,card_id,approval_id,dedupe_key,agent,provider,model,state,quota_observed_at,created_at,updated_at,lease_expires_at)
     VALUES (?,?,?,?,?,?,?,'claimed',?,?,?,?)`,
    [id, v.card.id, approvalId, dedupe, v.card.agent, v.provider, v.model,
     v.quota.observed_at, now, now, now + LEASE_S]);
  const rows = await query('SELECT * FROM wake_jobs_v2 WHERE dedupe_key=?', [dedupe]);
  return rows[0];
}

async function recordWebhookEvent(query, { eventId, nonce, cardId, approvalId, now }) {
  const rows = await query(
    `INSERT OR IGNORE INTO webhook_events
     (event_id,nonce,card_id,approval_id,status,received_at,expires_at)
     VALUES (?,?,?,?,'received',?,?) RETURNING event_id`,
    [eventId, nonce, cardId, approvalId, now, now + 7 * 86400]);
  return rows.length === 1 ? 'received' : 'rejected_replay';
}

// Uma execução curta. adapters: { instabox: {wake(), status()}, webhook: {send(job)} }
async function advance(query, { now, env, adapters }) {
  if (!(await killSwitchesOn(query, env))) return { action: 'blocked', reason: 'kill_switch' };
  if (!adapters || !adapters.instabox || !adapters.webhook) {
    return { action: 'blocked', reason: 'sem_adapters' };
  }

  // Recuperar leases expirados sem repetir chamadas externas.
  const expired = await query(
    `SELECT * FROM wake_jobs_v2 WHERE state IN (${ACTIVE_STATES.map(() => '?').join(',')})
     AND lease_expires_at < ?`, [...ACTIVE_STATES, now]);
  for (const job of expired) {
    const to = job.state === 'claimed' || job.state === 'waiting_quota' ? 'failed' : 'unknown';
    await transition(query, job.id, job.state, to, now, { error_code: 'lease_expirado' });
    return { action: 'recovered', job: job.id, to };
  }

  const active = await query(
    `SELECT * FROM wake_jobs_v2 WHERE state IN (${ACTIVE_STATES.map(() => '?').join(',')})
     ORDER BY created_at LIMIT 1`, ACTIVE_STATES);
  let job = active[0] || null;

  if (job && job.state === 'waiting_quota') {
    const v = await validateCard(query, job.card_id, job.approval_id, now);
    if (!v.ok) return { action: 'waiting_quota', reason: v.reason };
    if (!(v.quota.observed_at > (job.blocked_quota_observed_at || 0))) {
      return { action: 'waiting_quota', reason: 'snapshot_nao_posterior' };
    }
    const ok = await transition(query, job.id, 'waiting_quota', 'claimed', now,
      { quota_observed_at: v.quota.observed_at, blocked_quota_observed_at: null, error_code: null });
    if (!ok) return { action: 'blocked', reason: 'transicao_perdida' };
    job = { ...job, state: 'claimed' };
  }

  if (job && job.state === 'waiting_online') {
    const st = await adapters.instabox.status();
    if (!st || st.online !== true) return { action: 'waiting_online' };
    const eventId = 'evt-' + crypto.randomUUID();
    const ok = await transition(query, job.id, 'waiting_online', 'webhook_sent', now,
      { event_id: eventId });
    if (!ok) return { action: 'blocked', reason: 'transicao_perdida' };
    try {
      await adapters.webhook.send({ ...job, event_id: eventId });
    } catch {
      await transition(query, job.id, 'webhook_sent', 'unknown', now,
        { error_code: 'webhook_ambiguo' });
      return { action: 'unknown', job: job.id, reason: 'webhook_ambiguo' };
    }
    await transition(query, job.id, 'webhook_sent', 'completed', now);
    return { action: 'completed', job: job.id, event_id: eventId };
  }

  if (job && ['wake_requested', 'webhook_sent'].includes(job.state)) {
    return { action: 'blocked', reason: 'estado_sem_retry', state: job.state };
  }

  if (!job) {
    const candidates = await query(
      `SELECT c.id AS card_id, a.id AS approval_id FROM cards c
       JOIN approvals a ON a.card_id=c.id AND a.kind='sprint' AND a.status='active'
       WHERE c.column_name IN ('sprint','em_curso')
       ORDER BY c.created_at LIMIT 20`);
    for (const cand of candidates) {
      const v = await validateCard(query, cand.card_id, cand.approval_id, now);
      if (!v.ok) continue;
      job = await claim(query, v, cand.approval_id, now);
      if (job.state !== 'claimed') return { action: 'blocked', reason: 'job_existente', state: job.state };
      break;
    }
    if (!job) return { action: 'idle', reason: 'sem_cartao_elegivel' };
  }

  // job claimed: revalidar tudo imediatamente antes da chamada externa.
  const v = await validateCard(query, job.card_id, job.approval_id, now);
  if (!v.ok) {
    if (v.reason === 'quota') {
      await transition(query, job.id, 'claimed', 'waiting_quota', now,
        { blocked_quota_observed_at: v.quota ? v.quota.observed_at : 0, error_code: 'quota' });
      return { action: 'waiting_quota', job: job.id };
    }
    await transition(query, job.id, 'claimed', 'failed', now, { error_code: v.reason });
    return { action: 'failed', job: job.id, reason: v.reason };
  }
  const ok = await transition(query, job.id, 'claimed', 'wake_requested', now);
  if (!ok) return { action: 'blocked', reason: 'transicao_perdida' };
  let res;
  try {
    res = await adapters.instabox.wake(job);
  } catch {
    await transition(query, job.id, 'wake_requested', 'unknown', now,
      { error_code: 'wake_ambiguo' });
    return { action: 'unknown', job: job.id, reason: 'wake_ambiguo' };
  }
  if (res && (res.accepted === true || res.alreadyOnline === true)) {
    await transition(query, job.id, 'wake_requested', 'waiting_online', now,
      { error_code: res.alreadyOnline ? 'already_online' : null });
    return { action: 'waiting_online', job: job.id, already_online: !!res.alreadyOnline };
  }
  if (res && res.definiteFailure === true) {
    await transition(query, job.id, 'wake_requested', 'failed', now,
      { error_code: 'wake_recusado' });
    return { action: 'failed', job: job.id, reason: 'wake_recusado' };
  }
  await transition(query, job.id, 'wake_requested', 'unknown', now,
    { error_code: 'wake_sem_confirmacao' });
  return { action: 'unknown', job: job.id, reason: 'wake_sem_confirmacao' };
}

module.exports = {
  AGENT_PROVIDER, ACTIVE_STATES, QUOTA_MAX_AGE_S,
  verifyWebhookSignature, killSwitchesOn, validateCard, transition,
  claim, recordWebhookEvent, advance,
};
