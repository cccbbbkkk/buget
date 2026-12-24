// Puntea dintre portofel si pagina de analiza: din miscarile si constatarile lunare din baza construieste acelasi
// set de date pe care chelt.js il scoate dintr-un fisier xlsx, astfel incat taburile de analiza (rezumat, grafice,
// detaliu luna, „Ca in Excel”, comercianti, venituri) merg neschimbate peste datele din portofel.
//   build(raw)        : { transactions, categories, accounts, snapshots } -> set de date; nu atinge baza.
//   load(db, wallet)  : citeste tot portofelul din baza, in pagini, si intoarce datele brute pentru build().
// Cum se aseaza miscarile pe randuri:
//   - miscarile importate din aceeasi celula a foii (import_ref) refac randul din foaie, cu termenii lui;
//   - miscarile introduse de mana se strang pe luna + categorie + comerciant, ca in foaie: un rand pe comerciant,
//     cu zilele in eticheta si cate un termen pentru fiecare plata;
//   - transferurile cu „Imprumuturi si depozite (import)” sau cu un cont de felul „Depozit” sunt categoria Datorii, ca in foaie,
//     fie ca vin din foaie, din extras sau sunt scrise de mana; cu minus cand banii se intorc. Celelalte transferuri intre
//     conturile proprii nu sunt cheltuieli si nu apar.
// Doar miscarile din conturi in RON intra in situatii (ca in foaie, unde totul este in lei).
(function (B) {
  'use strict';

  var LOANS = 'imprumuturi si depozite (import)', UNASSIGNED = 'neatribuit (import)', TRANSFER_NAME = 'Datorii', PAGE = 1000;

  function round2(n) { return Math.round(n * 100) / 100; }
  function rowOf(cell) { var m = /(\d+)$/.exec(cell || ''); return m ? parseInt(m[1], 10) : 0; }
  function numOrNull(v) { return v === null || v === undefined ? null : Number(v); }

  // Soldul fiecarui cont la sfarsitul lunilor acoperite de extrase: { 'cont|AAAA-LL': { amount, through } }.
  // Ca in foaie, o plata cu cardul tine de luna in care s-a platit, nu de cea in care a inregistrat-o banca (deci dupa `date`).
  // Extrasele se inlantuie cat timp soldul initial al urmatorului este cel la care s-a ajuns si nu lipsesc zile multe; altfel
  // se porneste din nou de la soldul lui initial. Lunile din goluri nu primesc sold.
  function bankBalances(statements, lines) {
    var byAcc = {}, out = {};
    var cents = function (v) { return Math.round(Number(v) * 100); };
    var plus = function (iso, n) { return new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10) + n)).toISOString().slice(0, 10); };
    var monthEnd = function (key) { return new Date(Date.UTC(+key.slice(0, 4), +key.slice(5, 7), 0)).toISOString().slice(0, 10); };
    var of = function (id) { return byAcc[id] || (byAcc[id] = { st: [], ln: [] }); };
    (statements || []).forEach(function (s) { if (s.opening !== null && s.opening !== undefined && s.period_from && s.period_to) of(s.account_id).st.push(s); });
    (lines || []).forEach(function (l) { of(l.account_id).ln.push(l); });
    Object.keys(byAcc).forEach(function (id) {
      var a = byAcc[id], chains = [], c = null;
      a.st.sort(function (x, y) { return x.period_from < y.period_from ? -1 : x.period_from > y.period_from ? 1 : x.period_to < y.period_to ? 1 : -1; });
      a.st.forEach(function (s) {
        if (c && s.period_to <= c.to) return; // cuprins in cele dinainte
        var reached = c ? a.ln.reduce(function (t, l) { return t + (l.booking_date >= c.from && l.booking_date < s.period_from ? cents(l.amount) : 0); }, c.opening) : null;
        if (c && s.period_from <= plus(c.to, 7) && reached === cents(s.opening)) { c.to = s.period_to; return; }
        c = { from: s.period_from, to: s.period_to, opening: cents(s.opening) };
        chains.push(c);
      });
      chains.forEach(function (ch) {
        var mine = a.ln.filter(function (l) { return l.booking_date >= ch.from && l.booking_date <= ch.to; });
        for (var key = ch.from.slice(0, 7); ; key = plus(monthEnd(key), 1).slice(0, 7)) {
          var end = monthEnd(key);
          if (end > plus(ch.to, 3)) break; // extrasul se opreste uneori in ultima zi lucratoare a lunii
          out[id + '|' + key] = { amount: mine.reduce(function (t, l) { return t + (l.date <= end ? cents(l.amount) : 0); }, ch.opening) / 100, through: ch.to < end ? ch.to : end };
        }
      });
    });
    return out;
  }

  function build(raw, options) {
    options = options || {};
    var accounts = {}, outside = {}, catById = {}, isLei = function (a) { return (a.currency || 'RON') === 'RON'; };
    (raw.accounts || []).forEach(function (a) {
      accounts[a.id] = a;
      // capatul „din afara” al transferurilor din Datorii: contul importului sau, dupa legarea de extras, contul de depozite
      if (a.name.trim().toLowerCase() === LOANS || a.type === 'deposit') outside[a.id] = true;
    });
    (raw.categories || []).forEach(function (c) { catById[c.id] = c; });

    // 1. Miscarile care intra in situatii, pe feluri.
    var spend = [], incomes = [], skippedCurrency = 0, imported = 0, keys = {}, fxBought = {};
    (raw.transactions || []).forEach(function (t) {
      // Datorii: exact un capat al transferului e „in afara”; suma e cea din contul celalalt, care trebuie sa fie in lei
      var back = t.kind === 'transfer' && !!outside[t.account_id], debt = t.kind === 'transfer' && back !== !!outside[t.to_account_id];
      // Lei schimbati in valuta intre doua conturi proprii (sau inapoi): nu e in Datorii, dar banii ies din „La vedere” (avere.js)
      var src = accounts[t.account_id], dst = accounts[t.to_account_id];
      if (t.kind === 'transfer' && !debt && src && dst && !outside[src.id] && (src.currency || 'RON') !== (dst.currency || 'RON') && (isLei(src) || isLei(dst))) {
        var mk = String(t.date).slice(0, 7);
        fxBought[mk] = round2((fxBought[mk] || 0) + (isLei(src) ? Number(t.amount) : -Number(t.to_amount || 0)));
        keys[mk] = 1; if (t.import_ref) imported++;
        return;
      }
      var acc = accounts[debt && back ? t.to_account_id : t.account_id];
      if (acc && acc.currency && acc.currency !== 'RON') { skippedCurrency++; return; }
      var month = String(t.date).slice(0, 7), ref = t.import_ref || '', cell = ref ? (ref.split(' ')[1] || '') : '';
      var x = { t: t, month: month, cell: cell, amount: Number(t.amount), tip: Number(t.tip || 0), day: parseInt(String(t.date).slice(8, 10), 10),
        order: ref ? parseInt((/#(\d+)$/.exec(ref) || [0, 0])[1], 10) : 0 };
      if (ref) imported++;
      if (t.kind === 'income') { incomes.push(x); keys[month] = 1; return; }
      if (t.kind === 'transfer') {
        if (!debt) return;
        if (back) x.amount = -(t.to_amount === null || t.to_amount === undefined ? x.amount : Number(t.to_amount)); // bani intorsi
        x.transfer = true; x.place = back ? t.account_id : t.to_account_id;
      }
      spend.push(x); keys[month] = 1;
    });
    (raw.snapshots || []).forEach(function (s) { keys[String(s.month).slice(0, 7)] = 1; });
    // options.through = 'AAAA-LL': lunile merg pana la aceasta luna (de obicei cea curenta), ca sa se poata scrie in ea
    if (options.through) keys[options.through] = 1;
    var sorted = Object.keys(keys).sort();
    if (!sorted.length) throw new Error('In portofel nu exista inca miscari in lei.');

    // 2. Lunile: sir continuu de la prima la ultima luna cu date.
    var months = [], byKey = {};
    var y = parseInt(sorted[0].slice(0, 4), 10), mo = parseInt(sorted[0].slice(5), 10), lastKey = sorted[sorted.length - 1];
    for (;;) {
      var key = y + '-' + ('0' + mo).slice(-2);
      var m = { index: months.length, key: key, label: B.chelt.monthLabel(key), cols: {} };
      months.push(m); byKey[key] = m;
      if (key >= lastKey || months.length > 2400) break;
      if (++mo > 12) { mo = 1; y++; }
    }

    // 3. Categoriile: cele de cheltuieli din portofel care au miscari, in ordinea lor, apoi Datorii.
    var usedCat = {}, hasTransfers = false;
    spend.forEach(function (x) { if (x.transfer) hasTransfers = true; else usedCat[x.t.category_id || ''] = 1; });
    var categories = (raw.categories || []).filter(function (c) { return c.kind === 'expense' && (usedCat[c.id] || (options.allCategories && c.active !== false)); })
      .sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0) || a.name.localeCompare(b.name); })
      .map(function (c) { return { id: c.id, name: c.name, transfer: false }; });
    if (usedCat['']) categories.push({ id: '', name: 'Fara categorie', transfer: false });
    if (hasTransfers) categories.push({ id: '#transfer', name: TRANSFER_NAME, transfer: true });
    var catIndex = {};
    categories.forEach(function (c, i) { c.index = i; catIndex[c.id] = i; c.baseRows = {}; c.extra = []; c.merchantRow = {}; c.slotName = {}; });

    // 4. Grupurile: o celula din foaie sau, la miscarile de mana, luna + categorie + comerciant. O plata de mana la un
    //    comerciant care are deja rand importat in luna aceea se alatura acelui rand (asa se completeaza o luna veche).
    var groups = {}, order = [], importedBy = {};
    spend.filter(function (x) { return x.cell; }).concat(spend.filter(function (x) { return !x.cell; })).forEach(function (x) {
      var ci = x.transfer ? catIndex['#transfer'] : catIndex[x.t.category_id || ''];
      if (ci === undefined) return;
      var merchant = (x.t.merchant || '').trim().toLowerCase();
      var own = x.cell ? 'cell:' + x.cell : merchant ? 'm:' + merchant : x.t.note ? 'n:' + x.t.note.trim().toLowerCase() : x.place ? 'a:' + x.place : 'id:' + x.t.id;
      var gk = x.month + '|' + ci + '|' + own, mk = x.month + '|' + ci + '|' + merchant;
      var g = groups[gk] || (!x.cell && merchant ? importedBy[mk] : null);
      if (!g) {
        g = groups[gk] = { month: x.month, cat: ci, own: own, cell: x.cell, merchant: merchant, items: [] }; order.push(g);
        if (x.cell && merchant && !importedBy[mk]) importedBy[mk] = g;
      }
      g.items.push(x);
    });
    order.sort(function (a, b) { return a.month < b.month ? -1 : a.month > b.month ? 1 : 0; });

    // 5. Randurile: randurile din foaie raman in ordinea lor; un comerciant introdus de mana ia randul pe care il avea
    //    in foaie (daca e liber in luna aceea), altfel un rand nou, acelasi in toate lunile.
    order.forEach(function (g) {
      if (!g.cell) return;
      var c = categories[g.cat], r = rowOf(g.cell);
      c.baseRows[r] = 1; g.slot = 'r' + r;
      if (g.merchant && c.merchantRow[g.merchant] === undefined) c.merchantRow[g.merchant] = r;
      if (g.merchant && !c.slotName[g.slot]) c.slotName[g.slot] = g.merchant;
    });
    var taken = {};
    order.forEach(function (g) { if (g.cell) taken[g.month + '|' + g.cat + '|' + g.slot] = 1; });
    order.forEach(function (g) {
      if (g.cell) return;
      var c = categories[g.cat], base = g.merchant ? c.merchantRow[g.merchant] : undefined;
      if (base !== undefined && !taken[g.month + '|' + g.cat + '|r' + base]) g.slot = 'r' + base;
      else { g.slot = 'x' + g.own; if (c.extra.indexOf(g.slot) < 0) c.extra.push(g.slot); }
      if (g.merchant && !c.slotName[g.slot]) c.slotName[g.slot] = g.merchant;
      taken[g.month + '|' + g.cat + '|' + g.slot] = 1;
    });
    // slots[rand] = { category, merchant }: comerciantul care sta de obicei pe acel rand, ca un rand gol sa poata fi completat
    var HEADER = 1, row = HEADER + 1, slots = {};
    categories.forEach(function (c) {
      c.slotRow = {}; c.rowStart = row;
      function put(s) { slots[row] = { category: c.index, merchant: c.slotName[s] || '' }; c.slotRow[s] = row++; }
      Object.keys(c.baseRows).map(Number).sort(function (a, b) { return a - b; }).forEach(function (r) { put('r' + r); });
      c.extra.forEach(put);
      if (row === c.rowStart) row++; // o categorie fara nicio miscare primeste un rand gol, ca sa se vada si sa se poata scrie in ea
      c.rowEnd = row - 1;
    });
    var totalRow = row;

    // 6. Liniile.
    months.forEach(function (m) {
      m.byCategory = categories.map(function () { return { estimat: 0, cheltuit: 0, lines: 0 }; });
      m.lineCount = 0; m.tips = 0; m.accounts = []; m.incomes = [];
      m.recon = { arTrebui: null, arRamane: null, sunt: null, nuSunt: null, carry: null, curs: null, cashEur: null, savedEur: null, netWorthEur: null };
    });
    var lines = [];
    order.forEach(function (g) {
      var m = byKey[g.month], c = categories[g.cat];
      g.items.sort(function (a, b) {
        if (!!a.cell !== !!b.cell) return a.cell ? -1 : 1; // intai platile din foaie, in ordinea din formula
        return a.cell ? a.order - b.order : a.day - b.day || String(a.t.created_at || '').localeCompare(String(b.t.created_at || ''));
      });
      var terms = [], tip = 0, total = 0;
      g.items.forEach(function (x) {
        terms.push({ value: round2(x.amount), group: 0, ref: false }); total += x.amount;
        if (x.tip) { terms.push({ value: round2(x.tip), group: 0, ref: false, tip: true }); tip += x.tip; total += x.tip; }
      });
      total = round2(total);
      var first = g.items[0].t, label, comment = '';
      if (g.cell) {
        var note = first.note || '', cut = note.indexOf(' — ');
        label = cut >= 0 ? note.slice(0, cut) : note; comment = cut >= 0 ? note.slice(cut + 3) : '';
      } else {
        var name = (first.merchant || '').trim() || (first.note || '').trim() || (g.items[0].place && accounts[g.items[0].place].name.toLowerCase()) || c.name.toLowerCase();
        label = name + ' ' + g.items.map(function (x) { return x.day; }).join('.');
        if ((first.merchant || '').trim()) {
          var notes = [];
          g.items.forEach(function (x) { var n = (x.t.note || '').trim(); if (n && notes.indexOf(n) < 0) notes.push(n); });
          comment = notes.join('; ');
        }
      }
      var line = {
        month: m.index, row: c.slotRow[g.slot], ref: g.cell || '', category: c.index,
        label: label, merchant: g.merchant || (g.cell ? '' : null), codes: [], split: null,
        valoare: total, yn: 1, cheltuit: total, missingSpent: false,
        formula: terms.length > 1 ? terms.map(function (t, i) { return (i && t.value >= 0 ? '+' : '') + t.value; }).join('') : '',
        terms: terms, tip: round2(tip), comment: comment, manual: !g.cell, place: g.items[0].place && accounts[g.items[0].place].type === 'deposit' ? (isLei(accounts[g.items[0].place]) ? 'deposit' : 'fx') : null, tx: g.items.map(function (x) { return x.t; })
      };
      if (!line.merchant) line.merchant = '';
      lines.push(line);
      var bucket = m.byCategory[c.index];
      bucket.estimat += total; bucket.cheltuit += total; bucket.lines++; m.lineCount++;
      if (!c.transfer) m.tips += line.tip;
    });
    lines.sort(function (a, b) { return a.month - b.month || a.row - b.row; });
    months.forEach(function (m) {
      m.byCategory.forEach(function (b) { b.estimat = round2(b.estimat); b.cheltuit = round2(b.cheltuit); });
      m.cheltuit = round2(m.byCategory.reduce(function (s, b) { return s + b.cheltuit; }, 0));
      m.estimat = m.cheltuit; m.tips = round2(m.tips);
      m.cheltuitFaraTransferuri = round2(m.byCategory.reduce(function (s, b, i) { return s + (categories[i].transfer ? 0 : b.cheltuit); }, 0));
      m.fileEstimat = null; m.fileCheltuit = null; m.checkOk = true;
    });

    // 7. Conturi, venituri si constatarile lunii.
    var RECON = { eur_rate: 'curs', cash_eur: 'cashEur', saved_eur: 'savedEur', net_worth_eur: 'netWorthEur',
      expected_total: 'arTrebui', remaining_total: 'arRamane', actual_total: 'sunt' };
    var accByCell = {};
    (raw.snapshots || []).slice().sort(function (a, b) { return (a.sort_order || 0) - (b.sort_order || 0); }).forEach(function (s) {
      var m = byKey[String(s.month).slice(0, 7)];
      if (!m) return;
      if (s.kind === 'account' && s.account_id && !s.import_ref) return; // soldul scris in aplicatie: la 7b
      if (s.import_ref) m.sheet = true;
      if (s.kind === 'account') {
        var cell = s.import_ref ? (s.import_ref.split(' ')[1] || '') : '', label = s.label || '';
        var a = { row: 0, ref: cell, label: label, start: numOrNull(s.expected), real: numOrNull(s.amount), formula: '', incomes: [],
          kind: /chirie/i.test(label) ? 'chirie' : /imprumut|restituit/i.test(label) ? 'creanta' : 'cont' };
        m.accounts.push(a);
        if (cell) accByCell[m.key + '|' + cell] = a;
      } else if (RECON[s.kind]) {
        m.recon[RECON[s.kind]] = numOrNull(s.amount);
      }
    });
    incomes.sort(function (a, b) { return a.month < b.month ? -1 : a.month > b.month ? 1 : a.day - b.day; });
    incomes.forEach(function (x) {
      var m = byKey[x.month], t = x.t, cat = catById[t.category_id];
      var a = x.cell ? accByCell[m.key + '|' + x.cell] : null;
      if (!a) {
        var fromNote = /randul „(.*)” din foaie/.exec(t.note || '');
        var label = fromNote ? fromNote[1] : (accounts[t.account_id] ? accounts[t.account_id].name : 'venit');
        a = m.accounts.filter(function (q) { return q.added && q.label === label; })[0];
        if (!a) { a = { row: 0, ref: x.cell || '', label: label, start: null, real: null, formula: '', incomes: [], kind: 'cont', added: true }; m.accounts.push(a); }
      }
      var inc = { amount: round2(x.amount), received: true, source: cat && /chirie/i.test(cat.name) ? 'chirie' : 'formula' };
      a.incomes.push(inc);
      // in plus fata de foaie: ziua, categoria venitului, de la cine si nota (fara nota pusa de import, care doar numeste randul din foaie)
      var note = (t.note || '').trim();
      m.incomes.push({ account: a.label, row: 0, ref: a.ref, amount: inc.amount, received: true, source: inc.source,
        day: x.day, category: cat ? cat.name : '', merchant: (t.merchant || '').trim(), note: /din foaie/.test(note) ? '' : note });
    });
    // Veniturile pe care foaia le avea „la inceput”, si cele sterse intre timp (de ex. capitalul unui depozit, inlocuit de transferul
    // din extras): scazute din „ar trebui” al foii, dau ce s-a adus cu adevarat din luna dinainte.
    var sheetIncome = {};
    (raw.transactions || []).concat((raw.deletedIncomes || []).filter(function (t) { return t.deleted_at; })).forEach(function (t) {
      if (t.kind !== 'income' || !t.import_ref) return;
      var k = t.import_ref.split(' ')[0];
      sheetIncome[k] = (sheetIncome[k] || 0) + Number(t.amount);
    });
    // 7b. Lunile care nu vin din foaie: soldul gasit pe fiecare cont in lei, scris de om sau, daca nu, luat din extras.
    //     Luna primeste un total gasit doar cand toate conturile au sold; altfel ar parea ca lipsesc bani.
    //     Conturile in EUR (si depozitele in EUR) stau separat, in `foundEur`: cand au toate sold, `fx` le da valoarea in lei,
    //     la cursul scris pentru luna sau, daca nu e scris, la ultimul curs cunoscut (`rate.from` = luna lui).
    var bank = bankBalances(raw.statements, raw.bankLines), manual = {}, manualRate = {}, lastRate = null;
    (raw.snapshots || []).forEach(function (s) { if (s.kind === 'eur_rate' && !s.import_ref) manualRate[String(s.month).slice(0, 7)] = { id: s.id, amount: Number(s.amount) }; });
    (raw.snapshots || []).forEach(function (s) { if (s.kind === 'account' && s.account_id && !s.import_ref) manual[s.account_id + '|' + String(s.month).slice(0, 7)] = { id: s.id, amount: Number(s.amount) }; });
    months.forEach(function (m) {
      m.fxBought = fxBought[m.key] || 0;
      if (m.recon.curs) lastRate = { value: m.recon.curs, from: m.key };
      if (m.sheet) return;
      m.found = []; m.foundEur = []; m.otherCurrency = []; m.rate = { manual: manualRate[m.key] || null, value: lastRate && lastRate.value, from: lastRate && lastRate.from };
      (raw.accounts || []).forEach(function (a) {
        var k = a.id + '|' + m.key, own = manual[k] || null, st = bank[k] || null;
        if (a.deleted_at || (isLei(a) && outside[a.id]) || a.type === 'credit_card' || a.name.trim().toLowerCase() === UNASSIGNED) return;
        if (a.active === false && !own && !st) return;
        if (!isLei(a) && a.currency !== 'EUR') { m.otherCurrency.push(a.name + ' (' + a.currency + ')'); return; }
        (isLei(a) ? m.found : m.foundEur).push({ account_id: a.id, name: a.name, manual: own, bank: st, value: own ? own.amount : st ? st.amount : null });
      });
      if (m.foundEur.length && m.rate.value && m.foundEur.every(function (f) { return f.value !== null; })) {
        var eur = round2(m.foundEur.reduce(function (t, f) { return t + f.value; }, 0));
        m.fx = { eur: eur, rate: m.rate.value, from: m.rate.from, value: round2(eur * m.rate.value) };
      }
      if (!m.found.length || m.found.some(function (f) { return f.value === null; })) return;
      m.recon.sunt = round2(m.found.reduce(function (t, f) { return t + f.value; }, 0));
      m.found.forEach(function (f) {
        var a = m.accounts.filter(function (q) { return q.label === f.name; })[0];
        if (!a) { a = { row: 0, ref: '', label: f.name, start: null, real: null, formula: '', incomes: [], kind: 'cont', added: true }; m.accounts.push(a); }
        a.real = f.value;
      });
    });
    var maxAccounts = 0;
    months.forEach(function (m) {
      m.accounts.forEach(function (a, i) { a.row = totalRow + 1 + i; });
      m.incomes.forEach(function (inc) { var a = m.accounts.filter(function (q) { return q.label === inc.account; })[0]; inc.row = a ? a.row : 0; });
      if (m.accounts.length > maxAccounts) maxAccounts = m.accounts.length;
      m.incomeReceived = round2(m.incomes.reduce(function (s, i) { return s + i.amount; }, 0));
      m.incomeExpected = m.incomeReceived;
      if (m.recon.arTrebui !== null) {
        m.recon.carry = round2(m.recon.arTrebui - (sheetIncome[m.key] || 0));
        m.recon.arTrebui = round2(m.recon.carry + m.incomeReceived);
      }
      if (m.recon.sunt !== null && m.recon.arTrebui !== null) m.recon.nuSunt = round2(m.recon.arTrebui - m.cheltuit - m.recon.sunt);
    });

    // 8. Comercianti, ca in chelt.js.
    var merchantMap = {};
    lines.forEach(function (l) {
      if (!l.merchant || categories[l.category].transfer || l.cheltuit === 0) return;
      var e = merchantMap[l.merchant] || (merchantMap[l.merchant] = { name: l.merchant, total: 0, tips: 0, months: {}, categories: {} });
      e.total += l.cheltuit; e.tips += l.tip; e.months[l.month] = 1;
      e.categories[l.category] = (e.categories[l.category] || 0) + l.cheltuit;
    });
    var merchants = Object.keys(merchantMap).map(function (k) {
      var e = merchantMap[k];
      var topCat = Object.keys(e.categories).sort(function (a, b) { return e.categories[b] - e.categories[a]; })[0];
      return { name: e.name, total: round2(e.total), tips: round2(e.tips), months: Object.keys(e.months).length, category: parseInt(topCat, 10) };
    }).sort(function (a, b) { return b.total - a.total; });

    var lastUsed = -1;
    months.forEach(function (m) { if (m.cheltuit !== 0) lastUsed = m.index; });
    categories.forEach(function (c) { delete c.baseRows; delete c.extra; delete c.merchantRow; delete c.slotRow; delete c.slotName; });
    var warnings = [];
    if (skippedCurrency) warnings.push(skippedCurrency + ' miscari din conturi in alta moneda decat RON nu intra in situatii.');

    return {
      meta: {
        source: 'portofel', sheetName: 'portofel', sheetNames: ['portofel'], cellCount: (raw.transactions || []).length, formulaCount: 0, commentCount: 0,
        headerRow: HEADER, totalRow: totalRow, sumRow: totalRow + maxAccounts + 1,
        firstMonth: months[0].key, lastMonth: months[months.length - 1].key,
        lastUsedMonth: lastUsed >= 0 ? months[lastUsed].key : null, tipThreshold: options.tipThreshold || 0,
        transactionCount: (raw.transactions || []).length, importedCount: imported, skippedCurrency: skippedCurrency
      },
      months: months, categories: categories, lines: lines, merchants: merchants, warnings: warnings, sourceCodes: {}, slots: slots,
      checks: { monthsMismatch: [], fractionalYn: [], unpaid: [], missingSpent: [],
        noLabel: lines.filter(function (l) { return !l.label; }), negative: lines.filter(function (l) { return l.cheltuit < 0; }), unparsed: [] }
    };
  }

  // Citeste tot portofelul. Baza intoarce cel mult 1000 de randuri pe cerere, deci tabelele mari se citesc in pagini.
  // Prima pagina spune si cate randuri sunt in total; celelalte pagini se cer apoi toate deodata, nu una dupa alta.
  // make(count) construieste cererea; cu count = true cere si numarul total de randuri.
  async function pages(make, what, onProgress, pageSize) {
    var size = pageSize || PAGE, got = 0;
    async function page(i, count) {
      var res = await make(count).range(i * size, (i + 1) * size - 1);
      if (res.error) throw new Error(what + ': ' + res.error.message);
      got += res.data.length;
      if (onProgress) onProgress(got);
      return res;
    }
    var first = await page(0, true);
    if (first.data.length < size) return first.data;
    var n = typeof first.count === 'number' ? Math.max(1, Math.ceil(first.count / size)) : 1, rest = [];
    for (var i = 1; i < n; i++) rest.push(page(i, false));
    var parts = [first].concat(await Promise.all(rest)).map(function (r) { return r.data; });
    // daca s-au adaugat randuri intre timp (ultima pagina plina), se citeste mai departe, pagina cu pagina
    for (var j = n; parts[parts.length - 1].length === size; j++) parts.push((await page(j, false)).data);
    return [].concat.apply([], parts);
  }
  async function load(db, walletId, onProgress, pageSize) {
    function one(res, what) { if (res.error) throw new Error(what + ': ' + res.error.message); return res.data; }
    var count = function (yes) { return yes ? { count: 'exact' } : undefined; };
    var all = await Promise.all([
      db.from('accounts').select('id, name, type, currency, active, deleted_at').eq('wallet_id', walletId).order('sort_order').order('name'),
      db.from('categories').select('id, name, kind, sort_order, active').eq('wallet_id', walletId),
      pages(function (c) {
        return db.from('transactions').select('id, kind, date, amount, tip, merchant, note, account_id, to_account_id, to_amount, category_id, import_ref, created_at', count(c))
          .eq('wallet_id', walletId).is('deleted_at', null).order('date').order('id');
      }, 'miscari', onProgress, pageSize),
      pages(function (c) {
        return db.from('balance_snapshots').select('id, month, kind, label, account_id, amount, expected, sort_order, import_ref', count(c))
          .eq('wallet_id', walletId).order('month').order('id');
      }, 'constatari lunare', null, pageSize),
      pages(function (c) {
        return db.from('transactions').select('id, kind, amount, import_ref, deleted_at', count(c))
          .eq('wallet_id', walletId).eq('kind', 'income').eq('source', 'import').not('deleted_at', 'is', null).order('id');
      }, 'venituri sterse', null, pageSize),
      pages(function (c) {
        return db.from('bank_statements').select('id, account_id, period_from, period_to, opening', count(c)).eq('wallet_id', walletId).order('period_from').order('id');
      }, 'extrase', null, pageSize),
      pages(function (c) {
        return db.from('bank_lines').select('id, account_id, booking_date, date, amount', count(c)).eq('wallet_id', walletId).order('date').order('id');
      }, 'liniile extraselor', null, pageSize)
    ]);
    return { accounts: one(all[0], 'conturi'), categories: one(all[1], 'categorii'), transactions: all[2], snapshots: all[3], deletedIncomes: all[4], statements: all[5], bankLines: all[6] };
  }

  B.bridge = { build: build, load: load, bankBalances: bankBalances };
})(window.Buget = window.Buget || {});
