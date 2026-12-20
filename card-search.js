// Pesquisa de cartões por título ou número (#012, 12, 012). UMD: browser + testes.
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.CardSearch = api;
})(typeof self !== 'undefined' ? self : this, function () {
  function matches(card, query) {
    const q = String(query || '').trim().toLowerCase();
    if (!q) return true;
    if (String(card.title || '').toLowerCase().includes(q)) return true;
    if (card.number == null) return false;
    const qNum = q.replace(/^#/, '').replace(/^0+(?=\d)/, '');
    return /^\d+$/.test(qNum) && String(card.number) === qNum;
  }
  return { matches };
});
