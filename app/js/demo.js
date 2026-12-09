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
        set(r, cCe, acc.label); set(r, cVal, start, formula);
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

  B.demo = { build: build };
})(window.Buget = window.Buget || {});
