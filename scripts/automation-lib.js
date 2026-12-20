// Lógica pura das automações GitHub (cartão Nº12). Sem rede: testável.
const PROJECT_ID = 'PVT_kwHOAHa9jc4BwhET';
const FIELDS = {
  status: 'PVTSSF_lAHOAHa9jc4BwhETzhudBVA',
  aprovacao: 'PVTSSF_lAHOAHa9jc4BwhETzhudBdE',
  claudeChatgpt: 'PVTF_lAHOAHa9jc4BwhETzhudDS0',
  veredito: 'PVTSSF_lAHOAHa9jc4BwhETzhudDTw',
  numero: 'PVTF_lAHOAHa9jc4BwhETzhudLmw',
};
const STATUS = { backlog:'5cff508e', sprint:'36a5b6d6', emCurso:'7f3f5599',
  revisao:'5ce1fdf7', prontoDeploy:'515376c2', publicado:'752e5299',
  concluido:'c54c68d5', bloqueado:'ff8ec474' };
const VEREDITO = { pendente:'0c2bc3d5', aprovar:'4b3da0cd', corrigir:'d246fd2a', bloquear:'038e345e' };
const CLAUDE_PROJECT = '01a290bd-7e02-7e0a-9236-db951ed54dd8';

// Issues ligadas: Fixes/Closes/Refs #NN ou Cartão #NN / Nº NN no título/corpo.
function linkedIssues(text) {
  const out = new Set();
  const re = /(?:fix(?:e[sd])?|close[sd]?|resolve[sd]?|refs?|cart[aã]o|issue)\s*:?\s*#?(\d+)/gi;
  let m; while ((m = re.exec(String(text || '')))) out.add(Number(m[1]));
  return [...out];
}
function reviewLinks({ numero, title, prUrl, issueUrl }) {
  const head = `${numero == null ? '' : numero + ' - '}${title}`;
  const text = `${head}\nUsa exatamente este título na conversa. Revê o PR ${prUrl} do cartão ${issueUrl}. Veredito APROVAR, CORRIGIR ou BLOQUEAR, com bugs por gravidade e ficheiro/linha. Termina com bloco RESULTADO PARA O ZÉ.`;
  return {
    claude: `https://claude.ai/new?project=${CLAUDE_PROJECT}&q=${encodeURIComponent(text)}`,
    chatgpt: `https://chatgpt.com/?q=${encodeURIComponent(text)}`,
    text,
  };
}
// Gate 3: Sprint/deploy/merge só com Aprovação Fred = Aprovado.
function gateAllows(aprovacao) { return aprovacao === 'Aprovado'; }
function verdictFromReview(state, login) {
  if (!/copilot/i.test(login || '')) return null;
  if (state === 'APPROVED') return VEREDITO.aprovar;
  if (state === 'CHANGES_REQUESTED') return VEREDITO.corrigir;
  return VEREDITO.pendente;
}
module.exports = { PROJECT_ID, FIELDS, STATUS, VEREDITO, linkedIssues, reviewLinks, gateAllows, verdictFromReview };
