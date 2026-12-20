const test=require('node:test');const assert=require('node:assert');
const R=require('../scripts/auto-review-lib.js');
test('parse veredito fail-closed',()=>{
 assert.strictEqual(R.parseVerdict('ok\nVEREDITO: APROVAR'),'APROVAR');
 assert.strictEqual(R.parseVerdict('VEREDITO: corrigir'),'CORRIGIR');
 assert.strictEqual(R.parseVerdict('sem veredito'),'BLOQUEAR');
 assert.strictEqual(R.parseVerdict(''),'BLOQUEAR');});
test('último veredito conta',()=>{
 assert.strictEqual(R.parseVerdict('VEREDITO: APROVAR\n... VEREDITO: BLOQUEAR'),'BLOQUEAR');});
