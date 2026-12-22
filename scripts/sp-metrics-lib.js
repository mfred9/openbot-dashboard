const SP_VALIDOS=[1,2,3,5,8];
const SEVERIDADES=['Critical','High','Medium','Low'];
const spValido=sp=>SP_VALIDOS.includes(sp);
const severidadeValida=s=>SEVERIDADES.includes(s);
function prontoEmCurso(c){return spValido(c.sp)&&severidadeValida(c.severidade);}
function somas(cards){
 const seen=new Set(),out={executor:{},projeto:{},coluna:{},severidade:{},validados:0,total:0,invalidos:[]};
 for(const c of cards){
  const key=`${c.repo||''}#${c.issue??c.numero}`;
  if(seen.has(key))continue;seen.add(key);
  if(!spValido(c.sp)||!severidadeValida(c.severidade)||!c.executor||!c.projeto||!c.coluna){out.invalidos.push(key);continue;}
  out.total+=c.sp;
  for(const[dim,val]of[['executor',c.executor],['projeto',c.projeto],['coluna',c.coluna],['severidade',c.severidade]])
   if(val)out[dim][val]=(out[dim][val]||0)+c.sp;
  if(['Publicado','Concluído/Decidido'].includes(c.coluna)&&c.veredito==='APROVAR'&&c.aprovacaoFred==='Aprovado'&&c.evidencia===true)
   out.validados+=c.sp;
 }
 return out;
}
module.exports={SP_VALIDOS,SEVERIDADES,spValido,severidadeValida,prontoEmCurso,somas};
// Paginação genérica testável: fetchPage(cursor) -> {nodes,pageInfo}
async function paginar(fetchPage){
 const out=[];let cursor=null;
 do{const p=await fetchPage(cursor);out.push(...p.nodes);
  cursor=p.pageInfo&&p.pageInfo.hasNextPage?p.pageInfo.endCursor:null;}while(cursor);
 return out;
}
module.exports.paginar=paginar;

function assertNaoTruncado(pageInfo){if(pageInfo&&pageInfo.hasNextPage)throw new Error('fieldValues truncados');}
module.exports.assertNaoTruncado=assertNaoTruncado;
