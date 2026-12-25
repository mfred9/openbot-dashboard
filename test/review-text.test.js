const test = require('node:test');
const assert = require('node:assert');
const { extractSection, build } = require('../review-text.js');

test('extrai só secção Claude/Chatgpt', () => {
  const d = 'Descrição geral.\n\nClaude/Chatgpt\nRevê o PR #4.\nVeredito APROVAR/CORRIGIR/BLOQUEAR.\n\n## Outra secção\nNão copiar isto.';
  assert.strictEqual(extractSection(d), 'Revê o PR #4.\nVeredito APROVAR/CORRIGIR/BLOQUEAR.');
});
test('secção até ao fim sem heading seguinte', () => {
  assert.strictEqual(extractSection('x\n## Claude/ChatGPT\nTexto final.'), 'Texto final.');
});
test('sem secção gera texto com bloco RESULTADO PARA O ZÉ', () => {
  const t = build({ number: 12, title: 'Wake', app: 'OpenBot/Infra', column_name: 'revisao',
    priority: 'alta', effort: 'M', description: 'Desc', acceptance_criteria: 'Crit', risks: 'Risco' },
    [{ summary: 'PR #2 preview READY' }]);
  assert.match(t, /#012 Wake/); assert.match(t, /RESULTADO PARA O ZÉ/);
  assert.match(t, /APROVAR \| CORRIGIR \| BLOQUEAR/); assert.match(t, /PR #2/);
});
test('com secção copia secção, não descrição inteira', () => {
  const t = build({ title: 'X', description: 'Antes\nClaude/Chatgpt\nSó isto.' }, []);
  assert.strictEqual(t, 'Só isto.');
});

test('menção sem secção não ativa botão', () => {
  assert.strictEqual(extractSection('Falar com Claude/ChatGPT sobre isto.\nOutra linha.'), '');
  assert.strictEqual(extractSection('Texto para Claude/ChatGPT: rever PR.'), '');
});
test('para em secção plain-label seguinte', () => {
  const d = 'Claude/Chatgpt\nRevê o PR.\nRiscos:\nNão copiar.';
  assert.strictEqual(extractSection(d), 'Revê o PR.');
  const d2 = '**Claude/ChatGPT:**\nRevê.\n**Notas:**\nFora.';
  assert.strictEqual(extractSection(d2), 'Revê.');
});
test('heading inline na mesma linha não é título', () => {
  assert.strictEqual(extractSection('## Claude/Chatgpt rever o PR\nTexto.'), '');
  assert.strictEqual(extractSection('Claude/Chatgpt rever o PR\nTexto.'), '');
});

// PILOTO 1 — casos-limite acrescentados sem duplicar a cobertura existente.
test('descrição vazia, nula, indefinida ou só espaços não tem secção', () => {
  assert.strictEqual(extractSection(''), '');
  assert.strictEqual(extractSection(null), '');
  assert.strictEqual(extractSection(undefined), '');
  assert.strictEqual(extractSection('   \n  \n'), '');
});
test('título sem conteúdo a seguir devolve vazio', () => {
  assert.strictEqual(extractSection('Claude/Chatgpt'), '');
  assert.strictEqual(extractSection('Claude/Chatgpt\n   \n\t\n'), '');
  assert.strictEqual(extractSection('Claude/Chatgpt\n\n## Outra\nX'), '');
});
test('variantes válidas de título: bold, dois-pontos, espaços, caixa, heading', () => {
  for (const titulo of [
    '**Claude/ChatGPT**', '**Claude/ChatGPT:**', '**Claude/ChatGPT**:',
    'Claude/Chatgpt:', 'Claude / ChatGPT', 'CLAUDE/CHATGPT',
    '### Claude/Chatgpt', '   Claude/Chatgpt', '\tClaude/Chatgpt',
    'Claude/Chatgpt   ', '*Claude/ChatGPT*',
  ]) {
    assert.strictEqual(extractSection(`${titulo}\nTexto.`), 'Texto.', titulo);
  }
});
test('heading de nível 4 não é título de secção', () => {
  assert.strictEqual(extractSection('#### Claude/Chatgpt\nTexto.'), '');
});
test('CRLF: extrai a secção sem \\r e para no heading seguinte', () => {
  const d = 'Intro\r\nClaude/Chatgpt\r\nLinha 1\r\nLinha 2\r\n## Outra\r\nFora';
  const s = extractSection(d);
  assert.strictEqual(s, 'Linha 1\nLinha 2');
  assert.ok(!s.includes('\r'));
});
test('CRLF: resultado igual ao equivalente LF', () => {
  const lf = 'Claude/Chatgpt\nRevê o PR.\nVeredito.\nRiscos:\nFora.';
  assert.strictEqual(extractSection(lf.replace(/\n/g, '\r\n')), extractSection(lf));
});
test('múltiplas ocorrências: a primeira secção manda, a segunda é conteúdo', () => {
  const d = 'Claude/Chatgpt\nPrimeira.\nClaude/Chatgpt\nSegunda.';
  assert.strictEqual(extractSection(d), 'Primeira.\nClaude/Chatgpt\nSegunda.');
});
test('primeira secção vazia não salta para a segunda (comportamento atual)', () => {
  // Documentado como problema conhecido no relatório do PILOTO 1:
  // a primeira ocorrência vazia devolve '' mesmo havendo secção válida depois.
  const d = 'Claude/Chatgpt\n## Notas\nFora\nClaude/Chatgpt\nSegunda válida.';
  assert.strictEqual(extractSection(d), '');
});
test('fronteiras entre secções: label com texto na linha não termina a secção', () => {
  const d = 'Claude/Chatgpt\nRiscos: atenção a isto\nContinua dentro.';
  assert.strictEqual(extractSection(d), 'Riscos: atenção a isto\nContinua dentro.');
});
test('fronteiras entre secções: heading sem espaço não termina a secção', () => {
  const d = 'Claude/Chatgpt\nDentro.\n##Outra\nContinua.';
  assert.strictEqual(extractSection(d), 'Dentro.\n##Outra\nContinua.');
});
test('build sem número nem projeto e sem evidências', () => {
  const t = build({ title: 'T', column_name: 'c', priority: 'p', effort: 'e' }, null);
  assert.match(t, /Cartão: T/);
  assert.match(t, /Projeto: Sem projeto/);
  assert.doesNotMatch(t, /Evidências:/);
  assert.doesNotMatch(t, /Descrição:/);
});
