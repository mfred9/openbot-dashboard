const test=require('node:test');const assert=require('node:assert');const fs=require('fs');
const {splitSqlStatements}=require('../lib/init.js');
test('trigger BEGIN...END não é partido',()=>{
 const sql=fs.readFileSync(__dirname+'/../schema.sql','utf8');
 const st=splitSqlStatements(sql);
 const trig=st.filter(s=>/CREATE TRIGGER/i.test(s));
 assert.strictEqual(trig.length,1);
 assert.match(trig[0],/BEGIN[\s\S]*RAISE\(ABORT[\s\S]*END$/);
 assert.ok(!st.some(s=>s.trim()==='END'));
});
