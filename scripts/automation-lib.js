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
// Base única de revisão; só a linha do executor muda (Zé/Claude/ChatGPT).
function reviewBase({ numero, title, prUrl, issueUrl }) {
  const head = `${numero == null ? '' : numero + ' - '}${title}`;
  return `${head}\nUsa exatamente este título na conversa. Cartão: ${issueUrl}\nPR: ${prUrl}\nDiff: ${prUrl}.diff\nRevê contra os critérios do cartão. Veredito APROVAR, CORRIGIR ou BLOQUEAR, bugs por gravidade com ficheiro/linha, riscos. Termina com bloco RESULTADO PARA O ZÉ (verificador, cartão, veredito, ficheiros lidos, resumo, bugs, riscos, recomendação).`;
}
const EXECUTOR_LINE = {
  ze: 'Executor Zé Programador: corrige só o aprovado, branch/PR/preview, sem deploy.',
  claude: 'Verificador Claude: revisão principal, lê o diff completo.',
  chatgpt: 'Verificador ChatGPT: segunda opinião independente, sem ver o parecer do Claude.',
};
function reviewLinks(args) {
  const base = reviewBase(args);
  const claudeText = `${base}\n${EXECUTOR_LINE.claude}`;
  const chatgptText = `${base}\n${EXECUTOR_LINE.chatgpt}`;
  return {
    claude: `https://claude.ai/new?project=${CLAUDE_PROJECT}&q=${encodeURIComponent(claudeText)}`,
    chatgpt: `https://chatgpt.com/?q=${encodeURIComponent(chatgptText)}`,
    text: base, claudeText, chatgptText,
  };
}
// Gate 3: merge/deploy só com Aprovação Fred = Aprovado E veredito
// revisão APROVAR registado, salvo dispensa explícita do Fred no cartão
// (label dispensa-revisao-fred). Lição Nº12 publicado sem revisão.
function gateAllows(aprovacao, veredito, dispensa) {
  return aprovacao === 'Aprovado' && (veredito === 'APROVAR' || dispensa === true);
}
function verdictFromReview(state, login, commitId, headSha) {
  if (login !== 'copilot-pull-request-reviewer[bot]') return null;
  if (commitId && headSha && commitId !== headSha) return null; // review de commit antigo/spoof
  if (state === 'APPROVED') return VEREDITO.aprovar;
  if (state === 'CHANGES_REQUESTED') return VEREDITO.corrigir;
  return VEREDITO.pendente;
}
module.exports = { PROJECT_ID, FIELDS, STATUS, VEREDITO, linkedIssues, reviewLinks, reviewBase, EXECUTOR_LINE, gateAllows, verdictFromReview };

// Dispensa: último evento label/unlabel do Fred decide; expira 7d.
function dispensaValida(events, now = Date.now()) {
  const ev = (events || []).filter(e => e.label && e.label.name === 'dispensa-revisao-fred'
    && e.actor && e.actor.login === 'mfred9')
    .sort((a,b) => Date.parse(a.createdAt) - Date.parse(b.createdAt));
  const last = ev[ev.length - 1];
  return !!last && last.__typename !== 'UnlabeledEvent' && now - Date.parse(last.createdAt) < 7*864e5;
}
module.exports.dispensaValida = dispensaValida;
