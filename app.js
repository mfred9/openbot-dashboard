'use strict';
const COLUMNS = [
  ['backlog', 'Backlog'], ['sprint', 'Sprint'],
  ['em_curso', 'Em curso'], ['revisao', 'Revisão/Teste'],
  ['pronto_deploy', 'Pronto para deploy'], ['publicado', 'Publicado'],
  ['concluido_decidido', 'Concluído/Decidido'], ['bloqueado', 'Bloqueado'],
];
const APPS = ['Painel Solar', 'Treino App', 'OpenBot/Infra', 'Outra'];
const APP_COLORS = { 'Painel Solar': '#fbbf24', 'Treino App': '#34d399', 'OpenBot/Infra': '#38bdf8', 'Outra': '#94a3b8' };
const fmtNumber = (n) => (n == null ? '#---' : '#' + String(n).padStart(3, '0'));
const PRIORITY_COLORS = { alta: '#f87171', media: '#fbbf24', baixa: '#94a3b8' };
const TYPES = ['correcao', 'melhoria', 'teste', 'infra', 'investigacao'];
const AGENTS = ['', 'Coordenador', 'Programador', 'Revisor', 'Investigador'];
let state = { cards: [], evidence: [], approvals: [], history: [] };
const expanded = new Set();
const $ = (id) => document.getElementById(id);
const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

async function api(payload) {
  const res = await fetch('/api/cards', {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok || data.ok === false) throw new Error(data.error || ('HTTP ' + res.status));
  return data;
}

function fillSelect(el, values, keepFirst) {
  const first = keepFirst ? el.options[0] : null;
  el.innerHTML = '';
  if (first) el.appendChild(first);
  values.forEach((v) => {
    const o = document.createElement('option');
    o.value = Array.isArray(v) ? v[0] : v;
    o.textContent = Array.isArray(v) ? v[1] : (v || '—');
    el.appendChild(o);
  });
}

async function load() {
  try {
    state = await api({ action: 'list' });
    $('login-box').hidden = true;
    $('filters').hidden = false;
    $('board').hidden = false;
    const m = state.machine;
    $('machine-line').textContent = m
      ? `Máquina: ${m.state} — ${m.detail || ''} · atualizado ${m.updated_at || ''}`
      : 'Estado da máquina desconhecido';
    render();
  } catch (e) {
    $('login-box').hidden = false;
    $('login-error').textContent = e.message;
    $('machine-line').textContent = 'Sessão necessária.';
  }
}

function filtered() {
  const app = $('f-app').value, agent = $('f-agent').value, pri = $('f-priority').value;
  const blockedOnly = $('f-blocked').checked;
  const q = $('f-search').value;
  return state.cards.filter((c) =>
    window.CardSearch.matches(c, q) &&
    (!app || c.app === app) && (!agent || c.agent === agent) &&
    (!pri || c.priority === pri) && (!blockedOnly || c.column_name === 'bloqueado'));
}

function approvalsFor(id) { return state.approvals.filter((a) => a.card_id === id && (!a.status || a.status === 'active')).map((a) => a.kind); }
function evidenceFor(id) { return state.evidence.filter((e) => e.card_id === id); }
function historyFor(id) { return state.history.filter((h) => h.card_id === id); }

function cardHtml(c) {
  const ap = approvalsFor(c.id), ev = evidenceFor(c.id), hist = historyFor(c.id);
  const open = expanded.has(c.id);
  let details = '';
  if (open) {
    details = `<div class="details">
      ${c.description ? `<p>${esc(c.description)}</p>` : ''}
      ${window.ReviewText.extractSection(c.description) ? `<p><strong>Claude/ChatGPT</strong></p><pre id="review-${esc(c.id)}" style="white-space:pre-wrap;user-select:text">${esc(window.ReviewText.extractSection(c.description))}</pre>` : ''}
      ${c.acceptance_criteria ? `<p><strong>Critérios:</strong> ${esc(c.acceptance_criteria)}</p>` : '<p class="error">Sem critérios de aceitação</p>'}
      ${c.risks ? `<p><strong>Riscos:</strong> ${esc(c.risks)}</p>` : ''}
      ${c.blocked_reason ? `<p><strong>Bloqueio:</strong> ${esc(c.blocked_reason)}</p>` : ''}
      ${c.quota_model ? `<p><strong>Quota/modelo:</strong> ${esc(c.quota_model)}</p>` : ''}
      <p><strong>Evidências (${ev.length})</strong></p>
      <ul>${ev.map((e) => `<li>${esc(e.summary)}${e.link ? ` <a href="${esc(e.link)}" target="_blank" rel="noopener">link</a>` : ''} <span class="muted">${esc(e.created_by)} · ${esc(e.created_at)}</span></li>`).join('') || '<li class="muted">Nenhuma</li>'}</ul>
      <div class="row"><input id="ev-${esc(c.id)}" placeholder="Nova evidência de teste" style="flex:1">
      <button type="button" data-act="evidence" data-id="${esc(c.id)}">Adicionar</button></div>
      <p><strong>Histórico</strong></p>
      <ul>${hist.slice(0, 12).map((h) => `<li>${esc(h.created_at)} · ${esc(h.actor)} · ${esc(h.action)}${h.detail ? ': ' + esc(h.detail) : ''}</li>`).join('') || '<li class="muted">Sem histórico</li>'}</ul>
      <div class="actions">
        <select id="move-${esc(c.id)}">${COLUMNS.map(([v, l]) => `<option value="${v}"${v === c.column_name ? ' selected' : ''}>${l}</option>`).join('')}</select>
        <button type="button" data-act="move" data-id="${esc(c.id)}">Mover</button>
        <button type="button" class="secondary" data-act="edit" data-id="${esc(c.id)}">Editar</button>
        ${window.ReviewText.extractSection(c.description) ? `<button type="button" class="secondary" data-act="copy-review" data-id="${esc(c.id)}">Copiar texto Claude/ChatGPT</button>` : ''}
        ${ap.includes('sprint')
          ? `<button type="button" class="secondary" data-act="revoke-sprint" data-id="${esc(c.id)}">Revogar Sprint (Fred)</button>`
          : `<button type="button" class="secondary" data-act="approve-sprint" data-id="${esc(c.id)}">Aprovar Sprint (Fred)</button>`}
        ${ap.includes('deploy')
          ? `<button type="button" class="secondary" data-act="revoke-deploy" data-id="${esc(c.id)}">Revogar deploy (Fred)</button>`
          : `<button type="button" class="secondary" data-act="approve-deploy" data-id="${esc(c.id)}">Aprovar deploy (Fred)</button>`}
      </div>
      <p class="error" id="err-${esc(c.id)}"></p>
    </div>`;
  }
  const color = APP_COLORS[c.app] || '#f87171';
  return `<article class="card ${esc(c.priority)}" style="border-left-color:${color}">
    <h3 data-act="toggle" data-id="${esc(c.id)}"><span class="muted">${fmtNumber(c.number)}</span> ${esc(c.title)}</h3>
    <div class="meta">
      <span class="badge" style="border:1px solid ${color};color:${color}">${esc(APPS.includes(c.app) ? c.app : 'Sem projeto')}</span><span class="badge" style="border:1px solid ${PRIORITY_COLORS[c.priority] || '#94a3b8'};color:${PRIORITY_COLORS[c.priority] || '#94a3b8'}">${esc(c.priority)}</span>
      <span class="badge">${esc(c.effort)}</span>${c.agent ? `<span class="badge">${esc(c.agent)}</span>` : ''}
      ${ap.includes('sprint') ? '<span class="badge ok">Sprint aprovado</span>' : ''}
      ${ap.includes('deploy') ? '<span class="badge ok">Deploy aprovado</span>' : ''}
      ${ev.length ? `<span class="badge ok">${ev.length} evidência(s)</span>` : ''}
      ${c.column_name === 'bloqueado' ? '<span class="badge block">Bloqueado</span>' : ''}
    </div>${details}</article>`;
}

function render() {
  const cards = filtered();
  $('board').innerHTML = COLUMNS.map(([value, label]) => {
    const inCol = cards.filter((c) => c.column_name === value);
    return `<section class="column"><h2>${label} <span>${inCol.length}</span></h2>${inCol.map(cardHtml).join('') || '<p class="muted">—</p>'}</section>`;
  }).join('');
  $('status').textContent = `${cards.length} cartão(ões)`;
}

function openForm(card) {
  $('card-form-box').hidden = false;
  $('form-title').textContent = card ? 'Editar cartão' : 'Novo cartão';
  $('form-error').textContent = '';
  $('c-id').value = card ? card.id : '';
  $('c-title').value = card ? card.title : '';
  $('c-description').value = card ? card.description || '' : '';
  $('c-app').value = card ? card.app : '';
  $('c-type').value = card ? card.type : 'melhoria';
  $('c-priority').value = card ? card.priority : 'media';
  $('c-effort').value = card ? card.effort : 'M';
  $('c-agent').value = card ? card.agent || '' : '';
  $('c-column').value = card ? card.column_name : 'backlog';
  $('c-column').disabled = !!card;
  $('c-criteria').value = card ? card.acceptance_criteria || '' : '';
  $('c-risks').value = card ? card.risks || '' : '';
  $('c-blocked').value = card ? card.blocked_reason || '' : '';
  $('c-title').focus();
}

async function guard(id, fn) {
  try { await fn(); await load(); }
  catch (e) { const el = $('err-' + id); if (el) el.textContent = e.message; else $('status').textContent = e.message; }
}

document.addEventListener('DOMContentLoaded', () => {
  fillSelect($('f-app'), APPS, true);
  $('app-legend').innerHTML = 'Projetos: ' + APPS.map((a) =>
    `<span style="color:${APP_COLORS[a]}">● ${esc(a)}</span>`).join(' ');
  fillSelect($('f-agent'), AGENTS.filter(Boolean), true);
  fillSelect($('c-app'), APPS); $('c-app').insertAdjacentHTML('afterbegin', '<option value="">Selecionar projeto…</option>'); $('c-app').required = true; fillSelect($('c-type'), TYPES);
  fillSelect($('c-agent'), AGENTS); fillSelect($('c-column'), COLUMNS);
  ['f-app', 'f-agent', 'f-priority', 'f-blocked'].forEach((id) => $(id).addEventListener('change', render));
  $('f-search').addEventListener('input', render);

  $('login-btn').addEventListener('click', async () => {
    try {
      await api({ action: 'login', password: $('login-password').value });
      $('login-password').value = '';
      await load();
    } catch (e) { $('login-error').textContent = e.message; }
  });
  $('login-password').addEventListener('keydown', (e) => { if (e.key === 'Enter') $('login-btn').click(); });

  $('new-card-btn').addEventListener('click', () => openForm(null));
  $('form-cancel').addEventListener('click', () => { $('card-form-box').hidden = true; });
  $('card-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const id = $('c-id').value;
    if (!$('c-app').value) { $('form-error').textContent = 'Projeto obrigatório.'; return; }
    const payload = {
      action: id ? 'update' : 'create', id, actor: 'Fred',
      title: $('c-title').value, description: $('c-description').value,
      app: $('c-app').value, type: $('c-type').value, priority: $('c-priority').value,
      effort: $('c-effort').value, agent: $('c-agent').value, column_name: $('c-column').value,
      acceptance_criteria: $('c-criteria').value, risks: $('c-risks').value, blocked_reason: $('c-blocked').value,
    };
    try {
      await api(payload);
      $('card-form-box').hidden = true;
      await load();
    } catch (err) { $('form-error').textContent = err.message; await load(); }
  });

  $('board').addEventListener('click', (e) => {
    const el = e.target.closest('[data-act]');
    if (!el) return;
    const { act, id } = el.dataset;
    if (act === 'toggle') { expanded.has(id) ? expanded.delete(id) : expanded.add(id); render(); }
    if (act === 'edit') openForm(state.cards.find((c) => c.id === id));
    if (act === 'move') guard(id, () => api({ action: 'move', id, actor: 'Fred', column_name: $('move-' + id).value }));
    if (act === 'copy-review') {
      const card = state.cards.find((c) => c.id === id);
      const text = window.ReviewText.build(card, evidenceFor(id));
      const done = () => { const el = $('err-' + id); if (el) { el.textContent = 'Copiado ✓'; el.style.color = '#34d399'; } };
      const failCopy = () => {
        const pre = $('review-' + id);
        if (pre) {
          const range = document.createRange(); range.selectNodeContents(pre);
          const sel = window.getSelection(); sel.removeAllRanges(); sel.addRange(range);
        }
        const el = $('err-' + id);
        if (el) { el.textContent = 'Cópia automática falhou: texto selecionado, copia manualmente.'; el.style.color = '#fbbf24'; }
      };
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text).then(done).catch(failCopy);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text; document.body.appendChild(ta); ta.select();
        try { document.execCommand('copy') ? done() : failCopy(); } catch { failCopy(); }
        ta.remove();
      }
    }
    if (act === 'approve-sprint') guard(id, () => api({ action: 'approve', id, kind: 'sprint', approved_by: 'Fred' }));
    if (act === 'approve-deploy') guard(id, () => api({ action: 'approve', id, kind: 'deploy', approved_by: 'Fred' }));
    if (act === 'revoke-sprint') guard(id, () => api({ action: 'revoke_approval', id, kind: 'sprint', approved_by: 'Fred' }));
    if (act === 'revoke-deploy') guard(id, () => api({ action: 'revoke_approval', id, kind: 'deploy', approved_by: 'Fred' }));
    if (act === 'evidence') guard(id, () => api({ action: 'evidence', id, actor: 'Revisor', summary: $('ev-' + id).value }));
  });

  load();
});

// PWA: registar service worker e aplicar atualização sem ficar preso.
if ('serviceWorker' in navigator) {
  let refreshing = false;
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    if (refreshing) return;
    refreshing = true;
    location.reload();
  });
  window.addEventListener('load', async () => {
    try {
      const reg = await navigator.serviceWorker.register('/sw.js');
      reg.addEventListener('updatefound', () => {
        const worker = reg.installing;
        if (!worker) return;
        worker.addEventListener('statechange', () => {
          if (worker.state === 'installed' && navigator.serviceWorker.controller) {
            worker.postMessage('SKIP_WAITING');
          }
        });
      });
    } catch { /* PWA é melhoria progressiva; dashboard funciona sem SW. */ }
  });
}
