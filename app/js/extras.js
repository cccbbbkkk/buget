// Extrase de cont descarcate din internet banking, citite intr-o forma comuna (deocamdata: Raiffeisen, xlsx).
// Nu scrie nimic in baza: intoarce antetul (cont, perioada, solduri, rulaje), liniile si verificarea totalurilor.
// Coloanele se gasesc dupa titlu, nu dupa pozitie, ca o coloana noua sau mutata in exportul bancii sa nu strice citirea.
// Sumele se tin in bani (numere intregi) pana la sfarsit, ca sumele adunate sa nu piarda zecimale.
(function (B) {
  'use strict';

  function norm(s) {
    return String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
  }
  function pad(n) { return (n < 10 ? '0' : '') + n; }

  // Suma in bani: numar, sau text „1234.56”, „1,234.56”, „1.234,56”, „1234,56”. Gol / nerecunoscut -> null.
  function toCents(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') return isFinite(v) ? Math.round(v * 100) : null;
    var s = String(v).replace(/[\s ]/g, '');
    if (!s) return null;
    if (/^-?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) s = s.replace(/,/g, '');
    else if (/^-?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
    else s = s.replace(',', '.');
    if (!/^-?\d+(\.\d+)?$/.test(s)) return null;
    return Math.round(parseFloat(s) * 100);
  }

  // Data ca „AAAA-LL-ZZ”: din „01/04/2024”, „1.04.2024” sau din numarul de zi Excel (daca fisierul a fost salvat din Excel).
  function toIsoDate(v) {
    if (v === null || v === undefined || v === '') return null;
    if (typeof v === 'number') {
      if (v < 1 || v > 2958465) return null;
      var d = new Date(Date.UTC(1899, 11, 30) + Math.round(v) * 86400000);
      return d.getUTCFullYear() + '-' + pad(d.getUTCMonth() + 1) + '-' + pad(d.getUTCDate());
    }
    var m = /^(\d{1,2})[\/.](\d{1,2})[\/.](\d{4})$/.exec(String(v).trim());
    if (!m) return null;
    var day = +m[1], mon = +m[2], year = +m[3];
    var t = new Date(Date.UTC(year, mon - 1, day));
    if (t.getUTCFullYear() !== year || t.getUTCMonth() !== mon - 1 || t.getUTCDate() !== day) return null;
    return year + '-' + pad(mon) + '-' + pad(day);
  }

  function cleanIban(s) { return String(s || '').replace(/\s+/g, '').toUpperCase(); }

  // Accesul la celule al registrului citit de B.xlsx.readWorkbook.
  function grid(wb) {
    var K = B.xlsx.key;
    return {
      v: function (r, c) { var x = wb.cells.get(K(r, c)); return x ? x.v : null; },
      text: function (r, c) { var x = wb.cells.get(K(r, c)); return x && x.v !== null ? String(x.v).trim() : ''; }
    };
  }

  // Titlurile din capul tabelului (dupa norm) -> numele campului.
  var COLUMNS = [
    ['booking', function (t) { return t === 'data inregistrare'; }],
    ['txDate', function (t) { return t === 'data tranzactiei'; }],
    ['debit', function (t) { return t === 'suma debit'; }],
    ['credit', function (t) { return t === 'suma credit'; }],
    ['opNo', function (t) { return t === 'nr. op'; }],
    ['fiscalCode', function (t) { return t === 'cod fiscal beneficiar'; }],
    ['finalPayer', function (t) { return t === 'ordonator final'; }],
    ['finalPayee', function (t) { return t === 'beneficiar final'; }],
    ['party', function (t) { return t.indexOf('nume/denumire') === 0; }],
    ['partyBank', function (t) { return t.indexOf('denumire banca') === 0; }],
    ['partyIban', function (t) { return t.indexOf('nr. cont') === 0; }],
    ['description', function (t) { return t === 'descrierea tranzactiei'; }]
  ];
  var REQUIRED = ['booking', 'debit', 'credit', 'description'];

  function findHeader(wb, g) {
    for (var r = 1; r <= wb.maxRow; r++) {
      var cols = {};
      for (var c = 1; c <= wb.maxCol; c++) {
        var t = norm(g.text(r, c));
        if (!t) continue;
        for (var i = 0; i < COLUMNS.length; i++) if (!cols[COLUMNS[i][0]] && COLUMNS[i][1](t)) { cols[COLUMNS[i][0]] = c; break; }
      }
      if (REQUIRED.every(function (k) { return cols[k]; })) return { row: r, cols: cols };
    }
    return null;
  }

  // Perechi „Eticheta:” -> prima celula plina de dupa ea, pe acelasi rand (antetul extrasului, deasupra tabelului).
  function labels(wb, g, untilRow) {
    var out = {};
    for (var r = 1; r < untilRow; r++) {
      for (var c = 1; c <= wb.maxCol; c++) {
        var t = norm(g.text(r, c));
        if (!/:$/.test(t)) continue;
        for (var c2 = c + 1; c2 <= wb.maxCol; c2++) {
          var v = g.text(r, c2);
          if (v) { if (!(t in out)) out[t] = v; break; }
        }
      }
    }
    return out;
  }

  // Randul cu „Sold initial / Rulaj debitor / Rulaj creditor / Sold final”, valorile pe randul de dedesubt.
  function totals(wb, g, untilRow) {
    for (var r = 1; r < untilRow; r++) {
      var found = {};
      for (var c = 1; c <= wb.maxCol; c++) {
        var t = norm(g.text(r, c));
        if (t === 'sold initial') found.opening = c;
        else if (t === 'rulaj debitor') found.debit = c;
        else if (t === 'rulaj creditor') found.credit = c;
        else if (t === 'sold final') found.closing = c;
      }
      if (found.opening && found.debit && found.credit && found.closing) {
        return {
          opening: toCents(g.v(r + 1, found.opening)), debit: toCents(g.v(r + 1, found.debit)),
          credit: toCents(g.v(r + 1, found.credit)), closing: toCents(g.v(r + 1, found.closing))
        };
      }
    }
    return null;
  }

  // Ce fel de miscare e linia, din descriere (prima parte) si din semnele platii cu cardul.
  function classify(parts, card) {
    var first = parts[0] || '';
    var has = function (re) { return parts.some(function (p) { return re.test(p); }); };
    if (/^Rambursare credit card/i.test(first)) return 'card_repayment';
    if (/^Schimb valutar/i.test(first)) return 'fx_exchange';
    if (/^DirectDebit/i.test(first)) return 'direct_debit';
    if (/^CAP\.DEP\b/i.test(first)) return 'deposit_capital';
    if (/^DOB\.DEP\b/i.test(first)) return 'deposit_interest';
    if (has(/ALIMENTARE DEPOZIT/i)) return 'deposit_open';
    if (card) {
      if (has(/Depunere numerar/i)) return 'cash_deposit';
      if (/^(ATM\b|AG[. ]|MFM\b)/i.test(first)) return 'cash_withdrawal';
      return 'card';
    }
    if (/^OP(IB|INS)\b/i.test(first)) return 'payment_order';
    return 'other';
  }

  function parseLine(g, r, cols, iban, problems) {
    var booking = toIsoDate(g.v(r, cols.booking));
    if (!booking) return null;
    var txDate = cols.txDate ? toIsoDate(g.v(r, cols.txDate)) : null;
    var debit = toCents(g.v(r, cols.debit)), credit = toCents(g.v(r, cols.credit));
    if ((debit === null) === (credit === null)) {
      problems.push('Randul ' + r + ': ' + (debit === null ? 'nu are nici suma debit, nici suma credit' : 'are si suma debit, si suma credit') + '.');
    }
    var cents = (credit || 0) - (debit || 0);
    var raw = g.text(r, cols.description);
    var parts = raw.split('|').map(function (p) { return p.trim(); }).filter(Boolean);

    var cardTail = null, cardDate = null, fx = null, rate = null, details = [];
    parts.slice(1).forEach(function (p) {
      var m;
      if ((m = /^Card nr\.\s*[X*\s]*(\d{4})$/i.exec(p))) cardTail = m[1];
      else if (/^Card nr\./i.test(p)) cardTail = cardTail || '';
      else if ((m = /^Data utilizarii cardului\s+(\d{1,2}\/\d{1,2}\/\d{4})$/i.exec(p))) cardDate = toIsoDate(m[1]);
      else if ((m = /^Valoare in ([A-Z]{3})\s+([\d.,]+)$/i.exec(p))) fx = { currency: m[1].toUpperCase(), amount: toCents(m[2]) / 100, rate: null };
      else if ((m = /^1 ([A-Z]{3}) = ([\d.,]+) RON$/i.exec(p))) rate = parseFloat(m[2].replace(',', '.'));
      else if ((m = /^Rata schimb = ([\d.,]+)$/i.exec(p))) rate = parseFloat(m[1].replace(',', '.'));
      else details.push(p);
    });
    if (fx) fx.rate = rate;
    var card = cardTail !== null;
    var kind = classify(parts, card);

    var partyIban = cols.partyIban ? cleanIban(g.text(r, cols.partyIban)) : '';
    if (kind === 'deposit_open' && !partyIban && /^[A-Z]{2}\d{2}[A-Z0-9 ]{10,}$/.test(parts[0] || '')) partyIban = cleanIban(parts[0]);
    var depositRef = null;
    if (kind === 'deposit_capital' || kind === 'deposit_interest') {
      var dm = /^(?:CAP|DOB)\.DEP\s+(\S+)/i.exec(parts[0]);
      depositRef = dm ? dm[1] : null;
    }
    var party = cols.party ? g.text(r, cols.party) : '';
    var text = function (k) { return cols[k] ? g.text(r, cols[k]) : ''; };

    return {
      row: r,
      bookingDate: booking,
      txDate: txDate || booking,
      cardDate: cardDate,
      // Data la care s-a facut plata: la card, data utilizarii cardului (cum se tinea si in foaie); altfel data tranzactiei.
      date: cardDate || txDate || booking,
      amount: cents / 100,
      cents: cents,
      kind: kind,
      card: card,
      cardTail: cardTail || null,
      fx: fx,
      exchangeRate: kind === 'fx_exchange' ? rate : null,
      // Pentru card: comerciantul; pentru ordine de plata: cine a primit / a trimis.
      merchant: card ? (parts[0] || '') : party,
      // Restul descrierii, fara randurile citite deja (card, curs, data cardului): mesajul platii, referinte.
      details: details,
      // Ordinul de plata („OPIB/1”, „OPINS/…”), ca referinta; nu e un identificator unic.
      opRef: /^OP(IB|INS)\//i.test(parts[0] || '') ? parts[0] : null,
      opNo: text('opNo') || null,
      fiscalCode: text('fiscalCode') || null,
      finalPayer: text('finalPayer') || null,
      finalPayee: text('finalPayee') || null,
      party: party || null,
      partyBank: cols.partyBank ? (g.text(r, cols.partyBank) || null) : null,
      partyIban: partyIban || null,
      depositRef: depositRef,
      description: parts.join('\n'),
      key: [iban, booking, txDate || booking, cents, norm(parts.join(' ')), partyIban].join('|')
    };
  }

  function detect(wb) {
    var g = grid(wb), h = findHeader(wb, g);
    if (!h) return null;
    var lab = labels(wb, g, h.row);
    var iban = cleanIban(lab['cod iban:']);
    if (Object.keys(lab).some(function (k) { return k.indexOf('cod bic raiffeisen') === 0; }) || /^RO\d{2}RZBR/.test(iban)) return 'raiffeisen';
    return null;
  }

  // wb: rezultatul B.xlsx.readWorkbook. Arunca eroare daca nu e un extras recunoscut.
  function parse(wb) {
    var g = grid(wb), h = findHeader(wb, g);
    if (!h) throw new Error('Fisierul nu pare un extras de cont: nu are capul de tabel „Data inregistrare … Suma debit … Suma credit … Descrierea tranzactiei”.');
    var bank = detect(wb);
    if (!bank) throw new Error('Extrasul nu pare de la Raiffeisen; deocamdata se citesc doar extrasele Raiffeisen in xlsx.');
    var lab = labels(wb, g, h.row);
    var iban = cleanIban(lab['cod iban:']);
    var currency = (lab['valuta:'] || '').toUpperCase();
    if (currency === 'LEI') currency = 'RON';
    var period = /(\d{1,2}[\/.]\d{1,2}[\/.]\d{4})\D+(\d{1,2}[\/.]\d{1,2}[\/.]\d{4})/.exec(lab['perioada:'] || '');
    var tot = totals(wb, g, h.row);

    var problems = [], lines = [], seen = {};
    if (!iban) problems.push('Extrasul nu are codul IBAN al contului.');
    if (!tot) problems.push('Extrasul nu are randul cu sold initial, rulaje si sold final.');
    for (var r = h.row + 1; r <= wb.maxRow; r++) {
      var line = parseLine(g, r, h.cols, iban, problems);
      if (!line) continue;
      // Linii identice (aceeasi zi, suma, descriere) pot exista: a cata aparitie intra in amprenta,
      // ca reimportul aceluiasi fisier sa le recunoasca, dar sa nu le contopeasca.
      seen[line.key] = (seen[line.key] || 0) + 1;
      line.seq = seen[line.key];
      line.fingerprint = line.key + '#' + line.seq;
      delete line.key;
      lines.push(line);
    }
    if (!lines.length) problems.push('Extrasul nu are nicio linie.');

    var sumDebit = 0, sumCredit = 0;
    lines.forEach(function (l) { if (l.cents < 0) sumDebit -= l.cents; else sumCredit += l.cents; });
    if (tot) {
      var lei = function (c) { return (c / 100).toFixed(2); };
      if (tot.debit !== sumDebit) problems.push('Platile din linii (' + lei(sumDebit) + ') nu dau rulajul debitor din antet (' + lei(tot.debit) + ').');
      if (tot.credit !== sumCredit) problems.push('Incasarile din linii (' + lei(sumCredit) + ') nu dau rulajul creditor din antet (' + lei(tot.credit) + ').');
      if (tot.opening - tot.debit + tot.credit !== tot.closing) problems.push('Soldul initial - rulajul debitor + rulajul creditor nu da soldul final.');
    }
    var from = period ? toIsoDate(period[1]) : null, to = period ? toIsoDate(period[2]) : null;
    if (from && to) {
      var out = lines.filter(function (l) { return l.bookingDate < from || l.bookingDate > to; }).length;
      if (out) problems.push(out + ' linii au data inregistrarii in afara perioadei extrasului.');
    }

    return {
      bank: bank,
      format: 'raiffeisen-xlsx',
      iban: iban,
      currency: currency || null,
      accountType: lab['tip cont:'] || null,
      holder: lab['nume client:'] || null,
      periodFrom: from,
      periodTo: to,
      generatedOn: toIsoDate(lab['data generare extras:']),
      opening: tot && tot.opening !== null ? tot.opening / 100 : null,
      totalDebit: tot && tot.debit !== null ? tot.debit / 100 : null,
      totalCredit: tot && tot.credit !== null ? tot.credit / 100 : null,
      closing: tot && tot.closing !== null ? tot.closing / 100 : null,
      lines: lines,
      check: { ok: problems.length === 0, problems: problems, sumDebit: sumDebit / 100, sumCredit: sumCredit / 100 }
    };
  }

  async function read(buffer) {
    var wb = await B.xlsx.readWorkbook(buffer);
    return parse(wb);
  }

  // ---------------------------------------------------------------- previzualizare: contrapartide si propuneri
  // Fara baza de date: ce se poate spune doar din extras. Propunerile sunt ghicite si se vor putea corecta la import.

  var KIND_NAMES = {
    payment_order: 'Ordin de plata', card: 'Plata cu cardul', cash_withdrawal: 'Retragere de numerar', cash_deposit: 'Depunere de numerar',
    card_repayment: 'Rambursare card de credit', direct_debit: 'Debit direct', fx_exchange: 'Schimb valutar', deposit_open: 'Constituire depozit',
    deposit_capital: 'Depozit la scadenta', deposit_interest: 'Dobanda la depozit', other: 'Altceva'
  };

  // Numele pare al titularului: fiecare cuvant e un cuvant al titularului sau initiala unuia („ciobanu m”, „ION G POPESCU”,
  // „ION-GABRIEL POPESCU”), si macar un cuvant intreg se potriveste. „MARIA POPESCU” nu trece (alt prenume).
  function words(s) { return norm(s).split(/[\s.\-]+/).filter(Boolean); }
  function looksLikeHolder(name, holder) {
    var h = words(holder), n = words(name), full = 0;
    if (!h.length || !n.length) return false;
    for (var i = 0; i < n.length; i++) {
      if (h.indexOf(n[i]) >= 0) { full++; continue; }
      var t = n[i];
      if (t.length === 1 && h.some(function (x) { return x.charAt(0) === t; })) continue;
      return false;
    }
    return full > 0;
  }

  // Contrapartida unei linii: retragerile si depunerile de numerar (orice ATM sau agentie) sunt una singura, „Numerar”;
  // altfel IBAN-ul, cand exista; la card, comerciantul; altfel prima parte a descrierii.
  var CASH_KEY = 'cash';
  function partyKey(l) {
    if (l.kind === 'cash_withdrawal' || l.kind === 'cash_deposit') return CASH_KEY;
    if (l.partyIban) return 'iban:' + l.partyIban;
    if (l.card) return 'card:' + norm(l.merchant);
    return 'text:' + norm(l.description.split('\n')[0]);
  }

  // Ce pare contrapartida: un cont al titularului (transferurile spre / dinspre ea nu sunt cheltuieli), numerar sau altcineva.
  function partyRole(p, holder) {
    var k = p.kinds;
    if (k.card_repayment) return { role: 'own', label: 'Cont propriu: card de credit' };
    if (k.deposit_open || k.deposit_capital || k.deposit_interest) return { role: 'own', label: 'Cont propriu: depozit' };
    if (k.fx_exchange) return { role: 'own', label: 'Cont propriu: cont in valuta' };
    if (k.cash_withdrawal || k.cash_deposit) return { role: 'cash', label: 'Numerar' };
    if (p.card && /^revolut\b/.test(norm(p.name))) return { role: 'own', label: 'Cont propriu: Revolut (alimentare cu cardul)' };
    if (!p.card && p.names.some(function (n) { return looksLikeHolder(n, holder); })) {
      return { role: 'own', label: 'Cont propriu' + (/revolut/i.test(p.bank || '') ? ': Revolut' : p.bank ? ' la ' + p.bank : '') };
    }
    if (p.card) return { role: 'third', label: 'Comerciant' };
    return { role: 'third', label: p.inCents && !p.outCents ? 'Plateste catre tine' : p.outCents && !p.inCents ? 'Primeste de la tine' : 'Si plateste, si primeste' };
  }

  // O firma (dupa forma juridica sau felul numelui), nu o persoana. Bancile nu intra: prin ele trimit bani tot persoane
  // („REVOLUT BANK UAB … SENT FROM REVOLUT …”).
  function looksLikeCompany(name) {
    var w = words(name), j = ' ' + w.join(' ') + ' ';
    if (!w.length || / (bank|uab) /.test(j)) return false;
    return / (sa|srl|sc|snc|scs|sca|pfa|ii|ra|ltd|gmbh|s r l|s a|s c) /.test(j) ||
      /asociatia|insurance|broker|asigurar|international|software/.test(j);
  }

  // Propunerea pentru o linie: cheltuiala, venit, transfer (cu cine) sau „de lamurit”, in cuvinte.
  // Un ordin de plata catre / de la o persoana nu poate fi lamurit din extras: poate fi o cheltuiala (ajutor, cadou),
  // un transfer in contul altui membru al portofelului sau un imprumut (dat, primit, restituit).
  function propose(l, party) {
    var out = l.cents < 0;
    if (l.kind === 'deposit_interest') return { what: 'income', label: 'Venit: dobanda' };
    if (party.role === 'own') {
      var where = party.label.replace(/^Cont propriu: ?/, '').replace(/^Cont propriu/, 'alt cont al tau') || 'alt cont al tau';
      return { what: 'transfer', label: (out ? 'Transfer catre ' : 'Transfer din ') + where };
    }
    if (party.role === 'cash') return { what: 'transfer', label: out ? 'Transfer catre numerar' : 'Transfer din numerar' };
    if (l.kind === 'payment_order' && !looksLikeCompany(l.party || party.name)) {
      return { what: 'unclear', label: out ? 'De lamurit: cheltuiala, transfer sau imprumut' : 'De lamurit: venit, transfer sau imprumut' };
    }
    if (!out) return { what: 'income', label: /refund|retur|rambursare/i.test(l.description) ? 'Venit: retur / rambursare' : 'Venit' };
    return { what: 'expense', label: l.kind === 'direct_debit' ? 'Cheltuiala (debit direct)' : 'Cheltuiala' };
  }

  // Extrasul citit -> contrapartidele (fiecare o singura data), liniile cu propunerea lor, lunile (dupa data platii).
  function analyze(st) {
    var byKey = {}, parties = [];
    st.lines.forEach(function (l) {
      var key = partyKey(l), p = byKey[key];
      if (!p) {
        p = byKey[key] = { key: key, iban: l.partyIban, card: l.card, name: '', names: [], nameCount: {}, bank: l.partyBank || null,
          count: 0, outCents: 0, inCents: 0, kinds: {}, firstDate: l.date, lastDate: l.date };
        parties.push(p);
      }
      var n = l.card ? l.merchant : (l.party || l.description.split('\n')[0]);
      if (n) {
        if (!p.nameCount[n]) p.names.push(n);
        p.nameCount[n] = (p.nameCount[n] || 0) + 1;
      }
      if (!p.bank && l.partyBank) p.bank = l.partyBank;
      p.count++;
      if (l.cents < 0) p.outCents -= l.cents; else p.inCents += l.cents;
      p.kinds[l.kind] = (p.kinds[l.kind] || 0) + 1;
      if (l.date < p.firstDate) p.firstDate = l.date;
      if (l.date > p.lastDate) p.lastDate = l.date;
    });
    parties.forEach(function (p) {
      // numele cel mai des intalnit (la acelasi IBAN, banca scrie uneori numele diferit)
      p.name = p.key === CASH_KEY ? 'Numerar (ATM, agentii)'
        : p.names.slice().sort(function (a, b) { return p.nameCount[b] - p.nameCount[a]; })[0] || '';
      if (p.key === CASH_KEY) { p.iban = null; p.bank = null; p.card = false; p.names = [p.name]; }
      var r = partyRole(p, st.holder);
      p.role = r.role; p.label = r.label;
      delete p.nameCount;
    });
    parties.sort(function (a, b) { return b.count - a.count || (b.outCents + b.inCents) - (a.outCents + a.inCents); });

    var months = {}, counts = { expense: 0, income: 0, transfer: 0, unclear: 0 };
    var lines = st.lines.map(function (l) {
      var p = byKey[partyKey(l)], prop = propose(l, p);
      counts[prop.what]++;
      var m = l.date.slice(0, 7);
      var mo = months[m] || (months[m] = { month: m, count: 0, outCents: 0, inCents: 0 });
      mo.count++;
      if (l.cents < 0) mo.outCents -= l.cents; else mo.inCents += l.cents;
      return { line: l, party: p, proposal: prop };
    });
    return {
      parties: parties, lines: lines, counts: counts,
      months: Object.keys(months).sort().map(function (k) { return months[k]; })
    };
  }

  // Ce primeste functia import_statement din baza (migrarea 0012): antetul, contrapartidele (o data fiecare) si liniile,
  // fiecare linie cu cheia contrapartidei ei. Sumele merg ca numere cu doua zecimale, calculate din bani.
  function payload(st, an, fileName) {
    an = an || analyze(st);
    var money = function (v) { return v === null || v === undefined ? null : Math.round(v * 100) / 100; };
    return {
      statement: {
        bank: st.bank, format: st.format, iban: st.iban, currency: st.currency, period_from: st.periodFrom, period_to: st.periodTo,
        generated_on: st.generatedOn, opening: money(st.opening), total_debit: money(st.totalDebit), total_credit: money(st.totalCredit),
        closing: money(st.closing), file_name: fileName || null
      },
      parties: an.parties.map(function (p) { return { key: p.key, iban: p.iban || null, card: !!p.card, name: p.name, bank: p.bank || null }; }),
      lines: an.lines.map(function (x) {
        var l = x.line;
        return {
          fingerprint: l.fingerprint, row_no: l.row, seq: l.seq, booking_date: l.bookingDate, tx_date: l.txDate, card_date: l.cardDate, date: l.date,
          amount: l.cents / 100, kind: l.kind, party_key: x.party.key, party_name: (l.card ? l.merchant : l.party) || null,
          description: l.description, details: l.details.length ? l.details.join('\n') : null, op_ref: l.opRef, deposit_ref: l.depositRef,
          card_tail: l.cardTail, fx_currency: l.fx ? l.fx.currency : null, fx_amount: l.fx ? l.fx.amount : null,
          fx_rate: l.fx ? l.fx.rate : l.exchangeRate
        };
      })
    };
  }

  B.extras = {
    read: read, parse: parse, detect: detect, analyze: analyze, payload: payload, partyRole: partyRole, toCents: toCents, toIsoDate: toIsoDate,
    looksLikeHolder: looksLikeHolder, looksLikeCompany: looksLikeCompany, KIND_NAMES: KIND_NAMES
  };
})(window.Buget = window.Buget || {});
