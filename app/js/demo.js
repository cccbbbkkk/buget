// Date demonstrative, complet fictive, in aceeasi forma ca foaia reala (antet, categorii, TOTAL, solduri).
// Trec prin acelasi cititor de structura ca un fisier incarcat, deci testeaza si aplicatia.
(function (B) {
  'use strict';
  var X = B.xlsx;

  function rng(seed) { // generator determinist: aceleasi date la fiecare pornire
    return function () { seed = (seed * 1664525 + 1013904223) % 4294967296; return seed / 4294967296; };
  }

  function build() {
    var rand = rng(20260101);
    var cells = new Map(), comments = new Map();
    var maxRow = 0, maxCol = 0, formulaCount = 0;
    function set(r, c, v, f) {
      cells.set(X.key(r, c), { v: v, f: f || '' });
      if (f) formulaCount++;
      if (r > maxRow) maxRow = r;
      if (c > maxCol) maxCol = c;
    }
    function money(min, max) { return Math.round((min + rand() * (max - min)) * 100) / 100; }
    function days(n) { var out = []; for (var i = 0; i < n; i++) out.push(1 + Math.floor(rand() * 28)); return out.sort(function (a, b) { return a - b; }).join('.'); }

    var layout = [
      { name: 'Hrana', rows: [['magazin a', 'shop'], ['magazin b', 'shop'], ['piata', 'cash'], ['bolt', 'delivery'], ['glovo', 'delivery'], ['cafea', 'small']] },
      { name: 'Imbracaminte', rows: [['haine', 'rare'], ['incaltaminte', 'rare']] },
      { name: 'Utilitati', rows: [['intretinere', 'fixed', 620], ['internet', 'fixed', 55], ['curent', 'fixed', 210], ['asigurare', 'yearly', 900]] },
      { name: 'Sanatate', rows: [['farmacie', 'small'], ['dentist', 'rare']] },
      { name: 'Vicii', rows: [['dulciuri', 'small']] },
      { name: 'Recreere', rows: [['iesiri', 'shop'], ['vacanta', 'yearly', 4200]] },
      { name: 'Cadouri', rows: [['cadou rude', 'rare']] },
      { name: 'Studii/cultura', rows: [['carti', 'small'], ['curs', 'fixed', 300]] },
      { name: 'Datorii', rows: [['depozit', 'transfer', 1500], ['imprumut prieten', 'loan', 800]] }
    ];
    var accounts = [
      { label: 'ana', salary: 7200 }, { label: 'ana rev' }, { label: 'ana cash' },
      { label: 'dan', salary: 6400 }, { label: 'dan cash' }, { label: 'bonuri ana', tickets: true }
    ];

    set(1, 1, '\\luna'); set(2, 1, 'categ\\');
    var row = 3;
    layout.forEach(function (cat) { cat.rowStart = row; set(row, 1, cat.name); row += cat.rows.length + 1; });
    var totalRow = row; set(totalRow, 1, 'TOTAL');
    var accStart = totalRow + 2, sumRow = accStart + accounts.length + 2;

    var MONTHS = 18, firstSerial = 45658; // 1 ian 2025
    var prevReal = accounts.map(function () { return money(200, 3000); });
    var prevCol = null, prevCasa = 0, depEur = 4000;
    for (var m = 0; m < MONTHS; m++) {
      var c0 = 2 + m * 5, cCe = c0, cVal = c0 + 1, cYn = c0 + 2, cSp = c0 + 3, cT = c0 + 4;
      var L = X.indexToCol;
      set(1, cCe, firstSerial + m * 31, m ? L(cCe - 5) + '1+31' : '');
      set(2, cCe, 'ce'); set(2, cVal, 'valoare'); set(2, cYn, 'yn'); set(2, cSp, 'cheltuit'); set(2, cT, 't/cat');
      var current = m === MONTHS - 1; // ultima luna: doar planul, nimic platit
      var est = 0, spent = 0;
      layout.forEach(function (cat) {
        cat.rows.forEach(function (def, i) {
          var r = cat.rowStart + i, name = def[0], kind = def[1];
          var label = name, value = 0, formula = '', yn = current ? 0 : 1;
          if (kind === 'shop') {
            var n = 2 + Math.floor(rand() * 3), parts = [], extra = [];
            for (var k = 0; k < n; k++) parts.push(money(40, 320));
            for (k = 0; k < (rand() < 0.5 ? 2 : 0); k++) extra.push(money(30, 180));
            label = name + ' rf' + days(n) + (extra.length ? ' bm.' + days(extra.length) : '');
            formula = parts.join('+') + (extra.length ? '+(' + extra.join('+') + ')' : '');
            value = parts.concat(extra).reduce(function (s, x) { return s + x; }, 0);
          } else if (kind === 'delivery') {
            if (rand() < 0.25) { label = 'x| y'; }
            else {
              var n2 = 1 + Math.floor(rand() * 3), ps = [], sum = 0;
              for (var q = 0; q < n2; q++) { var a = money(45, 140), tip = rand() < 0.7 ? 5 : 3; ps.push(a + '+' + tip); sum += a + tip; }
              label = name + ' rl.' + days(n2) + (rand() < 0.3 ? ' | sr ' + days(1) : '');
              formula = ps.join('+'); value = sum;
            }
          } else if (kind === 'cash' || kind === 'small') { value = money(20, 160); label = name + ' ' + days(1); }
          else if (kind === 'rare') { if (rand() < 0.3) { value = money(120, 700); label = name + ' cc' + days(1); } }
          else if (kind === 'fixed') { value = def[2] + Math.round(rand() * 40 - 20); }
          else if (kind === 'yearly') { if (m % 12 === 6) value = def[2]; }
          else if (kind === 'transfer') { if (m % 3 === 1) value = def[2]; }
          else if (kind === 'loan') { if (m === 4) { value = def[2]; comments.set(X.key(r, cCe), 'restituie in doua transe'); } }
          value = Math.round(value * 100) / 100;
          if (m === 7 && name === 'curs') yn = 0.5;      // plata partiala
          if (m === 9 && name === 'haine' && value) { formula = value + '-45.5'; value = Math.round((value - 45.5) * 100) / 100; label = 'haine cc12 retur'; }
          set(r, cCe, label);
          if (value || formula) set(r, cVal, value, formula);
          set(r, cYn, yn);
          var sp = Math.round(value * yn * 100) / 100;
          set(r, cSp, sp, L(cVal) + r + '*' + L(cYn) + r);
          est += value; spent += sp;
        });
      });
      set(totalRow, cCe, 'estimat');
      set(totalRow, cVal, Math.round(est * 100) / 100, 'SUM(' + L(cVal) + '3:' + L(cVal) + (totalRow - 1) + ')');
      set(totalRow, cSp, Math.round(spent * 100) / 100, 'SUM(' + L(cSp) + '3:' + L(cSp) + (totalRow - 1) + ')');

      var should = 0, realSum = 0;
      accounts.forEach(function (acc, i) {
        var r = accStart + i, start = prevReal[i], formula = prevCol ? L(prevCol + 3) + r : '';
        if (acc.salary) {
          var bonus = m % 12 === 11 ? '+' + Math.round(acc.salary * 0.8) + '*1' : '';
          var flag = current && i === 3 ? 0 : 1;
          start += acc.salary * flag + (bonus ? Math.round(acc.salary * 0.8) : 0);
          formula = acc.salary + '*' + flag + (formula ? '+' + formula : '') + bonus;
        } else if (acc.tickets) {
          start += 20 * 40; formula = (formula ? formula + '+' : '') + '20*40';
        }
        start = Math.round(start * 100) / 100;
        var real = current ? null : money(150, 2600);
        // prima luna nu are ce aduna din urma: un numar scris de mana ar fi citit ca venit, deci randurile fara venit raman goale
        if (!formula) start = 0;
        set(r, cCe, acc.label); if (formula) set(r, cVal, start, formula);
        if (real !== null) { set(r, cSp, real); realSum += real; prevReal[i] = real; }
        should += start;
      });
      var rentRow = accStart + accounts.length;
      set(rentRow, cCe, 'chirie 10'); set(rentRow, cVal, 1800); should += 1800;
      should = Math.round(should * 100) / 100;
      set(sumRow - 1, cYn, 'ar ramane');
      set(sumRow, cVal, should, 'SUM(' + L(cVal) + accStart + ':' + L(cVal) + (sumRow - 1) + ')');
      set(sumRow, cYn, Math.round((should - est) * 100) / 100, L(cVal) + sumRow + '-' + L(cVal) + totalRow);
      set(sumRow, cSp, Math.round((should - spent) * 100) / 100, L(cVal) + sumRow + '-' + L(cSp) + totalRow);
      if (!current) set(sumRow + 1, cSp, Math.round(realSum * 100) / 100, 'SUM(' + L(cSp) + accStart + ':' + L(cSp) + (sumRow - 2) + ')');
      set(sumRow + 2, cCe, 'EUR'); set(sumRow + 2, cVal, 5.0);
      if (!current) { // bani in conturi, economisit in luna, depozite si averea totala, in EUR
        var casa = Math.round(realSum / 5 * 100) / 100;
        if (m % 3 === 1) depEur += 300;
        set(sumRow + 3, cCe, 'Casa EUR'); set(sumRow + 3, cVal, casa);
        set(sumRow + 4, cCe, 'in this mth'); set(sumRow + 4, cVal, Math.round((casa - prevCasa) * 100) / 100);
        set(sumRow + 6, cCe, 'dep e'); set(sumRow + 6, cVal, depEur);
        set(sumRow + 8, cCe, 't E'); set(sumRow + 8, cVal, Math.round((casa + depEur) * 100) / 100);
        prevCasa = casa;
      }
      prevCol = c0;
    }

    return { sheetName: 'demo', sheetNames: ['demo'], cells: cells, comments: comments,
      maxRow: maxRow, maxCol: maxCol, formulaCount: formulaCount };
  }


  // Extras de cont Raiffeisen inventat (nume si IBAN-uri fictive), scris ca exportul bancii: text in celule (inlineStr),
  // titluri pe doua randuri, sumele din antet ca text, cele din linii ca numere. Intoarce ArrayBuffer-ul fisierului xlsx.
  // opts.badDebit: rulajul debitor din antet gresit cu un ban (pentru verificarea totalurilor).
  async function statement(opts) {
    opts = opts || {};
    var esc = function (s) { return String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;'); };
    var cellXml = function (ref, v) {
      return typeof v === 'number' ? '<c r="' + ref + '" s="13" t="n"><v>' + v + '</v></c>'
        : '<c r="' + ref + '" s="2" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
    };
    var rows = [], add = function (r, cells) {
      rows.push('<row r="' + r + '">\n' + Object.keys(cells).map(function (c) { return cellXml(c + r, cells[c]); }).join('') + '</row>');
    };
    var CARD = 'Card nr. XXXX XXXX XXXX 0000';
    // [inregistrare, tranzactie, debit, credit, contraparte, banca, IBAN, descriere]
    var L = [
      ['01/04/2024', '01/04/2024', null, 5000, 'FIRMA EXEMPLU SA', 'RAIFFEISEN BANK S.A.', 'RO00RZBR0000060000000001', 'OPIB/123 |Plata salariu'],
      ['02/04/2024', '02/04/2024', 120.5, null, '', '', '', 'MAGAZIN TEST BUCURESTI |' + CARD + ' |Data utilizarii cardului 31/03/2024'],
      ['03/04/2024', '03/04/2024', 14.97, null, '', '', '', 'UBER *TRIP HELP.UBER.COM |' + CARD + ' |Valoare in EUR 3.01 |1 EUR = 4.9734 RON |Data utilizarii cardului 1/04/2024'],
      ['05/04/2024', '05/04/2024', 900, null, '', '', '', 'FERMA TEST ROMAN |' + CARD + ' |Data utilizarii cardului 4/04/2024'],
      ['05/04/2024', '05/04/2024', 900, null, '', '', '', 'FERMA TEST ROMAN |' + CARD + ' |Data utilizarii cardului 4/04/2024'],
      ['09/04/2024', '09/04/2024', 300, null, 'ION POPESCU', 'RAIFFEISEN BANK S.A.', 'RO00RZBR0000060000000002', 'Rambursare credit card'],
      ['10/04/2024', '10/04/2024', 200, null, '', '', '', 'ATM AG. TEST BUCURESTI |' + CARD + ' |Data utilizarii cardului 10/04/2024'],
      ['11/04/2024', '11/04/2024', null, 700, '', '', '', 'MFMA0000 Ag. Test |' + CARD + ' |Depunere numerar MFM |Data utilizarii cardului 11/04/2024'],
      ['12/04/2024', '12/04/2024', 65.4, null, 'FURNIZOR ENERGIE SA', 'RAIFFEISEN BANK S.A.', 'RO00RZBR0000060000000003', 'DirectDebit FURNIZOR ENERGIE SA |123 456'],
      ['15/04/2024', '15/04/2024', null, 12.34, 'ION POPESCU', 'RAIFFEISEN BANK S.A.', 'RO00RZBR0000000000000004', 'DOB.DEP 30-000000000004'],
      ['15/04/2024', '15/04/2024', null, 1000, 'ION POPESCU', 'RAIFFEISEN BANK S.A.', 'RO00RZBR0000000000000004', 'CAP.DEP 30-000000000004'],
      ['16/04/2024', '16/04/2024', 1000, null, 'ION POPESCU', 'RAIFFEISEN BANK S.A.', '', 'RO00RZBR0000000000000005 |IB ALIMENTARE DEPOZIT'],
      ['17/04/2024', '17/04/2024', 99.5, null, 'ION POPESCU', 'RAIFFEISEN BANK S.A.', 'RO00RZBR0000060000000006', 'Schimb valutar EUR/RON |Rata schimb = 4.9766 |Schimb valutar'],
      ['18/04/2024', '18/04/2024', 250, null, 'MARIA POPESCU', 'ALTA BANCA S.A.', 'RO00ABCD0000000000000007', 'OPINS/1 |pt tata']
    ];
    var deb = 0, cre = 0;
    L.forEach(function (l) { deb += Math.round((l[2] || 0) * 100); cre += Math.round((l[3] || 0) * 100); });
    var open = 10000, money = function (c) { return (c / 100).toFixed(2); };
    add(1, { A: 'Perioada:', B: 'de la 01/04/2024 la 30/04/2024' });
    add(2, { A: 'Data generare extras:', B: '21.12.2026' });
    add(6, { A: 'Nume client:', B: 'ION POPESCU' });
    add(9, { A: 'Cod BIC Raiffeisen Bank:', B: 'RZBRROBU' });
    add(12, { A: 'Cod IBAN:', B: 'RO00RZBR0000060000000000', C: 'Tip cont:', D: 'curent', E: 'Valuta:', F: 'LEI' });
    add(14, { A: 'Sold initial', B: 'Rulaj debitor', C: 'Rulaj creditor', D: 'Sold final' });
    add(15, { A: money(open), B: opts.badDebit ? money(deb + 1) : money(deb), C: money(cre), D: money(open - deb + cre + (opts.badDebit ? -1 : 0)) });
    add(17, { A: 'Data inregistrare', B: 'Data tranzactiei', C: 'Suma debit', D: 'Suma credit', E: 'Nr. OP', F: 'Cod fiscal beneficiar',
      G: 'Ordonator final', H: 'Beneficiar final', I: 'Nume/Denumire \n ordonator/beneficiar', J: 'Denumire Banca \nordonator/ beneficiar',
      K: 'Nr. cont in/din care se \n efectueaza tranzactiile', L: 'Descrierea tranzactiei' });
    L.forEach(function (l, i) {
      var c = { A: l[0], B: l[1], L: l[7] };
      if (l[2] !== null) c.C = l[2];
      if (l[3] !== null) c.D = l[3];
      if (l[4]) { c.E = '1'; c.I = l[4]; c.J = l[5]; }
      if (l[6]) c.K = l[6];
      add(19 + i, c);
    });
    add(19 + L.length + 3, { A: 'Soldul creditor din acest cont se incadreaza in categoria depozitelor eligibile.' });
    var sheet = '<?xml version="1.0" encoding="UTF-8"?>\n<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>\n' +
      rows.join('\n') + '\n</sheetData></worksheet>';
    var blob = await B.xlsxWrite.zip([
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>' },
      { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>' },
      { name: 'xl/worksheets/sheet1.xml', text: sheet }
    ]);
    return blob.arrayBuffer();
  }
  B.demo = { build: build, statement: statement };
})(window.Buget = window.Buget || {});
