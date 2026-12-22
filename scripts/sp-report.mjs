// Caller produção: lê board GitHub Projects e imprime somas SP/severidade.
import { createRequire } from 'node:module';
const M = createRequire(import.meta.url)('./sp-metrics-lib.js');
const token = process.env.PROJECT_TOKEN;
if (!token) { console.error('PROJECT_TOKEN em falta'); process.exit(1); }
const query = `query($cursor:String){node(id:"PVT_kwHOAHa9jc4BwhET"){... on ProjectV2{items(first:100,after:$cursor){nodes{
 content{... on Issue{number repository{nameWithOwner} comments(first:100){nodes{body}}}}
 fieldValues(first:50){pageInfo{hasNextPage} nodes{... on ProjectV2ItemFieldSingleSelectValue{name field{... on ProjectV2FieldCommon{name}}}
 ... on ProjectV2ItemFieldNumberValue{number field{... on ProjectV2FieldCommon{name}}}}}}}} pageInfo{hasNextPage endCursor}}}`;
let cursor=null; const allItems=[];
do {
 const r = await fetch('https://api.github.com/graphql', { method:'POST',
  headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
  body:JSON.stringify({query,variables:{cursor}}) });
 const d = await r.json();
 if (!r.ok || d.errors) { console.error(JSON.stringify(d.errors||r.status)); process.exit(1); }
 allItems.push(...d.data.node.items.nodes);
 cursor = d.data.node.items.pageInfo.hasNextPage ? d.data.node.items.pageInfo.endCursor : null;
} while (cursor);
const cards = allItems.filter(i=>i.content && i.content.repository).map(i=>{
 M.assertNaoTruncado(i.fieldValues.pageInfo); const fv={}; for(const v of i.fieldValues.nodes) if(v.field) fv[v.field.name]=v.name??v.number;
 return { repo:i.content.repository.nameWithOwner, issue:i.content.number, sp:fv.SP,
  severidade:fv.Severidade, executor:fv.Executor, projeto:fv.Projeto, coluna:fv.Status,
  veredito:fv['Veredito revisão'], aprovacaoFred:fv['Aprovação Fred'],
  evidencia:i.content.comments.nodes.some(c=>/evid[êe]ncia/i.test(c.body)) };
});
for (const c of cards) {
 if (c.evidencia) continue;
 const [owner,name]=c.repo.split('/');
 const comments=await M.paginar(async cursor=>{
  const r=await fetch('https://api.github.com/graphql',{method:'POST',
   headers:{Authorization:`Bearer ${token}`,'Content-Type':'application/json'},
   body:JSON.stringify({query:`query($o:String!,$n:String!,$num:Int!,$cursor:String){repository(owner:$o,name:$n){issue(number:$num){comments(first:100,after:$cursor){nodes{body} pageInfo{hasNextPage endCursor}}}}}`,
    variables:{o:owner,n:name,num:c.issue,cursor}})});
  const d=await r.json(); if(d.errors) throw new Error(JSON.stringify(d.errors));
  return d.data.repository.issue.comments;});
 c.evidencia=comments.some(x=>/evid[êe]ncia/i.test(x.body));
}
console.log(JSON.stringify(M.somas(cards),null,2));
