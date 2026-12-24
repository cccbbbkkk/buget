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

  // ---------------------------------------------------------------- rezolvarea liniilor (pasul 3c)
  // Pentru fiecare linie de rezolvat (din baza), ce se propune:
  //   1. legarea de o miscare care exista deja (de exemplu importata din foaie): aceeasi suma (la cheltuiala cu bacsis, suma
  //      plus bacsisul; la transfer, partea contului extrasului), data la cel mult `days` zile; o miscare din import cu ziua 13
  //      (ziua implicita, cand foaia nu o spunea) se potriveste cu orice zi din aceeasi luna. Miscarea trebuie sa fie pe
  //      contul extrasului sau pe un cont fara IBAN care poate fi „neatribuit” (curent, economii, altul), nu pe numerar, card
  //      de credit sau bonuri. Fiecare miscare se leaga cel mult de o linie a contului; perechile cele mai apropiate intai;
  //      la legare miscarea trece pe contul extrasului si ia ziua din extras doar in aceeasi luna (luna din foaie nu se schimba);
  //   2. altfel, ce spune contrapartida: miscare noua (cheltuiala, venit, transfer catre / din contul ei) sau ignorare;
  //   3. altfel nimic: contrapartida este de lamurit (sau transferul nu se poate face singur, de exemplu intre monede).
  // Depozitele (hotarat de utilizator, 2026-12-24): capitalul e transfer, la deschidere si la scadenta; doar dobanda e venit, chiar daca
  // IBAN-ul depozitului e legat de un cont. Deci capitalul nu se leaga de un venit, iar daca foaia l-a trecut ca venit (singur sau
  // adunat cu dobanda), linia ramane nebifata si spune ce venit trebuie sters intai, ca banii sa nu se numere de doua ori.
  // La legarea de un transfer din foaie, capatul lui din „Imprumuturi si depozite (import)” trece in contul depozitelor (other_account_id, 0013).
  // o: { lines, parties: {id: contrapartida}, accounts, categories, txs (miscarile din jurul datelor liniilor),
  //      taken: {accountId: {txId: true}} (miscari deja legate de linii ale contului), days (implicit 3) }
  // Intoarce {lineId: { action: 'link'|'create'|'ignore'|null, text, item (pentru bank_lines_apply, fara line_id), tx? }}.
  var UNKNOWN_DAY = '13';
  var MOVABLE = { current: 1, savings: 1, other: 1 };
  var DEPOSIT_KIND = { deposit_open: 'transfer', deposit_capital: 'transfer', deposit_interest: 'income' }; // felul miscarii de care se poate lega
  function saysDeposit(t) { return /\bdep(o|oz[a-z]*)?\b/.test(norm((t.note || '') + ' ' + (t.merchant || ''))); }
  function isLoans(a) { return !!a && norm(a.name) === norm(B.importer.LOANS); }
  // O legatura facuta cu regula veche, in sens invers: contul extrasului a luat locul lui „Imprumuturi si depozite (import)”.
  function linkedBackwards(l, accounts) {
    var id = l.status === 'linked' && l.link_prev ? l.link_prev[Number(l.amount) > 0 ? 'to_account_id' : 'account_id'] : null;
    return !!id && accounts.some(function (a) { return a.id === id && isLoans(a); });
  }
  function plan(o) {
    var days = o.days || 3, acc = {}, cat = {}, out = {}, byCents = {}, pairs = [];
    o.accounts.forEach(function (a) { acc[a.id] = a; });
    (o.categories || []).forEach(function (c) { cat[c.id] = c.name; });
    var c100 = function (v) { return Math.round(Number(v || 0) * 100); };
    var diffDays = function (a, b) { return Math.round(Math.abs(Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10)) - Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10))) / 86400000); };
    var dmy = function (d) { return d.slice(8, 10) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4); };
    var name = function (id) { return acc[id] ? acc[id].name : 'un cont sters'; };

    // Contul in care se tin depozitele, pentru o linie de depozit: cel ales la „Cu cine”; daca acolo nu s-a ales nimic si portofelul
    // are un singur cont activ de felul „Depozit” in moneda extrasului, acela (fiecare depozit are alt IBAN, deci ar fi multe de ales).
    function depositAccount(l) {
      var p = o.parties[l.party_id], mine = acc[l.account_id];
      if (p && p.action) return p.action === 'transfer' ? acc[p.account_id] || null : null;
      var list = o.accounts.filter(function (a) { return a.type === 'deposit' && a.active !== false && mine && a.currency === mine.currency && a.id !== mine.id; });
      return list.length === 1 ? list[0] : null;
    }

    // suma care trebuie sa fie pe linie, cu semn, si contul care este „partea” extrasului, pentru o miscare existenta
    o.txs.forEach(function (t) {
      var sides = t.kind === 'expense' ? [[-(c100(t.amount) + c100(t.tip)), t.account_id]]
        : t.kind === 'income' ? [[c100(t.amount), t.account_id]]
          : [[-c100(t.amount), t.account_id], [c100(t.to_amount !== null && t.to_amount !== undefined ? t.to_amount : t.amount), t.to_account_id]];
      sides.forEach(function (s) { (byCents[s[0]] = byCents[s[0]] || []).push({ t: t, side: s[1] }); });
    });
    o.lines.forEach(function (l) {
      (byCents[c100(l.amount)] || []).forEach(function (x) {
        var t = x.t;
        if (DEPOSIT_KIND[l.kind] && t.kind !== DEPOSIT_KIND[l.kind]) return;
        if (o.taken && o.taken[l.account_id] && o.taken[l.account_id][t.id]) return;
        var own = x.side === l.account_id, a = acc[x.side];
        if (!own && (!a || a.iban || !MOVABLE[a.type])) return;
        // „Imprumuturi si depozite (import)” e celalalt capat al transferurilor din Datorii, niciodata contul extrasului: o incasare
        // s-ar lega altfel de banii iesiti (si o plata de banii intorsi), doar pentru ca suma e aceeasi
        if (!own && t.kind === 'transfer' && isLoans(a)) return;
        // capatul „depozit” al unui transfer nu e contul extrasului: la o prelungire, capitalul intors ar lua locul depunerii noi
        if (!own && DEPOSIT_KIND[l.kind] && (/depozit/.test(norm(a.name)) || ((o.parties[l.party_id] || {}).account_id === a.id))) return;
        var diff = diffDays(t.date, l.date);
        var unknown = t.source === 'import' && t.date.slice(8, 10) === UNKNOWN_DAY && t.date.slice(0, 7) === l.date.slice(0, 7);
        if (diff > days && !unknown) return;
        pairs.push({ l: l, t: t, own: own, side: x.side, diff: diff, unknown: diff > days, score: (diff > days ? 1000 : diff * 10) + (own ? 0 : 1) + (t.date.slice(0, 7) === l.date.slice(0, 7) ? 0 : 5) });
      });
    });
    pairs.sort(function (a, b) { return a.score - b.score || (a.l.date < b.l.date ? -1 : a.l.date > b.l.date ? 1 : 0); });
    // lunile care au miscari din importul foii: acolo o cheltuiala / un venit nou poate dubla ceva trecut altfel in foaie
    var sheetMonths = {};
    o.txs.forEach(function (t) { if (t.source === 'import') sheetMonths[t.date.slice(0, 7)] = true; });
    var usedLine = {}, usedTx = {}; // ce s-a legat deja
    pairs.forEach(function (p) {
      var key = p.l.account_id + '|' + p.t.id;
      if (usedLine[p.l.id] || usedTx[key]) return;
      usedLine[p.l.id] = usedTx[key] = true;
      var t = p.t, what = t.kind === 'expense' ? 'cheltuiala' : t.kind === 'income' ? 'venitul' : 'transferul';
      var label = [cat[t.category_id], t.merchant].filter(Boolean).join(', ');
      var changes = [];
      if (!p.own) changes.push('trece de pe „' + name(p.side) + '” pe contul extrasului');
      // luna miscarii nu se schimba: o plata trecuta in foaie pe 30 iunie si executata de banca pe 1 iulie ramane in iunie,
      // ca totalurile lunilor sa ramana cele din foaie; in aceeasi luna, miscarea ia ziua din extras
      var sameMonth = t.date.slice(0, 7) === p.l.date.slice(0, 7), moveDate = sameMonth && t.date !== p.l.date;
      if (moveDate) changes.push('data ' + dmy(t.date) + ' devine ' + dmy(p.l.date) + (p.unknown ? ' (in foaie ziua nu era scrisa)' : ''));
      else if (!sameMonth) changes.push('data ramane ' + dmy(t.date) + ' (in extras e ' + dmy(p.l.date) + ', in alta luna; luna din foaie nu se schimba)');
      if (p.l.kind === 'deposit_interest' && norm(cat[t.category_id]) !== 'dobanda') changes.push('categoria ramane cea din miscare, nu Dobanda');
      var item = { action: 'link', transaction_id: t.id, set_account: !p.own, set_date: moveDate };
      // transferul importat din foaie sta in „Imprumuturi si depozite (import)”: capatul acela trece in contul depozitelor
      var dest = DEPOSIT_KIND[p.l.kind] === 'transfer' ? depositAccount(p.l) : null, end = p.l.amount < 0 ? t.to_account_id : t.account_id;
      if (dest && dest.id !== end) {
        var elsewhere = Object.keys(o.taken || {}).some(function (a) { return o.taken[a][t.id]; }); // legat si de extrasul altui cont
        if (t.source === 'import' && !elsewhere && acc[end] && acc[end].currency === dest.currency) {
          item.other_account_id = dest.id;
          changes.push('trece din „' + name(end) + '” in „' + dest.name + '”');
        } else changes.push('ramane cu „' + name(end) + '”, nu cu „' + dest.name + '”');
      }
      out[p.l.id] = { action: 'link', tx: t, item: item,
        text: 'Leaga de ' + what + (label ? ' „' + label + '”' : '') + ' din ' + dmy(t.date) + (changes.length ? ': ' + changes.join(', ') : ' (deja pe acest cont, aceeasi zi)') };
    });

    // Miscarea din foaie care pare sa cuprinda deja linia depozitului, desi suma nu e aceeasi (sau e trecuta ca venit); altfel null.
    function inSheet(l) {
      var c = Math.abs(c100(l.amount)), near = function (a, b) { return Math.abs(a - b) <= 100; }; // foaia poate fi rotunjita la leu
      var pair = o.lines.filter(function (x) {
        return l.party_id && x.party_id === l.party_id && diffDays(x.date, l.date) <= days &&
          x.kind === (l.kind === 'deposit_capital' ? 'deposit_interest' : l.kind === 'deposit_interest' ? 'deposit_capital' : '');
      })[0];
      var other = pair ? c100(pair.amount) : 0;
      return o.txs.filter(function (t) {
        if (t.source === 'bank' || t.kind !== (l.kind === 'deposit_open' ? 'transfer' : 'income')) return false;
        if (usedTx[l.account_id + '|' + t.id] || (o.taken && o.taken[l.account_id] && o.taken[l.account_id][t.id])) return false;
        if (t.date.slice(0, 7) !== l.date.slice(0, 7) && diffDays(t.date, l.date) > days) return false;
        var v = c100(t.amount), dep = saysDeposit(t);
        if (l.kind === 'deposit_open') return dep;
        if (other && near(v, c + other)) return true;
        if (l.kind === 'deposit_capital') return near(v, c) || (dep && v > c);
        return dep && (near(v, c) || v > (other ? other + 100 : c));
      })[0] || null;
    }

    o.lines.forEach(function (l) {
      if (out[l.id]) return;
      var p = o.parties[l.party_id], dk = DEPOSIT_KIND[l.kind], twice = ''; // twice: capitalul care pare trecut deja altfel
      if (dk) {
        var dp = p, old = inSheet(l), acct = depositAccount(l);
        var warn = !old ? '' : '. In portofel e deja ' + (old.kind === 'income' ? 'venitul' : 'transferul') + ' de ' + (c100(old.amount) / 100).toFixed(2) + ' din ' + dmy(old.date) +
          (dk === 'transfer' && old.kind === 'transfer' ? ', cu alta suma: verifica intai sa nu fie acelasi depozit' : ', care pare sa cuprinda si banii acestia: sterge-l intai, altfel se numara de doua ori');
        if (dp && dp.action === 'ignore') { /* mai jos: se ignora */ }
        else if (dk === 'income') {
          var own = dp && dp.action === 'income' && dp.category_id ? dp.category_id : null;
          var interest = own || ((o.categories || []).filter(function (x) { return norm(x.name) === 'dobanda' && (!x.kind || x.kind === 'income'); })[0] || {}).id || null;
          var inMonth = !!sheetMonths[l.date.slice(0, 7)];
          out[l.id] = { action: 'create', item: { action: 'create', tx: { kind: 'income', category_id: interest, merchant: null, note: 'dobanda la depozit' } },
            text: 'Venit nou' + (cat[interest] ? ' · ' + cat[interest] : ' · fara categorie') + ' · dobanda la depozit' +
              (warn || (inMonth ? '. Luna exista in foaie: verifica intai sa nu fie trecuta acolo altfel' : '')), careful: !!old || inMonth };
          return;
        } else if (dp && dp.action && dp.action !== 'transfer') {
          out[l.id] = { action: null, text: 'De lamurit: capitalul unui depozit e transfer; alege la „Cu cine” „transfer” si contul pentru „' + (dp.name || '-') + '”' };
          return;
        } else if (acct) {
          twice = warn;
          if (!dp || !dp.action) p = { action: 'transfer', account_id: acct.id, name: dp && dp.name };
        } else if (!dp || !dp.action) {
          out[l.id] = { action: null, text: 'De lamurit: adauga in portofel un cont de felul „Depozit” (unul singur se ia de la sine) sau alege contul la „Cu cine”' };
          return;
        }
      }
      var c = c100(l.amount), who = p ? p.name || '-' : '-';
      if (!p || !p.action) { out[l.id] = { action: null, text: 'De lamurit: spune la „Cu cine” ce inseamna „' + who + '”' }; return; }
      if (p.action === 'ignore') { out[l.id] = { action: 'ignore', item: { action: 'ignore' }, text: 'Se ignora (asa ai ales pentru „' + who + '”)' }; return; }
      if (p.action === 'transfer') {
        var other = acc[p.account_id], mine = acc[l.account_id];
        if (!other) { out[l.id] = { action: null, text: 'De lamurit: alege la „Cu cine” contul pentru „' + who + '”' }; return; }
        if (other.id === l.account_id) { out[l.id] = { action: null, text: 'De lamurit: „' + who + '” are ales chiar contul extrasului' }; return; }
        if (mine && other.currency !== mine.currency) {
          out[l.id] = { action: null, text: 'Transfer intre ' + mine.currency + ' si ' + other.currency + ': suma din cealalta moneda nu e in extras; deocamdata se face de mana' };
          return;
        }
        var tr = c < 0 ? { kind: 'transfer', to_account_id: other.id } : { kind: 'transfer', account_id: other.id };
        out[l.id] = { action: 'create', item: { action: 'create', tx: tr }, text: 'Transfer nou ' + (c < 0 ? 'catre' : 'din') + ' „' + other.name + '”' + twice, careful: !!twice };
        return;
      }
      var kind = p.action, retur = (kind === 'expense') === (c > 0);
      var tx = { kind: kind, category_id: p.category_id || null, merchant: p.merchant || l.party_name || p.name || null,
        note: l.kind === 'payment_order' && l.details ? String(l.details).replace(/\n/g, ' · ').slice(0, 200) : null };
      out[l.id] = { action: 'create', item: { action: 'create', tx: tx },
        text: (kind === 'expense' ? (retur ? 'Retur (cheltuiala cu minus)' : 'Cheltuiala noua') : (retur ? 'Venit cu minus' : 'Venit nou')) +
          (cat[tx.category_id] ? ' · ' + cat[tx.category_id] : ' · fara categorie') + (tx.merchant ? ' · ' + tx.merchant : '') +
          (sheetMonths[l.date.slice(0, 7)] ? '. Luna exista in foaie: verifica intai sa nu fie trecuta acolo altfel (alta suma, adunata cu alte plati, alt cont)' : ''),
        careful: !!sheetMonths[l.date.slice(0, 7)] };
    });
    return out;
  }

  // Depozitele din liniile incarcate, unul pe contrapartida (fiecare depozit are IBAN-ul lui), cele mai noi intai; sumele in bani.
  // opened / closed: [{date, cents}] (deschideri, capital intors); state: 'open' = fara scadenta in extrasele incarcate,
  // 'closed' = ajuns la termen, 'partial' = s-a intors doar o parte, 'unknown' = deschiderea nu e in extrasele incarcate.
  function deposits(lines, parties) {
    var by = {}, party = {};
    parties.forEach(function (p) { party[p.id] = p; });
    lines.forEach(function (l) {
      if (!DEPOSIT_KIND[l.kind] || !party[l.party_id]) return;
      var d = by[l.party_id] || (by[l.party_id] = { party: party[l.party_id], account_id: l.account_id, opened: [], closed: [], openedCents: 0, closedCents: 0, interestCents: 0, lines: 0, todo: 0, last: '' });
      var c = Math.round(Number(l.amount) * 100);
      d.lines++;
      if (l.status === 'new') d.todo++;
      if (l.date > d.last) d.last = l.date;
      if (l.kind === 'deposit_open') { d.opened.push({ date: l.date, cents: -c }); d.openedCents -= c; }
      else if (l.kind === 'deposit_capital') { d.closed.push({ date: l.date, cents: c }); d.closedCents += c; }
      else d.interestCents += c;
    });
    return Object.keys(by).map(function (id) {
      var d = by[id], byDate = function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : 0; };
      d.opened.sort(byDate); d.closed.sort(byDate);
      d.state = !d.opened.length ? 'unknown' : !d.closed.length ? 'open' : d.closedCents < d.openedCents ? 'partial' : 'closed';
      return d;
    }).sort(function (a, b) { return a.last < b.last ? 1 : a.last > b.last ? -1 : a.party.id < b.party.id ? -1 : 1; });
  }

  // Alegerea facuta de mana pentru o singura linie („Altfel…”), in locul propunerii; contrapartida ramane cum era.
  // ch: { kind: 'expense'|'income'|'transfer'|'ignore', category_id, account_id (celalalt cont, la transfer), merchant, note, tags: [id] }
  // o: { accounts, categories, tags }. Intoarce ca plan(): { action, item, text, custom: true }, sau { error } daca alegerea nu se poate face.
  var CUSTOM_KINDS = { expense: 1, income: 1, transfer: 1, ignore: 1 };
  function custom(l, ch, o) {
    var find = function (list, id) { return (list || []).filter(function (x) { return x.id === id; })[0] || null; };
    var c = Math.round(Number(l.amount) * 100), text = function (s) { return String(s || '').trim(); };
    if (!ch || !CUSTOM_KINDS[ch.kind]) return { error: 'Alege ce este linia.' };
    if (ch.kind === 'ignore') return { action: 'ignore', custom: true, item: { action: 'ignore' }, text: 'Ales de tine: se ignora' };
    var note = text(ch.note).slice(0, 500) || null;
    if (ch.kind === 'transfer') {
      var other = find(o.accounts, ch.account_id), mine = find(o.accounts, l.account_id);
      if (!other) return { error: 'Alege contul de la celalalt capat al transferului.' };
      if (other.id === l.account_id) return { error: 'Celalalt capat nu poate fi chiar contul extrasului.' };
      if (mine && other.currency !== mine.currency) return { error: 'Transfer intre ' + mine.currency + ' si ' + other.currency + ': suma din cealalta moneda nu e in extras; deocamdata se face de mana, in portofel.' };
      var tr = c < 0 ? { kind: 'transfer', to_account_id: other.id } : { kind: 'transfer', account_id: other.id };
      if (note) tr.note = note;
      return { action: 'create', custom: true, item: { action: 'create', tx: tr },
        text: 'Ales de tine: transfer nou ' + (c < 0 ? 'catre' : 'din') + ' „' + other.name + '”' + (note ? ' · ' + note : '') };
    }
    var cat = ch.category_id ? find(o.categories, ch.category_id) : null;
    if (ch.category_id && (!cat || cat.kind !== ch.kind)) return { error: 'Categoria aleasa nu este de ' + (ch.kind === 'expense' ? 'cheltuieli.' : 'venituri.') };
    var tags = (ch.tags || []).filter(function (id) { return find(o.tags, id); });
    var tx = { kind: ch.kind, category_id: cat ? cat.id : null, merchant: text(ch.merchant).slice(0, 200) || null, note: note, tags: tags };
    var retur = (ch.kind === 'expense') === (c > 0);
    return { action: 'create', custom: true, item: { action: 'create', tx: tx },
      text: 'Ales de tine: ' + (ch.kind === 'expense' ? (retur ? 'retur (cheltuiala cu minus)' : 'cheltuiala noua') : (retur ? 'venit cu minus' : 'venit nou')) +
        ' · ' + (cat ? cat.name : 'fara categorie') + (tx.merchant ? ' · ' + tx.merchant : '') +
        (tags.length ? ' · etichete: ' + tags.map(function (id) { return find(o.tags, id).name; }).join(', ') : '') + (note ? ' · ' + note : '') };
  }

  B.extras = {
    plan: plan, deposits: deposits, linkedBackwards: linkedBackwards, custom: custom, UNKNOWN_DAY: UNKNOWN_DAY,
    read: read, parse: parse, detect: detect, analyze: analyze, payload: payload, partyRole: partyRole, toCents: toCents, toIsoDate: toIsoDate,
    looksLikeHolder: looksLikeHolder, looksLikeCompany: looksLikeCompany, KIND_NAMES: KIND_NAMES
  };
})(window.Buget = window.Buget || {});
