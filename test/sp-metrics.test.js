const test=require('node:test');const assert=require('node:assert');
const M=require('../scripts/sp-metrics-lib.js');
test('SP válidos 1/2/3/5/8',()=>{assert.ok(M.spValido(5));assert.ok(!M.spValido(4));assert.ok(!M.spValido(undefined));});
test('somas sem duplicar, validados só APROVAR publicado',()=>{
 const s=M.somas([
  {numero:1,sp:3,executor:'Zé Programador',projeto:'solar',coluna:'Publicado',severidade:'High',veredito:'APROVAR'},
  {numero:1,sp:3,executor:'Zé Programador',projeto:'solar',coluna:'Publicado',severidade:'High',veredito:'APROVAR'},
  {numero:2,sp:5,executor:'Claude',projeto:'OpenBot/Infra',coluna:'Revisão/Teste',severidade:'Critical',veredito:'Pendente'},
  {numero:3,sp:4,executor:'Claude',projeto:'solar',coluna:'Backlog'}]);
 assert.strictEqual(s.total,8);assert.strictEqual(s.validados,3);
 assert.strictEqual(s.executor['Zé Programador'],3);assert.strictEqual(s.severidade.Critical,5);
 assert.deepStrictEqual(s.invalidos,[3]);});
