const test=require('node:test');const assert=require('node:assert');
const L=require('../scripts/automation-lib.js');
test('issues ligadas',()=>{assert.deepStrictEqual(L.linkedIssues('feat x\nRefs #21 e Fixes #9, cartão #12'),[21,9,12]);});
test('links Claude/ChatGPT com título numerado',()=>{const l=L.reviewLinks({numero:12,title:'Automação',prUrl:'https://github.com/x/pull/1',issueUrl:'https://github.com/x/issues/21'});
 assert.match(decodeURIComponent(l.claude),/12 - Automação/);assert.match(l.claude,/claude\.ai\/new\?project=/);assert.match(l.chatgpt,/chatgpt\.com\/\?q=/);});
test('gate Aprovado + veredito APROVAR ou dispensa',()=>{
 assert.ok(L.gateAllows('Aprovado','APROVAR'));
 assert.ok(!L.gateAllows('Aprovado','Pendente'));
 assert.ok(!L.gateAllows('Aprovado','Não pedida'));
 assert.ok(!L.gateAllows('Aprovado','CORRIGIR'));
 assert.ok(L.gateAllows('Aprovado','Pendente',true));
 assert.ok(!L.gateAllows('Pendente','APROVAR',true));});
test('veredito Copilot',()=>{assert.strictEqual(L.verdictFromReview('APPROVED','copilot-pull-request-reviewer[bot]'),L.VEREDITO.aprovar);
 assert.strictEqual(L.verdictFromReview('CHANGES_REQUESTED','copilot-pull-request-reviewer[bot]'),L.VEREDITO.corrigir);
 assert.strictEqual(L.verdictFromReview('APPROVED','mfred9'),null);});
test('base única, só linha executor muda, diff incluído',()=>{
 const l=L.reviewLinks({numero:12,title:'Automação',prUrl:'https://github.com/x/pull/22',issueUrl:'https://github.com/x/issues/21'});
 assert.match(l.text,/pull\/22\.diff/);
 assert.ok(l.claudeText.startsWith(l.text));assert.ok(l.chatgptText.startsWith(l.text));
 assert.notStrictEqual(l.claudeText,l.chatgptText);
});
test('spoof exact bot + commit',()=>{
 assert.strictEqual(L.verdictFromReview('APPROVED','copilot', 'abc','abc'),null);
 assert.strictEqual(L.verdictFromReview('APPROVED','copilot-pull-request-reviewer[bot]','old','new'),null);
 assert.strictEqual(L.verdictFromReview('APPROVED','copilot-pull-request-reviewer[bot]','abc','abc'),L.VEREDITO.aprovar);});
test('dispensa revoga e expira',()=>{
 const now=Date.parse('2026-12-20T12:00:00Z');
 const ev=[{__typename:'LabeledEvent',label:{name:'dispensa-revisao-fred'},actor:{login:'mfred9'},createdAt:'2026-12-20T11:00:00Z'}];
 assert.ok(L.dispensaValida(ev,now));
 assert.ok(!L.dispensaValida([...ev,{__typename:'UnlabeledEvent',label:{name:'dispensa-revisao-fred'},actor:{login:'mfred9'},createdAt:'2026-12-20T11:30:00Z'}],now));
 assert.ok(!L.dispensaValida(ev,now+8*864e5));
 assert.ok(!L.dispensaValida([{...ev[0],actor:{login:'outro'}}],now));});
