// SP/severidade: somas sem duplicar, validados só evidência+APROVAR.
const SP_VALIDOS = [1,2,3,5,8];
const SEVERIDADES = ['Critical','High','Medium','Low'];
function spValido(sp) { return SP_VALIDOS.includes(sp); }
function somas(cards) {
  const seen = new Set(); const out = { executor:{}, projeto:{}, coluna:{}, severidade:{}, validados:0, total:0, invalidos:[] };
  for (const c of cards) {
    const key = c.numero ?? `${c.repo}#${c.issue}`;
    if (seen.has(key)) continue; seen.add(key);
    if (!spValido(c.sp)) { out.invalidos.push(key); continue; }
    out.total += c.sp;
    for (const [dim, val] of [['executor',c.executor],['projeto',c.projeto],['coluna',c.coluna],['severidade',c.severidade]]) {
      if (val) out[dim][val] = (out[dim][val] || 0) + c.sp;
    }
    if (['Publicado','Concluído/Decidido'].includes(c.coluna) && c.veredito === 'APROVAR') out.validados += c.sp;
  }
  return out;
}
module.exports = { SP_VALIDOS, SEVERIDADES, spValido, somas };
