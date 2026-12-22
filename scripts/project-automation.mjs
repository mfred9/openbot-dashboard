// Automações 1,2,3,5 (sem alerta >24h). Corre em GitHub Actions.
// PROJECT_TOKEN: classic PAT scope project (secret do repo).
// GITHUB_TOKEN: reviewer Copilot + comentários no PR.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require('./automation-lib.js');
const M = require('./sp-metrics-lib.js');
const event = process.env.EVENT_NAME, action = process.env.EVENT_ACTION;
const payload = JSON.parse(process.env.PAYLOAD || '{}');
const repo = process.env.GITHUB_REPOSITORY;
async function gql(token, query, variables) {
  const r = await fetch('https://api.github.com/graphql', { method:'POST',
    headers:{ Authorization:`Bearer ${token}`, 'Content-Type':'application/json' },
    body: JSON.stringify({ query, variables }) });
  const j = await r.json();
  if (j.errors) throw new Error(JSON.stringify(j.errors));
  return j.data;
}
async function rest(path, method='GET', body) {
  const r = await fetch(`https://api.github.com${path}`, { method,
    headers:{ Authorization:`Bearer ${process.env.GITHUB_TOKEN}`, Accept:'application/vnd.github+json' },
    body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${method} ${path} ${r.status} ${await r.text()}`);
  return r.status === 204 ? null : r.json();
}
const pToken = process.env.PROJECT_TOKEN;
async function itemForIssue(number) {
  const [owner, name] = repo.split('/');
  const d = await gql(pToken, `query($o:String!,$n:String!,$num:Int!){repository(owner:$o,name:$n){issue(number:$num){id title url labels(first:20){nodes{name}} timelineItems(first:50,itemTypes:[LABELED_EVENT,UNLABELED_EVENT]){nodes{__typename ... on LabeledEvent{label{name} actor{login} createdAt} ... on UnlabeledEvent{label{name} actor{login} createdAt}}} projectItems(first:10){nodes{id project{id} fieldValues(first:50){pageInfo{hasNextPage} nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2FieldCommon{name}}}}}}}} pageInfo{hasNextPage endCursor}}}`,
    { o: owner, n: name, num: number });
  const issue = d.repository.issue;
  const item = issue.projectItems.nodes.find(i => i.project.id === L.PROJECT_ID);
  if (!item) return null;
  if (item.fieldValues.pageInfo?.hasNextPage) throw new Error('fieldValues truncados');
  const fields = {};
  for (const v of item.fieldValues.nodes) if (v.field) fields[v.field.name] = v.name ?? v.number;
  return { issue, item, fields, dispensa: L.dispensaValida(issue.timelineItems.nodes) };
}
async function setField(itemId, fieldId, value) {
  await gql(pToken, `mutation($p:ID!,$i:ID!,$f:ID!,$v:ProjectV2FieldValue!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:$v}){projectV2Item{id}}}`,
    { p: L.PROJECT_ID, i: itemId, f: fieldId, v: value });
}

// Gate Em curso: cartão sem SP válido/Severidade volta a Bloqueado.
if (event === 'projects_v2_item') {
  let cursor=null; const allGateItems=[]; do { const d = await gql(pToken, `query($cursor:String){node(id:"${L.PROJECT_ID}"){... on ProjectV2{items(first:100,after:$cursor){pageInfo{hasNextPage endCursor} nodes{id content{... on Issue{number id repository{nameWithOwner}}} fieldValues(first:50){pageInfo{hasNextPage} nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}} ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2FieldCommon{name}}}}}}}}}}`,{cursor});
  allGateItems.push(...d.node.items.nodes); cursor=d.node.items.pageInfo?.hasNextPage?d.node.items.pageInfo.endCursor:null; } while(cursor);
  for (const it of allGateItems) {
    if (!it.content || !it.content.repository) continue; // PR/draft sem repo ignorados
    M.assertNaoTruncado(it.fieldValues.pageInfo); const fv = {}; for (const v of it.fieldValues.nodes) if (v.field) fv[v.field.name] = v.name ?? v.number;
    if (fv.Status === 'Em curso' && !M.prontoEmCurso({ sp: fv.SP, severidade: fv.Severidade })) {
      await setField(it.id, L.FIELDS.status, { singleSelectOptionId: L.STATUS.bloqueado });
      console.error(`Gate Em curso: ${it.content.repository.nameWithOwner}#${it.content.number} sem SP/Severidade -> Bloqueado`);
    }
  }
  process.exit(0);
}

const pr = payload.pull_request;
const issues = pr ? L.linkedIssues(`${pr.title}\n${pr.body || ''}`) : [];

if (event === 'pull_request' && ['opened','reopened','ready_for_review','synchronize'].includes(action) && !pr.draft) {
  if (!issues.length) { console.error('PR sem cartão ligado (Refs #NN).'); process.exit(1); }
  // 1) Revisão/Teste + Copilot + veredito Pendente; 5) links Claude/ChatGPT
  for (const n of issues) {
    const found = await itemForIssue(n); if (!found) continue;
    await setField(found.item.id, L.FIELDS.status, { singleSelectOptionId: L.STATUS.revisao });
    await setField(found.item.id, L.FIELDS.veredito, { singleSelectOptionId: L.VEREDITO.pendente });
    const links = L.reviewLinks({ numero: found.fields['Nº'], title: found.issue.title, prUrl: pr.html_url, issueUrl: found.issue.url });
    await setField(found.item.id, L.FIELDS.claudeChatgpt, { text: links.claude });
    await rest(`/repos/${repo}/issues/${n}/comments`, 'POST',
      { body: `PR aberto: ${pr.html_url}\n\n[Rever no Claude](${links.claude}) · [Rever no ChatGPT](${links.chatgpt})` });
  }
  await rest(`/repos/${repo}/pulls/${pr.number}/requested_reviewers`, 'POST',
    { reviewers: ['copilot-pull-request-reviewer[bot]'] }).catch(e => console.log('Copilot reviewer:', e.message));
}
if (event === 'pull_request_review' && ['submitted','edited','dismissed'].includes(action)) {
  const verdict = action === 'dismissed' ? L.VEREDITO.pendente : L.verdictFromReview(payload.review.state, payload.review.user.login, payload.review.commit_id, pr.head.sha);
  if (verdict) for (const n of issues) {
    const found = await itemForIssue(n); if (!found) continue;
    await setField(found.item.id, L.FIELDS.veredito, { singleSelectOptionId: verdict });
  }
}
if (process.env.GATE_CHECK === '1') {
  // 3) Gate: merge só com Aprovação Fred = Aprovado em todos os cartões ligados.
  if (!issues.length) { console.error('PR sem cartão ligado (Refs #NN).'); process.exit(1); }
  for (const n of issues) {
    const found = await itemForIssue(n);
    if (!found || !M.spValido(found.fields['SP']) || !M.severidadeValida(found.fields['Severidade'])) {
      console.error(`Gate: cartão issue #${n} sem SP válido 1/2/3/5/8 ou Severidade.`); process.exit(1); }
    if (!L.gateAllows(found.fields['Aprovação Fred'], found.fields['Veredito revisão'], found.dispensa)) {
      console.error(`Gate: cartão issue #${n} sem Aprovação Fred=Aprovado + veredito APROVAR (ou dispensa).`); process.exit(1);
    }
  }
  console.log('Gate Aprovação Fred OK');
}
if (event === 'deployment_status' && payload.deployment_status.state === 'success'
    && /production/i.test(payload.deployment.environment || '')) {
  // 2) Deploy produção confirmado -> Publicado com evidência.
  const sha = payload.deployment.sha;
  const prs = await rest(`/repos/${repo}/commits/${sha}/pulls`);
  for (const p of prs.filter(x => x.merged_at)) {
    for (const n of L.linkedIssues(`${p.title}\n${p.body || ''}`)) {
      const found = await itemForIssue(n); if (!found) continue;
      if (!L.gateAllows(found.fields['Aprovação Fred'], found.fields['Veredito revisão'], found.dispensa)) { console.error(`Deploy gate: issue #${n} sem APROVAR/dispensa.`); process.exit(1); }
      await setField(found.item.id, L.FIELDS.status, { singleSelectOptionId: L.STATUS.publicado });
      await rest(`/repos/${repo}/issues/${n}/comments`, 'POST',
        { body: `Publicado: merge PR #${p.number} + deploy produção confirmado (${payload.deployment_status.environment_url || payload.deployment_status.target_url || 'Vercel'}), commit ${sha.slice(0,7)}.` });
    }
  }
}
