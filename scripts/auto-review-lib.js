// Revisão automática: parse fail-closed do veredito do modelo.
function parseVerdict(text) {
  const m = String(text || '').match(/VEREDITO\s*:\s*(APROVAR|CORRIGIR|BLOQUEAR)/i);
  return m ? m[1].toUpperCase() : 'BLOQUEAR'; // sem veredito claro = bloqueia
}
function reviewPrompt({ title, issueBody, diff }) {
  return `Revê este PR contra os critérios do cartão. Bugs por gravidade com ficheiro/linha. Termina exatamente com linha: VEREDITO: APROVAR ou VEREDITO: CORRIGIR ou VEREDITO: BLOQUEAR.\n\nCartão: ${title}\n${issueBody || ''}\n\nDiff:\n${String(diff).slice(0, 60000)}`;
}
module.exports = { parseVerdict, reviewPrompt };
