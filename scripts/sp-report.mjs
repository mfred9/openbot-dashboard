// Caller produção: lê board GitHub Projects e imprime somas SP/severidade.
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('./sp-metrics-lib.js');
const token = process.env.PROJECT_TOKEN;
if (!token) { console.error('PROJECT_TOKEN em falta'); process.exit(1); }
const query = `query{node(id:"PVT_kwHOAHa9jc4BwhET"){... on ProjectV2{items(first:100){nodes{
 content{... on Issue{number repository{nameWithOwner} comments{totalCount}}}
 fieldValues(first:20){nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}}
 ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2FieldCommon{name}}}}}}}}}}`;
const r = await fetch('https://api.github.com/graphql', { method:'POST',
 headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
 body:JSON.stringify({query}) });
const d = await r.json();
if (!r.ok || d.errors) { console.error(JSON.stringify(d.errors||r.status)); process.exit(1); }
const cards = d.data.node.items.nodes.filter(i=>i.content).map(i=>{
 const fv={}; for(const v of i.fieldValues.nodes) if(v.field) fv[v.field.name]=v.name??v.number;
 return { repo:i.content.repository.nameWithOwner, issue:i.content.number, sp:fv.SP,
  severidade:fv.Severidade, executor:fv.Executor, projeto:fv.Projeto, coluna:fv.Status,
  veredito:fv['Veredito revisão'], aprovacaoFred:fv['Aprovação Fred'],
  evidencia:i.content.comments.totalCount>0 };
});
console.log(JSON.stringify(M.somas(cards),null,2));
