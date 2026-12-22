const test=require('node:test');const assert=require('node:assert');
const M=require('../scripts/sp-metrics-lib.js');
test('SP válidos 1/2/3/5/8',()=>{assert.ok(M.spValido(5));assert.ok(!M.spValido(4));assert.ok(!M.spValido(undefined));});
test('somas sem duplicar, validados só APROVAR publicado',()=>{
 const s=M.somas([
  {repo:'mfred9/Solar',issue:1,sp:3,executor:'Zé Programador',projeto:'solar',coluna:'Publicado',severidade:'High',veredito:'APROVAR',aprovacaoFred:'Aprovado',evidencia:true},
  {repo:'mfred9/Solar',issue:1,sp:3,executor:'Zé Programador',projeto:'solar',coluna:'Publicado',severidade:'High',veredito:'APROVAR',aprovacaoFred:'Aprovado',evidencia:true},
  {repo:'mfred9/openbot-dashboard',issue:2,sp:5,executor:'Claude',projeto:'OpenBot/Infra',coluna:'Revisão/Teste',severidade:'Critical',veredito:'Pendente'},
  {repo:'mfred9/Solar',issue:3,sp:4,executor:'Claude',projeto:'solar',coluna:'Backlog',severidade:'Low'}]);
 assert.strictEqual(s.total,8);assert.strictEqual(s.validados,3);
 assert.strictEqual(s.executor['Zé Programador'],3);assert.strictEqual(s.severidade.Critical,5);
 assert.deepStrictEqual(s.invalidos,['mfred9/Solar#3']);});
test('severidade inválida e dedupe repo#issue',()=>{
 const s=M.somas([{repo:'a/b',issue:1,sp:2,severidade:'Urgente',coluna:'Backlog'},
  {repo:'a/b',issue:2,sp:2,severidade:'Low',coluna:'Backlog',executor:'Claude',projeto:'solar'},
  {repo:'a/b',issue:2,sp:2,severidade:'Low',coluna:'Backlog',executor:'Claude',projeto:'solar'},
  {repo:'c/d',issue:2,sp:3,severidade:'Low',coluna:'Backlog',executor:'Claude',projeto:'solar'}]);
 assert.strictEqual(s.total,5);assert.deepStrictEqual(s.invalidos,['a/b#1']);});
test('validado exige evidência+aprovação Fred',()=>{
 const base={repo:'a/b',issue:1,sp:3,severidade:'High',coluna:'Publicado',veredito:'APROVAR',executor:'Claude',projeto:'solar'};
 assert.strictEqual(M.somas([base]).validados,0);
 assert.strictEqual(M.somas([{...base,aprovacaoFred:'Aprovado',evidencia:true}]).validados,3);});
test('pronto Em curso exige SP+severidade',()=>{
 assert.ok(M.prontoEmCurso({sp:3,severidade:'Medium'}));
 assert.ok(!M.prontoEmCurso({sp:3}));assert.ok(!M.prontoEmCurso({severidade:'Low'}));});
test('paginar comentários/campos várias páginas',async()=>{
 const pages=[{nodes:[1,2],pageInfo:{hasNextPage:true,endCursor:'a'}},
  {nodes:[3],pageInfo:{hasNextPage:true,endCursor:'b'}},
  {nodes:[4],pageInfo:{hasNextPage:false,endCursor:null}}];
 let i=0;assert.deepStrictEqual(await M.paginar(async()=>pages[i++]),[1,2,3,4]);});
test('truncado falha fechado',()=>{
 assert.throws(()=>M.assertNaoTruncado({hasNextPage:true}),/truncados/);
 M.assertNaoTruncado({hasNextPage:false});M.assertNaoTruncado(null);});
