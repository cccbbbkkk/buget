// Importul istoricului din foaia xlsx in portofel.
//   plan(d)    : setul de date citit de chelt.js -> lista de miscari (cheltuieli, venituri, transferuri); nu atinge baza.
//   run(...)   : scrie miscarile in baza, in transe, marcate `source = 'import'` si cu celula de origine.
//   remove(...): sterge tot ce a venit din import, ca importul sa poata fi reluat de la zero.
// Reguli (hotarate pe 2026-12-09, vezi intrebari-deschise.md din documentele de lucru):
//   - fiecare termen din formula unui rand devine o miscare; bacsisul se lipeste de comanda dinaintea lui;
//   - ziua se ia din eticheta cand numarul de zile se potriveste cu numarul de plati, altfel este 13;
//   - contul vine din prescurtarea din eticheta (rf, cc, bm...); fara prescurtare -> contul „Neatribuit (import)”;
//   - randurile din categoriile de transfer (Datorii) devin transferuri catre „Imprumuturi si depozite (import)”.
(function (B) {
  'use strict';

  var DEFAULT_DAY = 13, BATCH = 500;
  var UNASSIGNED = 'Neatribuit (import)', LOANS = 'Imprumuturi si depozite (import)', ADJUST = 'Ajustari (import)';
  var CODE_TYPE = { bm: 'meal_vouchers', b: 'meal_vouchers', cc: 'credit_card' };

  function round2(n) { return Math.round(n * 100) / 100; }
  function daysIn(key) { return new Date(parseInt(key.slice(0, 4), 10), parseInt(key.slice(5), 10), 0).getDate(); }
  function iso(key, day) { return key + '-' + ('0' + day).slice(-2); }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }

  // „magazin rf12.14.20 bm.17.25” -> [{ code: 'rf', days: [12, 14, 20] }, { code: 'bm', days: [17, 25] }]
  function segments(label, merchant, known) {
    var rest = label.toLowerCase().slice(merchant.length), out = [], m;
    var re = /(?:^|[\s|])([a-z]{1,2})?[.\s]?(\d{1,2}(?:[.,]\d{1,2})*)(?=$|[\s|])/g;
    while ((m = re.exec(rest))) {
      out.push({ code: m[1] && known[m[1]] ? m[1] : null, days: m[2].split(/[.,]/).map(function (x) { return parseInt(x, 10); }) });
    }
    return out;
  }

  // Numele de cont propus pentru un rand de venit din foaie: fara zile si sume („ion 11” si „ion 30” -> „ion”,
  // „cash 22-8” -> „cash”), iar tot ce incepe cu „retur” merge pe un singur cont „retururi”. Numele randului din
  // foaie ramane in nota fiecarui venit, deci se vede de unde a venit.
  function accountGroup(label) {
    var s = String(label || '').trim().toLowerCase();
    if (/^retur/.test(s)) return 'retururi';
    var g = s.replace(/[+\-]?\d+(?:[.,\-]\d+)*/g, ' ').replace(/[\s+\-.,]+$/, '').replace(/\s+/g, ' ').trim();
    return g || s || 'fara nume';
  }

  function plan(d, options) {
    options = options || {};
    var known = d.sourceCodes || {}, movements = [], snapshots = [], codes = {}, incomeAccounts = {}, incomeLabels = {}, categories = {}, incomeCategories = {};
    var stats = { months: 0, expense: 0, income: 0, transfer: 0, realDay: 0, defaultDay: 0, unassigned: 0, tips: 0, adjustments: 0, incomeRealDay: 0, snapshotMonths: 0, netWorthMonths: 0, badMonths: [] };
    var lastUsed = -1;
    d.months.forEach(function (m) { if (m.cheltuit !== 0) lastUsed = m.index; });
    var linesByMonth = {};
    d.lines.forEach(function (l) { (linesByMonth[l.month] || (linesByMonth[l.month] = [])).push(l); });

    d.months.forEach(function (m) {
      if (m.index > lastUsed) return;
      if (options.from && m.key < options.from) return;
      if (options.to && m.key > options.to) return;
      stats.months++;
      var maxDay = daysIn(m.key), monthSum = 0;

      (linesByMonth[m.index] || []).forEach(function (l) {
        if (l.cheltuit === 0) return;
        var cat = d.categories[l.category], parts = [];
        var termSum = l.terms ? l.terms.reduce(function (s, t) { return s + t.value; }, 0) : null;
        // Termenii se folosesc doar cand dau exact suma platita; altfel randul intra ca o singura miscare.
        var usable = l.terms && l.terms.length > 1 && Math.abs(termSum - l.valoare) < 0.005 && Math.abs(l.cheltuit - l.valoare) < 0.005;
        if (usable) {
          l.terms.forEach(function (t) {
            if (t.tip && parts.length && !cat.transfer) { parts[parts.length - 1].tip = round2(parts[parts.length - 1].tip + t.value); return; }
            if (t.value !== 0) parts.push({ amount: t.value, tip: 0, group: t.group });
          });
        }
        if (!parts.length) parts = [{ amount: round2(l.cheltuit), tip: 0, group: 0 }];
        var drift = round2(l.cheltuit - parts.reduce(function (s, p) { return s + p.amount + p.tip; }, 0));
        if (drift !== 0) {
          var big = parts.reduce(function (a, p) { return Math.abs(p.amount) > Math.abs(a.amount) ? p : a; }, parts[0]);
          big.amount = round2(big.amount + drift);
        }
        parts = parts.filter(function (p) { return p.amount !== 0; });
        if (!parts.length) return;

        // contul si ziua, din eticheta
        var lineCode = l.codes.length === 1 ? l.codes[0] : null, groups = [];
        parts.forEach(function (p) { p.code = lineCode; p.day = null; if (groups.indexOf(p.group) < 0) groups.push(p.group); });
        var segs = l.label ? segments(l.label, l.merchant || '', known) : [];
        function giveDays(list, days) {
          if (days.length !== list.length || !days.every(function (x) { return x >= 1 && x <= maxDay; })) return;
          list.forEach(function (p, i) { p.day = days[i]; });
        }
        if (segs.length === groups.length) {
          groups.forEach(function (g, i) {
            var list = parts.filter(function (p) { return p.group === g; });
            if (segs[i].code) list.forEach(function (p) { p.code = segs[i].code; });
            giveDays(list, segs[i].days);
          });
        } else if (segs.length === 1) {
          giveDays(parts, segs[0].days);
        }

        parts.forEach(function (p, k) {
          var accountKey = p.code ? 'code:' + p.code : 'none';
          if (p.code) codes[p.code] = (codes[p.code] || 0) + 1; else stats.unassigned++;
          if (p.day) stats.realDay++; else stats.defaultDay++;
          var mv = {
            date: iso(m.key, p.day || DEFAULT_DAY), merchant: l.merchant || null,
            note: (l.label || '') + (l.comment ? (l.label ? ' — ' : '') + l.comment : '') || null,
            ref: m.key + ' ' + l.ref + (parts.length > 1 ? ' #' + (k + 1) : ''), month: m.key
          };
          if (cat.transfer) {
            // bani dati cu imprumut sau pusi deoparte; o suma negativa inseamna ca s-au intors
            mv.kind = 'transfer'; mv.amount = Math.abs(p.amount); mv.tip = 0;
            mv.account = p.amount > 0 ? accountKey : 'loans'; mv.toAccount = p.amount > 0 ? 'loans' : accountKey;
            stats.transfer++;
          } else {
            mv.kind = 'expense'; mv.amount = p.amount; mv.tip = p.tip; mv.account = accountKey; mv.category = cat.name;
            categories[cat.name] = (categories[cat.name] || 0) + 1;
            stats.expense++; if (p.tip) stats.tips++;
          }
          monthSum += p.amount + p.tip;
          movements.push(mv);
        });
      });
      if (Math.abs(round2(monthSum) - m.cheltuit) > 0.011) stats.badMonths.push(m.key);

      // Veniturile vin din formulele soldurilor. Un termen negativ (ajustare, bani scosi) se pastreaza ca venit negativ,
      // in categoria „Ajustari (import)”, ca sa poata fi gasit si lamurit mai tarziu; asa venitul lunii ramane cel din foaie.
      // Ziua: numerele din numele randului („cash 22-8” = 22 si 8), cand sunt tot atatea cati termeni are formula.
      var perRow = {};
      (m.incomes || []).forEach(function (inc) { (perRow[inc.row] || (perRow[inc.row] = [])).push(inc); });
      Object.keys(perRow).forEach(function (r) {
        var list = perRow[r], days = ((list[0].account || '').match(/\d+/g) || []).map(Number);
        if (days.length === list.length && days.every(function (x) { return x >= 1 && x <= maxDay; })) list.forEach(function (inc, i) { inc.day = days[i]; });
      });
      (m.incomes || []).forEach(function (inc, k) {
        if (!inc.received) return;
        var raw = (inc.account || '').trim().toLowerCase() || 'fara nume', label = accountGroup(raw);
        var adjust = inc.amount < 0;
        var category = adjust ? ADJUST : inc.source === 'chirie' ? 'Chirie' : 'Salariu';
        var key = inc.source === 'chirie' ? 'none' : 'acc:' + label;
        if (key !== 'none') {
          incomeAccounts[label] = (incomeAccounts[label] || 0) + 1;
          var seen = incomeLabels[label] || (incomeLabels[label] = []);
          if (seen.indexOf(raw) < 0) seen.push(raw);
        }
        incomeCategories[category] = (incomeCategories[category] || 0) + 1;
        movements.push({ kind: 'income', date: iso(m.key, inc.day || DEFAULT_DAY), amount: round2(inc.amount), tip: 0, account: key, category: category,
          merchant: null, note: (adjust ? 'ajustare de lamurit (scadere in formula soldului), randul „' : 'venit, randul „') + (inc.account || '') + '” din foaie',
          ref: m.key + ' ' + inc.ref + ' v' + (k + 1), month: m.key });
        stats.income++; if (adjust) stats.adjustments++; if (inc.day) stats.incomeRealDay++;
      });

      // Constatarile lunii: soldul fiecarui rand de cont, cursul si totalurile. Nu sunt miscari; merg in balance_snapshots.
      function snap(kind, amount, extra) {
        var s = { month: m.key, kind: kind, label: null, amount: amount === null || amount === undefined ? null : amount, expected: null, order: 0, ref: m.key };
        if (extra) Object.keys(extra).forEach(function (k) { s[k] = extra[k]; });
        if (s.amount === null && s.expected === null) return;
        snapshots.push(s);
      }
      var had = snapshots.length;
      (m.accounts || []).forEach(function (a) {
        if (!(a.label || '').trim()) return;
        snap('account', a.real, { label: a.label.trim(), expected: a.start, order: a.row, ref: m.key + ' ' + a.ref });
      });
      var rc = m.recon || {};
      snap('eur_rate', rc.curs); snap('cash_eur', rc.cashEur); snap('saved_eur', rc.savedEur); snap('net_worth_eur', rc.netWorthEur);
      snap('expected_total', rc.arTrebui); snap('remaining_total', rc.arRamane); snap('actual_total', rc.sunt);
      if (snapshots.length > had) stats.snapshotMonths++;
      if (rc.netWorthEur !== null && rc.netWorthEur !== undefined) stats.netWorthMonths++;
    });

    return { movements: movements, snapshots: snapshots, codes: codes, incomeAccounts: incomeAccounts, incomeLabels: incomeLabels, categories: categories, incomeCategories: incomeCategories,
      stats: stats, sourceCodes: known, names: { unassigned: UNASSIGNED, loans: LOANS } };
  }

  // Conturile propuse pentru fiecare prescurtare / rand de venit. Utilizatorul le poate schimba inainte de import.
  // Intoarce [{ key, label, count, suggest }], unde suggest este numele contului nou propus.
  function capital(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }
  function accountKeys(p) {
    var out = [];
    Object.keys(p.codes).sort(function (a, b) { return p.codes[b] - p.codes[a]; }).forEach(function (c) {
      out.push({ key: 'code:' + c, label: 'prescurtarea „' + c + '” din etichete', count: p.codes[c], suggest: capital(p.sourceCodes[c] || c), type: CODE_TYPE[c] || 'current' });
    });
    Object.keys(p.incomeAccounts).sort(function (a, b) { return p.incomeAccounts[b] - p.incomeAccounts[a]; }).forEach(function (a) {
      var rows = (p.incomeLabels && p.incomeLabels[a]) || [a];
      var shown = rows.slice(0, 4).map(function (r) { return '„' + r + '”'; }).join(', ') + (rows.length > 4 ? ' si inca ' + (rows.length - 4) : '');
      out.push({ key: 'acc:' + a, label: 'venituri pe ' + (rows.length > 1 ? 'randurile ' : 'randul ') + shown, count: p.incomeAccounts[a], suggest: capital(a),
        type: /bonuri/.test(a) ? 'meal_vouchers' : /depo/.test(a) ? 'deposit' : /cash|ca\$h/.test(a) ? 'cash' : 'current' });
    });
    return out;
  }

  function must(res, what) {
    if (res.error) throw new Error(what + ': ' + res.error.message);
    return res.data;
  }
  function todayIso() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }

  // Randurile de scris in baza, din plan. accountId: cheia contului din plan -> id; catId: 'expense:nume' -> id.
  function toRows(p, walletId, accountId, catId) {
    var rows = p.movements.map(function (mv) {
      var from = accountId[mv.account], to = mv.toAccount ? accountId[mv.toAccount] : null;
      return { id: uuid(), wallet_id: walletId, kind: mv.kind, date: mv.date, account_id: from, to_account_id: to, to_amount: null,
        category_id: mv.kind === 'transfer' ? null : catId[mv.kind + ':' + mv.category.toLowerCase()],
        amount: mv.amount, tip: mv.tip, merchant: mv.merchant, note: mv.note, source: 'import', import_ref: mv.ref };
    });
    // Un transfer intre doua prescurtari puse pe acelasi cont nu poate exista; nu apare cu regulile de acum, dar se verifica.
    rows = rows.filter(function (r) { return r.kind !== 'transfer' || r.account_id !== r.to_account_id; });
    var snaps = (p.snapshots || []).map(function (s) {
      return { id: uuid(), wallet_id: walletId, month: s.month + '-01', kind: s.kind, label: s.label, amount: s.amount, expected: s.expected,
        sort_order: s.order, source: 'import', import_ref: s.ref };
    });
    return { transactions: rows, snapshots: snaps };
  }

  // mapping: { 'code:rf': { id } | { create: 'nume', type } | null (= neatribuit) }
  // Conturile create aici au soldul de pornire 0 la data de azi, deci miscarile vechi importate nu le schimba soldul.
  async function run(db, walletId, p, mapping, onProgress, details) {
    var accounts = must(await db.from('accounts').select('id, name').eq('wallet_id', walletId).is('deleted_at', null), 'conturi');
    var byName = {}, created = { accounts: [], categories: [] };
    accounts.forEach(function (a) { byName[a.name.toLowerCase()] = a.id; });
    async function accountByName(name, type) {
      var k = name.trim().toLowerCase();
      if (byName[k]) return byName[k];
      var id = uuid();
      must(await db.from('accounts').insert({ id: id, wallet_id: walletId, name: name.trim(), type: type || 'other', currency: 'RON',
        initial_balance: 0, initial_balance_date: todayIso() }), 'cont nou „' + name + '”');
      byName[k] = id; created.accounts.push(id);
      return id;
    }
    var used = {};
    p.movements.forEach(function (mv) { used[mv.account] = true; if (mv.toAccount) used[mv.toAccount] = true; });
    var accountId = {};
    for (var key of Object.keys(used)) {
      var choice = mapping ? mapping[key] : undefined;
      if (key === 'loans') accountId[key] = await accountByName(LOANS, 'other');
      else if (key === 'none' || !choice) accountId[key] = await accountByName(UNASSIGNED, 'other');
      else if (choice.id) accountId[key] = choice.id;
      else accountId[key] = await accountByName(choice.create, choice.type);
    }

    var cats = must(await db.from('categories').select('id, name, kind').eq('wallet_id', walletId), 'categorii');
    var catId = {};
    cats.forEach(function (c) { catId[c.kind + ':' + c.name.toLowerCase()] = c.id; });
    async function categoryId(kind, name, order) {
      var k = kind + ':' + name.toLowerCase();
      if (catId[k]) return catId[k];
      var id = uuid();
      must(await db.from('categories').insert({ id: id, wallet_id: walletId, name: name, kind: kind, sort_order: 100 + order }), 'categorie noua „' + name + '”');
      catId[k] = id; created.categories.push(id);
      return id;
    }
    var n = 0;
    for (var name of Object.keys(p.categories)) await categoryId('expense', name, n++);
    for (var iname of Object.keys(p.incomeCategories)) await categoryId('income', iname, n++);

    var built = toRows(p, walletId, accountId, catId), rows = built.transactions, snaps = built.snapshots;
    for (var i = 0; i < rows.length; i += BATCH) {
      must(await db.from('transactions').insert(rows.slice(i, i + BATCH)), 'scrierea miscarilor ' + (i + 1) + '-' + Math.min(i + BATCH, rows.length));
      if (onProgress) onProgress(Math.min(i + BATCH, rows.length), rows.length);
    }
    for (var j = 0; j < snaps.length; j += BATCH) {
      must(await db.from('balance_snapshots').insert(snaps.slice(j, j + BATCH)), 'scrierea constatarilor lunare ' + (j + 1) + '-' + Math.min(j + BATCH, snaps.length));
    }
    var info = { count: rows.length, snapshots: snaps.length, months: p.stats.months, expense: p.stats.expense, income: p.stats.income, transfer: p.stats.transfer };
    if (details) Object.keys(details).forEach(function (k) { info[k] = details[k]; });
    must(await db.rpc('log_import', { p_wallet: walletId, p_details: info }), 'jurnal');
    return { count: rows.length, snapshots: snaps.length, created: created };
  }

  async function remove(db, walletId) {
    return must(await db.rpc('delete_imported', { p_wallet: walletId }), 'stergerea importului');
  }
  async function count(db, walletId) {
    var res = await db.from('transactions').select('id', { count: 'exact', head: true }).eq('wallet_id', walletId).eq('source', 'import');
    if (res.error) throw new Error('numararea importului: ' + res.error.message);
    return res.count || 0;
  }

  // Veniturile din plan care nu sunt inca in baza (de exemplu dupa ce s-a schimbat regula de citire a foii).
  // existing: veniturile venite din import, [{ amount, account_id, import_ref }], cu tot cu cele sterse de mana (ca sa nu
  // reapara). Potrivirea se face pe luna + celula: indexul „vN” din import_ref se muta cand apar venituri noi in luna.
  // Intr-o celula, intai dupa suma, apoi restul unul la unul (o suma schimbata de mana in portofel nu se dubleaza).
  // Intoarce { movements, counts: { cheie de cont: cate }, guess: { cheie: contul folosit pana acum }, months }.
  function missingIncomes(p, existing) {
    function cellOf(ref) { return (ref || '').replace(/ v\d+$/, ''); }
    var have = {}, votes = {};
    (existing || []).forEach(function (e) {
      var c = cellOf(e.import_ref);
      (have[c] || (have[c] = [])).push({ amount: round2(Number(e.amount)), account: e.account_id, used: false });
    });
    function vote(key, account) {
      if (!account) return;
      var v = votes[key] || (votes[key] = {});
      v[account] = (v[account] || 0) + 1;
    }
    var byCell = {}, order = [];
    p.movements.forEach(function (mv) {
      if (mv.kind !== 'income') return;
      var c = cellOf(mv.ref);
      if (!byCell[c]) { byCell[c] = []; order.push(c); }
      byCell[c].push(mv);
    });
    var list = [], counts = {}, months = {};
    order.forEach(function (c) {
      var pool = have[c] || [], left = [];
      byCell[c].forEach(function (mv) {
        var hit = pool.filter(function (e) { return !e.used && Math.abs(e.amount - mv.amount) < 0.005; })[0];
        if (hit) { hit.used = true; vote(mv.account, hit.account); } else left.push(mv);
      });
      left.forEach(function (mv) {
        var other = pool.filter(function (e) { return !e.used; })[0];
        if (other) { other.used = true; vote(mv.account, other.account); return; }
        list.push(mv); counts[mv.account] = (counts[mv.account] || 0) + 1; months[mv.month] = (months[mv.month] || 0) + 1;
      });
    });
    var guess = {};
    Object.keys(votes).forEach(function (k) {
      guess[k] = Object.keys(votes[k]).sort(function (a, b) { return votes[k][b] - votes[k][a]; })[0];
    });
    return { movements: list, counts: counts, guess: guess, months: months };
  }
  async function findMissingIncomes(db, walletId, p) {
    var rows = [], size = 1000;
    for (var from = 0; ; from += size) {
      var page = must(await db.from('transactions').select('amount, account_id, import_ref').eq('wallet_id', walletId).eq('source', 'import').eq('kind', 'income')
        .order('id').range(from, from + size - 1), 'veniturile importate');
      rows = rows.concat(page);
      if (page.length < size) break;
    }
    return missingIncomes(p, rows);
  }
  // Scrie doar veniturile lipsa; restul importului (si legaturile lui cu extrasele) ramane neatins.
  async function addIncomes(db, walletId, miss, mapping, details) {
    var cats = {};
    miss.movements.forEach(function (mv) { cats[mv.category] = (cats[mv.category] || 0) + 1; });
    var sub = { movements: miss.movements, snapshots: [], categories: {}, incomeCategories: cats,
      stats: { months: Object.keys(miss.months).length, expense: 0, income: miss.movements.length, transfer: 0 } };
    var info = { added: 'incomes' };
    if (details) Object.keys(details).forEach(function (k) { info[k] = details[k]; });
    return run(db, walletId, sub, mapping, null, info);
  }

  B.importer = { plan: plan, accountKeys: accountKeys, run: run, remove: remove, count: count, segments: segments, accountGroup: accountGroup, toRows: toRows,
    missingIncomes: missingIncomes, findMissingIncomes: findMissingIncomes, addIncomes: addIncomes,
    DEFAULT_DAY: DEFAULT_DAY, LOANS: LOANS };
})(window.Buget = window.Buget || {});
