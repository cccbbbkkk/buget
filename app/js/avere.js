// Averea, luna de luna: cat s-a adus din luna dinainte, cat a intrat, cat s-a cheltuit, cat a ramas si cat e pus deoparte.
// Lucreaza pe setul de date comun (chelt.js din foaie, bridge.js din portofel); doar socoteste, desenul e in ui.js (tabul „Avere”).
// Hotarat de utilizator (2026-12-24):
//   - „La vedere”     = banii gasiti in conturi la sfarsitul lunii, exact ce arata foaia;
//   - „Pus deoparte”  = depozitele (depus minus capitalul intors) si valuta cumparata, in lei, la suma platita;
//                       in lunile noi, cand conturile in EUR au sold gasit: soldul lor la cursul lunii (bridge.js, `fx`);
//   - „Avere”         = suma lor. Un depozit e un transfer, deci averea nu scade la depunere si nu creste la scadenta.
// Rambursarile de credit si restul Datoriilor (card, imprumuturi) sunt bani plecati; se arata pe randurile lor.
(function (B) {
  'use strict';

  function round2(n) { return Math.round(n * 100) / 100; }
  var DEPOSIT = /\bdep(o|oz[a-z]*)?\b/;

  // Ce este un rand din Datorii: 'depozit', 'valuta', 'credit' (rambursare de credit) sau 'alte' (card, imprumuturi).
  function kindOf(line) {
    if (line.place === 'deposit') return 'depozit';
    if (line.place === 'fx') return 'valuta'; // depozit in valuta: conteaza soldul lui, ca la orice cont in valuta
    var t = String(line.label || '').toLowerCase(), words = t.match(/[a-z]+/g) || [];
    if (/\b(cc|card|imprumut)/.test(t)) return 'alte';
    if (DEPOSIT.test(t)) return 'depozit';
    if (/\b(eur|euro)\b/.test(t)) return 'valuta';
    if (/\bramb/.test(t) && words.every(function (w) { return /^(ramb|rambursare|pc|ing|credit)$/.test(w); })) return 'credit';
    return 'alte';
  }
  // Sumele date si cele intoarse ale unui rand (un rand poate avea si depunere, si scadenta in aceeasi luna).
  function split(line) {
    var out = 0, back = 0, terms = (line.terms || []).map(function (t) { return t.value; });
    var total = terms.reduce(function (s, v) { return s + (v || 0); }, 0);
    if (!terms.length || Math.abs(total - line.cheltuit) > 0.011) terms = [line.cheltuit];
    terms.forEach(function (v) { if (v > 0) out += v; else back -= v || 0; });
    return { out: out, back: back };
  }

  // Intoarce { months: [...], from, suspects }. Pe fiecare luna (pana la ultima cu miscari):
  //   adus, intrat, intors, cheltuit, depus, valuta, credit, alte, arRamane, gasit, lipsa (cat lipseste fata de calcul; minus = in plus),
  //   gap (adus fata de soldul gasit luna dinainte), laVedere, calculat (nu exista sold gasit, deci e cel calculat), deoparte, avere.
  //   inDepozite + inValuta = deoparte; fx = soldul gasit in EUR { eur, rate, from, value }, fxDiff = cat difera de ce era plus ce s-a cumparat
  // from = prima luna in care foaia aduce soldurile lunii dinainte; inainte de ea nu se poate face calculul (adus = null).
  // suspects = incasari din randuri de depozit trecute inca intregi ca venit: pana se rezolva, banii lor apar si la „Pus deoparte”.
  function compute(d) {
    var last = -1, debts = {}, from = -1, wallet = !!(d.meta && d.meta.source === 'portofel');
    d.months.forEach(function (m) {
      // in foaie, lunile de la sfarsit fara nicio cheltuiala sunt doar pregatite dinainte (nici importul nu le ia)
      if (m.cheltuit !== 0 || (wallet && (m.incomeReceived || m.fxBought || (m.found || []).concat(m.foundEur || []).some(function (f) { return f.value !== null; })))) last = m.index;
      if (from < 0 && m.recon.carry !== null && m.recon.carry !== undefined && Math.abs(m.recon.carry) >= 1) from = m.index;
    });
    d.lines.forEach(function (l) { if (d.categories[l.category].transfer && l.cheltuit) (debts[l.month] || (debts[l.month] = [])).push(l); });
    var out = [], suspects = [], deposits = 0, currency = 0, prev = null, smallest = Infinity;
    d.months.filter(function (m) { return m.index <= last; }).forEach(function (m) {
      var r = { m: m, key: m.key, label: m.label, intrat: m.incomeReceived, cheltuit: m.cheltuitFaraTransferuri, depus: 0, intors: 0, valuta: 0, credit: 0, alte: 0, other: [] };
      (debts[m.index] || []).forEach(function (l) {
        var k = kindOf(l), s = split(l);
        if (k === 'depozit') { r.depus += s.out; r.intors += s.back; if (s.out) smallest = Math.min(smallest, s.out); }
        else { r[k] += s.out - s.back; if (k === 'alte') r.other.push(l); }
      });
      r.valuta += m.fxBought || 0;
      ['depus', 'intors', 'valuta', 'credit', 'alte'].forEach(function (k) { r[k] = round2(r[k]); });
      (m.incomes || []).forEach(function (i) {
        if (i.received && DEPOSIT.test(String(i.account || '').toLowerCase()) && !/dobanda/i.test(i.category || '') && i.amount >= smallest * 0.98) suspects.push({ month: m, amount: i.amount });
      });
      var carry = m.recon.carry === undefined ? null : m.recon.carry;
      r.adus = from >= 0 && m.index >= from ? (carry !== null ? carry : prev ? prev.laVedere : null) : null;
      r.gasit = m.recon.sunt;
      r.arRamane = r.adus === null ? null : round2(r.adus + r.intrat + r.intors - r.cheltuit - r.depus - r.valuta - r.credit - r.alte);
      r.lipsa = r.arRamane === null || r.gasit === null ? null : round2(r.arRamane - r.gasit);
      r.gap = r.adus === null || !prev || prev.gasit === null ? null : round2(r.adus - prev.gasit);
      r.calculat = r.gasit === null;
      r.laVedere = r.gasit !== null ? r.gasit : r.arRamane;
      deposits = round2(deposits + r.depus - r.intors);
      currency = round2(currency + r.valuta);
      r.fx = m.fx || null;
      r.fxDiff = r.fx ? round2(r.fx.value - currency) : null;
      if (r.fx) currency = r.fx.value;
      r.inDepozite = deposits; r.inValuta = currency;
      r.deoparte = round2(deposits + currency);
      r.avere = r.laVedere === null ? null : round2(r.laVedere + r.deoparte);
      out.push(r); prev = r;
    });
    return { months: out, from: from, suspects: suspects };
  }

  B.avere = { compute: compute, kindOf: kindOf };
})(window.Buget = window.Buget || {});
