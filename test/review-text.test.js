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
