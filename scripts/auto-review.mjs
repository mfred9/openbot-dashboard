// Revisão automática em Actions com GitHub Models (gratuito, GITHUB_TOKEN).
// Fail-closed: erro/sem veredito -> BLOQUEAR registado, gate continua fechado.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const L = require('./automation-lib.js');
const R = require('./auto-review-lib.js');
const payload = JSON.parse(process.env.PAYLOAD || '{}');
const pr = payload.pull_request; const repo = process.env.GITHUB_REPOSITORY;
const issues = L.linkedIssues(`${pr.title}\n${pr.body || ''}`);
async function gql(query, variables) {
  const r = await fetch('https://api.github.com/graphql', { method:'POST',
    headers:{ Authorization:`Bearer ${process.env.PROJECT_TOKEN}`, 'Content-Type':'application/json' },
    body: JSON.stringify({ query, variables }) });
  const j = await r.json(); if (j.errors) throw new Error(JSON.stringify(j.errors)); return j.data;
}
async function rest(path, method='GET', body, accept='application/vnd.github+json') {
  const r = await fetch(`https://api.github.com${path}`, { method,
    headers:{ Authorization:`Bearer ${process.env.GITHUB_TOKEN}`, Accept:accept },
    body: body ? JSON.stringify(body) : undefined });
  if (!r.ok) throw new Error(`${path} ${r.status}`);
  return accept.includes('diff') ? r.text() : r.json();
}
let verdict = 'BLOQUEAR', reviewText = '';
try {
  if (!issues.length) throw new Error('PR sem Refs #NN');
  const diff = await rest(`/repos/${repo}/pulls/${pr.number}`, 'GET', null, 'application/vnd.github.diff');
  const issue = await rest(`/repos/${repo}/issues/${issues[0]}`);
  const r = await fetch('https://models.inference.ai.azure.com/chat/completions', { method:'POST',
    headers:{ Authorization:`Bearer ${process.env.GITHUB_TOKEN}`, 'Content-Type':'application/json' },
    body: JSON.stringify({ model: process.env.REVIEW_MODEL || 'openai/gpt-4o-mini',
      messages:[{ role:'user', content: R.reviewPrompt({ title: issue.title, issueBody: issue.body, diff }) }] }) });
  const raw = await r.text();
  if (!r.ok) throw new Error(`GitHub Models ${r.status} ${raw.slice(0,300)}`);
  let j; try { j = JSON.parse(raw); } catch { throw new Error(`GitHub Models resposta não-JSON: ${raw.slice(0,200)}`); }
  reviewText = j.choices[0].message.content;
  verdict = R.parseVerdict(reviewText);
} catch (e) {
  reviewText = `Revisão automática falhou (fail-closed BLOQUEAR): ${e.message}`;
  verdict = 'BLOQUEAR';
}
const option = { APROVAR: L.VEREDITO.aprovar, CORRIGIR: L.VEREDITO.corrigir, BLOQUEAR: L.VEREDITO.bloquear }[verdict];
for (const n of issues) {
  const [owner, name] = repo.split('/');
  const d = await gql(`query($o:String!,$n:String!,$num:Int!){repository(owner:$o,name:$n){issue(number:$num){projectItems(first:10){nodes{id project{id}}}}}}`,
    { o: owner, n: name, num: n });
  const item = d.repository.issue.projectItems.nodes.find(i => i.project.id === L.PROJECT_ID);
  if (item) await gql(`mutation($p:ID!,$i:ID!,$f:ID!,$o:String!){updateProjectV2ItemFieldValue(input:{projectId:$p,itemId:$i,fieldId:$f,value:{singleSelectOptionId:$o}}){projectV2Item{id}}}`,
    { p: L.PROJECT_ID, i: item.id, f: L.FIELDS.veredito, o: option });
  await rest(`/repos/${repo}/issues/${n}/comments`, 'POST',
    { body: `Revisão automática Actions (modelo gratuito): **${verdict}**\n\n${reviewText.slice(0, 8000)}` });
}
console.log('Veredito registado:', verdict);
if (verdict !== 'APROVAR') process.exit(1);
