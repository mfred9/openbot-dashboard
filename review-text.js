// Texto de revisão Claude/ChatGPT de um cartão. UMD: browser + testes.
// Extrai só a secção «Claude/Chatgpt» da descrição; sem secção, gera
// texto de revisão a partir dos campos do cartão.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.ReviewText = api;
})(typeof self !== 'undefined' ? self : this, function () {
  function extractSection(description) {
    const text = String(description || '');
    const lines = text.split('\n');
    const start = lines.findIndex((l) =>
      /claude\s*\/?\s*chatgpt/i.test(l) && l.trim().length < 80);
    if (start < 0) return '';
    const rest = lines.slice(start + 1);
    const end = rest.findIndex((l) => /^#{1,3}\s+\S/.test(l.trim())
      && !/claude\s*\/?\s*chatgpt/i.test(l));
    return (end < 0 ? rest : rest.slice(0, end)).join('\n').trim();
  }

  function build(card, evidence) {
    const section = extractSection(card.description);
    if (section) return section;
    const num = card.number == null ? '' : '#' + String(card.number).padStart(3, '0') + ' ';
    const ev = (evidence || []).map((e) => '- ' + e.summary).join('\n');
    return [
      `Revê este cartão e dá veredito APROVAR, CORRIGIR ou BLOQUEAR.`,
      ``,
      `Cartão: ${num}${card.title}`,
      `Projeto: ${card.app || 'Sem projeto'} | Coluna: ${card.column_name} | Prioridade: ${card.priority} | Esforço: ${card.effort}`,
      card.description ? `\nDescrição:\n${card.description}` : '',
      card.acceptance_criteria ? `\nCritérios de aceitação:\n${card.acceptance_criteria}` : '',
      card.risks ? `\nRiscos:\n${card.risks}` : '',
      ev ? `\nEvidências:\n${ev}` : '',
      ``,
      `Termina obrigatoriamente com o bloco:`,
      `RESULTADO PARA O ZÉ`,
      `Verificador: (Claude ou ChatGPT)`,
      `Cartão: ${num}${card.title}`,
      `Veredito: APROVAR | CORRIGIR | BLOQUEAR`,
      `Ficheiros lidos: ...`,
      `Resumo: ...`,
      `Bugs/correções (gravidade, ficheiro/linha): ...`,
      `Riscos: ...`,
      `Recomendação final: ...`,
    ].filter((l) => l !== '').join('\n');
  }
  return { extractSection, build };
});
