// Recunoaste structura foii de buget (luni pe orizontala, categorii pe verticala) si o transforma intr-un set de date.
// Structura se detecteaza din continut (antetul `ce / valoare / yn / cheltuit`, etichetele din coloana A, randul TOTAL),
// nu din numere de rand fixe, ca sa mearga si pe o versiune a fisierului cu randuri in plus sau in minus.
(function (B) {
  'use strict';
  var X = B.xlsx, F = B.formula;

  var ROLE_NAMES = { 'ce': 'ce', 'valoare': 'valoare', 'yn': 'yn', 'cheltuit': 'cheltuit', 't/cat': 'tcat' };
  // Categorii care in aplicatie nu sunt cheltuieli, ci transferuri / imprumuturi (cerinta C3).
  var TRANSFER_CATEGORIES = ['datorii'];
  // Coduri de sursa a platii din eticheta (legenda in documentele de lucru, analiza-chelt.md).
  var SOURCE_CODES = {
    bm: 'bonuri de masa', b: 'bonuri de masa', rf: 'Raiffeisen', cc: 'card de credit', r: 'Revolut', rl: 'Revolut (lup)',
    lr: 'Revolut (lup)', sr: 'Revolut (scuf)', si: 'ING (scuf)', s: 'scuf', li: 'Libra'
  };
  var DELIVERY = ['bolt', 'glovo', 'glov', 'tazz', 'bringo', 'freshful', 'fresh'];
  var MONTH_NAMES = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];

  function text(cell) { return cell && typeof cell.v === 'string' ? cell.v.trim() : ''; }
  function num(cell) { return cell && typeof cell.v === 'number' ? cell.v : null; }
  function round2(n) { return Math.round(n * 100) / 100; }
  function monthLabel(key) { return MONTH_NAMES[parseInt(key.slice(5), 10) - 1] + ' ' + key.slice(0, 4); }

  function parseLabel(label) {
    var lower = label.toLowerCase();
    var m = /^[^\d\s|.,+\-(]+/.exec(lower);
    var merchant = m ? m[0] : '';
    var codes = [];
    var re = /(?:^|[\s|])([a-z]{1,2})(?=[.\d])/g, mm;
    while ((mm = re.exec(lower))) if (SOURCE_CODES[mm[1]] && codes.indexOf(mm[1]) < 0) codes.push(mm[1]);
    return { merchant: merchant, codes: codes, split: label.indexOf('|') >= 0 };
  }

  function analyze(wb, options) {
    options = options || {};
    var tipThreshold = options.tipThreshold === undefined ? 15 : options.tipThreshold;
    var cells = wb.cells;
    var warnings = [];
    function cell(r, c) { return cells.get(X.key(r, c)); }
    function refOf(r, c) { return X.indexToCol(c) + r; }
    function getRef(ref, sheet) {
      if (sheet) return null;
      var p = X.splitRef(ref);
      return p ? num(cell(p.row, p.col)) : null;
    }

    // 1. Randul de antet: cel cu cele mai multe celule `ce` in primele 10 randuri.
    var headerRow = 0, best = 0;
    for (var r = 1; r <= Math.min(10, wb.maxRow); r++) {
      var count = 0;
      for (var c = 1; c <= wb.maxCol; c++) if (text(cell(r, c)).toLowerCase() === 'ce') count++;
      if (count > best) { best = count; headerRow = r; }
    }
    if (!headerRow) {
      throw new Error('Nu am gasit antetul lunilor (celule „ce”, „valoare”, „yn”, „cheltuit”) in foaia „' + wb.sheetName +
        '”. Foi in fisier: ' + wb.sheetNames.join(', ') + '.');
    }

    // 2. Blocurile lunare: fiecare `ce` din antet deschide o luna; rolurile se citesc pana la urmatorul `ce`.
    var months = [];
    for (c = 1; c <= wb.maxCol; c++) {
      var h = text(cell(headerRow, c)).toLowerCase();
      if (h === 'ce') months.push({ index: months.length, startCol: c, cols: { ce: c } });
      else if (months.length && ROLE_NAMES[h] && !months[months.length - 1].cols[ROLE_NAMES[h]]) {
        months[months.length - 1].cols[ROLE_NAMES[h]] = c;
      }
    }
    months = months.filter(function (m) {
      if (m.cols.valoare) return true;
      warnings.push('Blocul care incepe in coloana ' + X.indexToCol(m.startCol) + ' nu are coloana „valoare”; a fost ignorat.');
      return false;
    });

    // 3. Luna calendaristica: prima data de deasupra antetului, apoi cate o luna pe bloc (in fisier luna urmatoare
    //    este „luna trecuta + 31 de zile”, deci valorile stocate aluneca; conteaza ordinea).
    var first = null;
    for (r = headerRow - 1; r >= 1 && first === null; r--) first = num(cell(r, months[0].startCol));
    var y, mo;
    if (first !== null && first > 20000 && first < 80000) {
      var d = new Date(Date.UTC(1899, 11, 30) + first * 86400000);
      y = d.getUTCFullYear(); mo = d.getUTCMonth();
    } else {
      y = 2000; mo = 0;
      warnings.push('Nu am gasit data primei luni deasupra antetului; lunile sunt numerotate de la ian 2000.');
    }
    months.forEach(function (m, i) {
      var total = y * 12 + mo + i;
      m.index = i;
      m.key = Math.floor(total / 12) + '-' + ('0' + (total % 12 + 1)).slice(-2);
      m.label = monthLabel(m.key);
    });

    // 4. Categoriile: etichetele din coloana A de sub antet, pana la randul TOTAL.
    var categories = [], totalRow = 0;
    for (r = headerRow + 1; r <= wb.maxRow; r++) {
      var a = text(cell(r, 1));
      if (!a) continue;
      if (/^total/i.test(a)) { totalRow = r; break; }
      categories.push({ name: a, rowStart: r, rowEnd: r, transfer: TRANSFER_CATEGORIES.indexOf(a.toLowerCase()) >= 0 });
    }
    if (!categories.length) throw new Error('Nu am gasit categorii in coloana A, sub antet.');
    if (!totalRow) {
      totalRow = categories[categories.length - 1].rowStart + 30;
      warnings.push('Nu am gasit randul TOTAL in coloana A; ultima categorie este citita pe 30 de randuri.');
    }
    categories.forEach(function (cat, i) {
      cat.index = i;
      cat.rowEnd = (i + 1 < categories.length ? categories[i + 1].rowStart : totalRow) - 1;
    });
    function categoryOfRow(row) {
      for (var i = categories.length - 1; i >= 0; i--) if (row >= categories[i].rowStart) return categories[i];
      return null;
    }

    // 5. Liniile: un rand de categorie intr-o luna, cu eticheta si / sau suma.
    var lines = [];
    months.forEach(function (m) {
      var sumEst = 0, sumSpent = 0;
      m.byCategory = categories.map(function () { return { estimat: 0, cheltuit: 0, lines: 0 }; });
      m.lineCount = 0; m.tips = 0;
      for (var row = categories[0].rowStart; row < totalRow; row++) {
        var cLabel = cell(row, m.cols.ce), cVal = cell(row, m.cols.valoare);
        var label = text(cLabel), valoare = num(cVal);
        var yn = m.cols.yn ? num(cell(row, m.cols.yn)) : null;
        var spent = m.cols.cheltuit ? num(cell(row, m.cols.cheltuit)) : null;
        if (!label && !valoare && !spent) continue;
        // Celula `cheltuit` goala: Excel o aduna ca 0 in TOTAL, deci la fel si aici; linia apare la Verificari.
        var missingSpent = spent === null && !!valoare && !!m.cols.cheltuit && yn !== 0;
        if (spent === null) spent = m.cols.cheltuit || valoare === null ? 0 : valoare * (yn === null ? 1 : yn);
        valoare = valoare === null ? 0 : valoare;
        var cat = categoryOfRow(row);
        var parsed = parseLabel(label);
        var line = {
          month: m.index, row: row, ref: refOf(row, m.cols.valoare), category: cat.index,
          label: label, merchant: parsed.merchant, codes: parsed.codes, split: parsed.split,
          valoare: valoare, yn: yn, cheltuit: spent, missingSpent: missingSpent,
          formula: cVal && cVal.f ? cVal.f : '', terms: null, tip: 0,
          comment: wb.comments.get(X.key(row, m.cols.ce)) || wb.comments.get(X.key(row, m.cols.valoare)) || ''
        };
        if (line.formula) {
          var ast = F.parse(line.formula);
          if (ast) {
            var ts = F.terms(ast, getRef);
            if (ts.every(function (t) { return t.value !== null; })) {
              line.terms = ts.map(function (t) { return { value: round2(t.value), group: t.group, ref: t.hasRef }; });
            }
          }
        }
        // Bacsis (propunerea A2): la platformele de livrare, un termen mic care urmeaza dupa unul mai mare.
        if (line.terms && DELIVERY.indexOf(line.merchant) >= 0) {
          for (var k = 1; k < line.terms.length; k++) {
            var t = line.terms[k], prev = line.terms[k - 1];
            if (!t.ref && t.value > 0 && t.value <= tipThreshold && prev.value > t.value && !prev.tip) {
              t.tip = true; line.tip += t.value;
            }
          }
          line.tip = round2(line.tip);
        }
        lines.push(line);
        sumEst += valoare; sumSpent += spent;
        var bucket = m.byCategory[cat.index];
        bucket.estimat += valoare; bucket.cheltuit += spent;
        if (valoare !== 0) { bucket.lines++; m.lineCount++; }
        m.tips += line.tip;
      }
      m.estimat = round2(sumEst); m.cheltuit = round2(sumSpent); m.tips = round2(m.tips);
      m.cheltuitFaraTransferuri = round2(m.byCategory.reduce(function (s, b, i) {
        return s + (categories[i].transfer ? 0 : b.cheltuit);
      }, 0));
      // Verificare fata de totalurile calculate de Excel pe randul TOTAL.
      m.fileEstimat = num(cell(totalRow, m.cols.valoare));
      m.fileCheltuit = m.cols.cheltuit ? num(cell(totalRow, m.cols.cheltuit)) : null;
      m.checkOk = (m.fileEstimat === null || Math.abs(m.fileEstimat - m.estimat) < 0.01) &&
        (m.fileCheltuit === null || Math.abs(m.fileCheltuit - m.cheltuit) < 0.01);
    });

    // 6. Zona de solduri: de sub TOTAL pana la randul care le insumeaza (formula SUM in coloana `valoare`).
    var sumRowVotes = {};
    months.forEach(function (m) {
      for (var row = totalRow + 1; row <= totalRow + 40; row++) {
        var cv = cell(row, m.cols.valoare);
        if (cv && /^SUM\(/i.test(cv.f)) { m.sumRow = row; sumRowVotes[row] = (sumRowVotes[row] || 0) + 1; break; }
      }
    });
    var commonSumRow = 0;
    Object.keys(sumRowVotes).forEach(function (k) {
      if (!commonSumRow || sumRowVotes[k] > sumRowVotes[commonSumRow]) commonSumRow = parseInt(k, 10);
    });
    if (!commonSumRow) warnings.push('Nu am gasit zona de solduri de sub randul TOTAL (o formula SUM in coloana „valoare”).');

    months.forEach(function (m) {
      m.accounts = []; m.incomes = [];
      m.recon = { arTrebui: null, arRamane: null, sunt: null, nuSunt: null, curs: null, cashEur: null, savedEur: null, netWorthEur: null };
      var sumRow = m.sumRow || commonSumRow;
      if (!sumRow) return;
      var carries = false, colLo = Infinity, colHi = 0;
      Object.keys(m.cols).forEach(function (k) { if (m.cols[k]) { colLo = Math.min(colLo, m.cols[k]); colHi = Math.max(colHi, m.cols[k]); } });
      for (var row = totalRow + 1; row < sumRow; row++) {
        var label = text(cell(row, m.cols.ce));
        var cv = cell(row, m.cols.valoare);
        var start = num(cv);
        var real = m.cols.cheltuit ? num(cell(row, m.cols.cheltuit)) : null;
        if (!label && start === null && real === null) continue;
        var acc = { row: row, ref: refOf(row, m.cols.valoare), label: label, start: start, real: real,
          formula: cv && cv.f ? cv.f : '', incomes: [], loose: [], kind: 'cont' };
        if (/chirie/i.test(label)) acc.kind = 'chirie';
        else if (/imprumut|restituit/i.test(label)) acc.kind = 'creanta';
        if (acc.kind === 'chirie' && start) {
          acc.incomes.push({ amount: start, received: true, source: 'chirie' });
        } else if (acc.kind === 'cont' && !acc.formula && start) {
          // un numar scris de mana: venitul primit in luna
          acc.loose.push({ amount: start, source: 'numar' });
        } else if (acc.kind === 'cont' && acc.formula) {
          var ast = F.parse(acc.formula);
          if (ast) {
            F.terms(ast, getRef).forEach(function (t) {
              if (t.isRef) {
                // o celula din alta luna = soldul purtat; o celula din aceeasi luna se lamureste mai jos
                var node0 = F.strip(t.node), p0 = node0.sheet ? null : X.splitRef(node0.ref);
                if (p0 && p0.col >= colLo && p0.col <= colHi) { if (t.value) acc.loose.push({ amount: round2(t.value), source: 'celula' }); }
                else carries = true;
                return;
              }
              if (t.value === null) return;
              var node = F.strip(t.node), received = true, amount = t.value;
              if (node.k === 'bin' && node.op === '*') {
                var flag = F.strip(node.b);
                if (flag.k === 'num' && (flag.v === 0 || flag.v === 1)) {
                  received = flag.v === 1;
                  var base = F.evaluate(node.a, getRef);
                  if (base !== null) amount = base; // suma asteptata, chiar daca flagul este 0
                }
              }
              if (amount === 0) return;
              acc.incomes.push({ amount: round2(amount), received: received, source: 'formula' });
            });
          }
        }
        m.accounts.push(acc);
      }
      // Regula foii (hotarata de utilizator): doar o celula adunata din alta luna inseamna „ce a ramas din luna dinainte”.
      // Un numar scris de mana (sau o suma de numere) este venitul primit in luna, oricand. O celula din aceeasi luna
      // este venit intr-o luna care nu poarta inca soldurile (ex. o prima notata alaturi); intr-o luna care le poarta
      // nu se socoteste, ci se semnaleaza.
      m.carries = carries; m.unclear = [];
      m.accounts.forEach(function (acc) {
        acc.loose.forEach(function (x) {
          if (x.source === 'numar' || !carries) acc.incomes.push({ amount: x.amount, received: true, source: x.source });
          else if (!m.unclear.some(function (u) { return u.ref === acc.ref; })) m.unclear.push({ row: acc.row, ref: acc.ref, label: acc.label, source: x.source });
        });
        delete acc.loose;
        var label = acc.label, row = acc.row;
        acc.incomes.forEach(function (inc) {
          m.incomes.push({ account: label, row: row, ref: acc.ref, amount: inc.amount, received: inc.received, source: inc.source });
        });
      });
      if (m.unclear.length) warnings.push('Luna ' + m.key + ': ' + m.unclear.map(function (u) { return '„' + (u.label || u.ref) + '” (' + u.ref + ')'; }).join(', ') +
        (m.unclear.length > 1 ? ' au' : ' are') + ' „la inceput” o celula din aceeasi luna, desi luna aduna deja soldurile lunii dinainte; nu s-a socotit venit.');
      m.incomeReceived = round2(m.incomes.reduce(function (s, i) { return s + (i.received ? i.amount : 0); }, 0));
      m.incomeExpected = round2(m.incomes.reduce(function (s, i) { return s + i.amount; }, 0));
      m.recon.arTrebui = num(cell(sumRow, m.cols.valoare));
      if (m.cols.yn) m.recon.arRamane = num(cell(sumRow, m.cols.yn));
      if (m.cols.cheltuit) {
        for (row = sumRow; row <= sumRow + 4; row++) {
          var cs = cell(row, m.cols.cheltuit);
          if (cs && /^SUM\(/i.test(cs.f)) { m.recon.sunt = num(cs); break; }
        }
        if (m.recon.sunt === null) {
          var s = 0, any = false;
          m.accounts.forEach(function (a) { if (a.real !== null) { s += a.real; any = true; } });
          if (any) m.recon.sunt = round2(s);
        }
      }
      for (row = sumRow; row <= sumRow + 8; row++) {
        if (text(cell(row, m.cols.ce)).toUpperCase() === 'EUR') { m.recon.curs = num(cell(row, m.cols.valoare)); break; }
      }
      // Randurile de sub curs: bani in conturi, economisit in luna si averea totala, toate in EUR.
      for (row = sumRow; row <= sumRow + 20; row++) {
        var tag = text(cell(row, m.cols.ce)).toLowerCase(), tv = num(cell(row, m.cols.valoare));
        if (tv === null) continue;
        if (tag === 'casa eur') m.recon.cashEur = tv;
        else if (tag === 'in this mth') m.recon.savedEur = tv;
        else if (tag === 't e') m.recon.netWorthEur = tv;
      }
      if (m.recon.sunt !== null && m.recon.arTrebui !== null && m.cols.cheltuit) {
        m.recon.nuSunt = round2(m.recon.arTrebui - m.cheltuit - m.recon.sunt);
      }
    });

    // 7. Comercianti (primul cuvant al etichetei), doar din categoriile de cheltuieli.
    var merchantMap = {};
    lines.forEach(function (l) {
      if (!l.merchant || categories[l.category].transfer || l.cheltuit === 0) return;
      var k = l.merchant;
      var e = merchantMap[k] || (merchantMap[k] = { name: k, total: 0, tips: 0, months: {}, categories: {} });
      e.total += l.cheltuit; e.tips += l.tip; e.months[l.month] = 1;
      e.categories[l.category] = (e.categories[l.category] || 0) + l.cheltuit;
    });
    var merchants = Object.keys(merchantMap).map(function (k) {
      var e = merchantMap[k];
      var topCat = Object.keys(e.categories).sort(function (a, b) { return e.categories[b] - e.categories[a]; })[0];
      return { name: e.name, total: round2(e.total), tips: round2(e.tips), months: Object.keys(e.months).length, category: parseInt(topCat, 10) };
    }).sort(function (a, b) { return b.total - a.total; });

    // 8. Verificari de calitate.
    var checks = {
      monthsMismatch: months.filter(function (m) { return !m.checkOk; }).map(function (m) { return m.index; }),
      fractionalYn: lines.filter(function (l) { return l.yn !== null && l.yn !== 0 && l.yn !== 1; }),
      unpaid: lines.filter(function (l) { return l.yn === 0 && l.valoare !== 0; }),
      missingSpent: lines.filter(function (l) { return l.missingSpent; }),
      noLabel: lines.filter(function (l) { return !l.label && l.valoare !== 0; }),
      negative: lines.filter(function (l) { return l.cheltuit < 0; }),
      unparsed: lines.filter(function (l) { return l.formula && !l.terms; })
    };

    var lastUsed = -1;
    months.forEach(function (m) { if (m.cheltuit !== 0) lastUsed = m.index; });

    return {
      meta: {
        sheetName: wb.sheetName, sheetNames: wb.sheetNames, cellCount: cells.size, formulaCount: wb.formulaCount,
        commentCount: wb.comments.size, headerRow: headerRow, totalRow: totalRow, sumRow: commonSumRow,
        firstMonth: months[0].key, lastMonth: months[months.length - 1].key,
        lastUsedMonth: lastUsed >= 0 ? months[lastUsed].key : null, tipThreshold: tipThreshold
      },
      months: months, categories: categories, lines: lines, merchants: merchants, checks: checks, warnings: warnings,
      sourceCodes: SOURCE_CODES
    };
  }

  B.chelt = { analyze: analyze, monthLabel: monthLabel };
})(window.Buget = window.Buget || {});
