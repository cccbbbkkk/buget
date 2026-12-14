// Portofelul de grup (cheltuieli comune cu prietenii, ca in Tricount): participanti, cheltuieli platite de unul si
// impartite intre mai multi, soldul fiecaruia, rambursari propuse si inregistrate, filtrul „doar ale mele”.
// Calculele (fara DOM) sunt in B.grup si se verifica in app/dev/selftest.html; ecranul se construieste cu
// B.grup.screen(ctx), apelat din portofel.js. Toate sumele se calculeaza in bani (numere intregi), ca sa nu apara
// erori de rotunjire; in baza ajung lei cu doua zecimale.
(function (B) {
  'use strict';

  function cents(v) { return Math.round(Number(v) * 100); }

  // Imparte `amount` (bani) intre participantii bifati `ids` (in ordinea listei). `fixed` = {id: bani} pentru partile
  // scrise de mana; restul se imparte egal intre ceilalti, iar banii ramasi din impartire merg la primii din lista.
  // Intoarce { shares: {id: bani}, diff: suma partilor - amount, problem: null | 'none' | 'over' | 'mismatch' }.
  function split(amount, ids, fixed) {
    var shares = {}, fixedSum = 0, free = [];
    fixed = fixed || {};
    ids.forEach(function (id) {
      if (typeof fixed[id] === 'number') { shares[id] = fixed[id]; fixedSum += fixed[id]; } else free.push(id);
    });
    if (!ids.length) return { shares: shares, diff: -amount, problem: 'none' };
    var rest = amount - fixedSum;
    if (rest < 0) {
      free.forEach(function (id) { shares[id] = 0; });
      return { shares: shares, diff: -rest, problem: 'over' };
    }
    if (!free.length) return { shares: shares, diff: fixedSum - amount, problem: rest ? 'mismatch' : null };
    var base = Math.floor(rest / free.length), extra = rest - base * free.length;
    free.forEach(function (id, i) { shares[id] = base + (i < extra ? 1 : 0); });
    return { shares: shares, diff: 0, problem: null };
  }

  // Soldul fiecarui participant: cat a platit (si a dat ca rambursare) minus partea lui (si ce a primit ca rambursare).
  // Pozitiv = trebuie sa primeasca bani, negativ = trebuie sa dea.
  function balances(people, entries) {
    var b = {};
    people.forEach(function (p) { b[p.id] = { paid: 0, share: 0, sent: 0, received: 0, balance: 0 }; });
    entries.forEach(function (e) {
      if (e.deleted_at) return;
      var isExpense = e.kind === 'expense', amount = cents(e.amount), payer = b[e.paid_by];
      if (payer) { if (isExpense) payer.paid += amount; else payer.sent += amount; payer.balance += amount; }
      (e.group_shares || []).forEach(function (s) {
        var x = b[s.person_id], v = cents(s.amount);
        if (!x) return;
        if (isExpense) x.share += v; else x.received += v;
        x.balance -= v;
      });
    });
    return b;
  }

  // Rambursarile propuse: cei care datoreaza dau celor care trebuie sa primeasca, cu cat mai putine plati
  // (cea mai mare datorie se acopera intai din cel mai mare credit). `ids` da ordinea la egalitate.
  function settle(bal, ids) {
    var debt = [], cred = [], out = [];
    ids.forEach(function (id, i) {
      var v = bal[id] ? bal[id].balance : 0;
      if (v < 0) debt.push({ id: id, v: -v, i: i }); else if (v > 0) cred.push({ id: id, v: v, i: i });
    });
    var bySize = function (a, b) { return b.v - a.v || a.i - b.i; };
    debt.sort(bySize); cred.sort(bySize);
    var i = 0, j = 0;
    while (i < debt.length && j < cred.length) {
      var x = Math.min(debt[i].v, cred[j].v);
      out.push({ from: debt[i].id, to: cred[j].id, amount: x });
      debt[i].v -= x; cred[j].v -= x;
      if (!debt[i].v) i++;
      if (!cred[j].v) j++;
    }
    return out;
  }

  function involves(e, personId) {
    return e.paid_by === personId || (e.group_shares || []).some(function (s) { return s.person_id === personId; });
  }
  function shareOf(e, personId) {
    var s = (e.group_shares || []).filter(function (x) { return x.person_id === personId; })[0];
    return s ? cents(s.amount) : 0;
  }
  // partea din cheltuieli (o rambursare primita nu este o parte din cost)
  function costShare(e, personId) { return e.kind === 'expense' ? shareOf(e, personId) : 0; }
  // pentru cautare: fara litere mari si fara diacritice
  function plain(text) { return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  var SORTS = [
    ['date-desc', 'Data (noi intai)'], ['date-asc', 'Data (vechi intai)'], ['amount-desc', 'Suma (mare intai)'],
    ['amount-asc', 'Suma (mica intai)'], ['share-desc', 'Partea (mare intai)'], ['payer', 'Cine a platit'], ['title', 'Ce (alfabetic)']
  ];
  // Sorteaza o copie a listei. `names` = {personId: nume}; `personId` = a cui parte conteaza la „Partea”.
  function sortEntries(list, key, names, personId) {
    var byDate = function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.created_at || '') < String(b.created_at || '') ? -1 : 1; };
    var cmp = {
      'date-desc': function (a, b) { return byDate(b, a); },
      'date-asc': byDate,
      'amount-desc': function (a, b) { return cents(b.amount) - cents(a.amount) || byDate(b, a); },
      'amount-asc': function (a, b) { return cents(a.amount) - cents(b.amount) || byDate(b, a); },
      'share-desc': function (a, b) { return costShare(b, personId) - costShare(a, personId) || byDate(b, a); },
      payer: function (a, b) { return (names[a.paid_by] || '').localeCompare(names[b.paid_by] || '', 'ro') || byDate(b, a); },
      title: function (a, b) { return a.title.localeCompare(b.title, 'ro') || byDate(b, a); }
    }[key] || function (a, b) { return byDate(b, a); };
    return list.slice().sort(cmp);
  }

  // ---------------------------------------------------------------- ecranul
  // ctx: db, state, el, field, add, show, message, explain, today, parseAmount, uuid, nf2, refresh, reload,
  //      walletBar, passwordCard, walletKey
  function screen(ctx) {
    var db = ctx.db, state = ctx.state, el = ctx.el, field = ctx.field, message = ctx.message, explain = ctx.explain;
    var g = {};
    // starea ecranului; se reface la fiecare schimbare de portofel
    function reset() { g = { people: [], entries: [], members: [], invites: [], editing: null, kind: 'expense', filter: 'all', sort: 'date-desc', search: '' }; }
    reset();

    function cur() { return state.wallet.base_currency || 'RON'; }
    function money(c) { return ctx.nf2.format(c / 100); }
    function inputText(c) { return (c / 100).toFixed(2).replace('.', ','); }
    function person(id) { return g.people.filter(function (p) { return p.id === id; })[0] || null; }
    function personName(id) { var p = person(id); return p ? p.name : '?'; }
    function me() { return g.people.filter(function (p) { return p.user_id === state.user.id; })[0] || null; }
    function isAdmin() { return state.member && state.member.role === 'admin'; }
    function userName(userId) {
      if (!userId) return null;
      var p = g.people.filter(function (x) { return x.user_id === userId; })[0];
      if (p) return p.name;
      var m = g.members.filter(function (x) { return x.user_id === userId; })[0];
      return m ? m.display_name : 'un fost membru';
    }
    function dayText(d) {
      return d.slice(8) + '.' + d.slice(5, 7) + (d.slice(0, 4) !== ctx.today().slice(0, 4) ? '.' + d.slice(0, 4) : '');
    }
    function names() { var n = {}; g.people.forEach(function (p) { n[p.id] = p.name; }); return n; }
    function render() { ctx.show(view()); }
    async function rpc(fn, args, done) {
      if (state.busy) return false;
      state.busy = true; message('');
      try {
        var res = await db.rpc(fn, args);
        if (res.error) throw res.error;
        await ctx.refresh(done);
        return true;
      } catch (err) { message(explain(err), true); return false; } finally { state.busy = false; }
    }

    async function load() {
      var w = state.wallet.id;
      var r = await Promise.all([
        db.from('group_people').select('id, name, user_id, created_at').eq('wallet_id', w).order('created_at').order('name'),
        db.from('group_entries').select('id, kind, date, title, amount, paid_by, note, created_by, created_at, updated_by, updated_at, group_shares (person_id, amount, fixed)')
          .eq('wallet_id', w).is('deleted_at', null).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(10000),
        db.from('wallet_members').select('user_id, display_name, role').eq('wallet_id', w),
        // invitatiile in asteptare le vede doar administratorul
        db.from('wallet_invites').select('id, email, person_id').eq('wallet_id', w).is('accepted_at', null)
      ]);
      r.slice(0, 3).forEach(function (x) { if (x.error) throw x.error; });
      g.people = r[0].data; g.entries = r[1].data; g.members = r[2].data; g.invites = r[3].error ? [] : r[3].data;
      if (g.editing && !g.entries.some(function (e) { return e.id === g.editing; })) g.editing = null;
    }

    // ---------------------------------------------------------------- situatia mea
    function summaryCard() {
      var bal = balances(g.people, g.entries), mine = me();
      var total = g.entries.reduce(function (t, e) { return t + (e.kind === 'expense' ? cents(e.amount) : 0); }, 0);
      var tile = function (k, v, s) { return el('div', { class: 'tile' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v), s ? el('div', { class: 's' }, s) : null); };
      var b = mine ? bal[mine.id] : null;
      return el('section', { class: 'card', id: 'situatia' },
        el('h2', null, state.wallet.name),
        el('p', { class: 'muted' }, 'Grup · ' + g.people.length + ' participanti · ' + cur() + (mine ? ' · tu esti ' + mine.name : '')),
        el('div', { class: 'tiles' },
          tile('Cheltuielile grupului', money(total) + ' ' + cur(), g.entries.filter(function (e) { return e.kind === 'expense'; }).length + ' cheltuieli'),
          b ? tile('Ai platit', money(b.paid) + ' ' + cur(), b.sent ? 'si ai dat ' + money(b.sent) + ' ca rambursari' : null) : null,
          b ? tile('Partea ta', money(b.share) + ' ' + cur(), b.received ? 'si ai primit ' + money(b.received) + ' ca rambursari' : null) : null,
          b ? tile('Soldul tau', (b.balance > 0 ? '+' : b.balance < 0 ? '−' : '') + money(Math.abs(b.balance)) + ' ' + cur(),
            b.balance > 0 ? 'de primit' : b.balance < 0 ? 'de dat' : 'esti la zi') : null));
    }

    // ---------------------------------------------------------------- cheltuiala noua / corectura
    function entryCard() {
      var e = g.editing ? g.entries.filter(function (x) { return x.id === g.editing; })[0] : null;
      var kind = e ? e.kind : g.kind, isTransfer = kind === 'transfer', mine = me();
      if (!g.people.length) return null;
      var ids = g.people.map(function (p) { return p.id; });
      var first = (e && e.group_shares[0]) ? e.group_shares[0].person_id : null;

      var title = el('input', { type: 'text', maxlength: 80, required: !isTransfer, placeholder: isTransfer ? 'Rambursare' : 'ex. Cina la cabana', value: e ? e.title : null });
      var amount = el('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '0,00', autocomplete: 'off', value: e ? inputText(cents(e.amount)) : null });
      var date = el('input', { type: 'date', required: true, value: e ? e.date : ctx.today() });
      var payerId = e ? e.paid_by : (mine ? mine.id : ids[0]);
      var paidBy = el('select', { required: true }, g.people.map(function (p) { return el('option', { value: p.id, selected: p.id === payerId }, p.name); }));
      var toId = first || ids.filter(function (id) { return id !== payerId; })[0];
      var toPerson = el('select', { required: true }, g.people.map(function (p) { return el('option', { value: p.id, selected: p.id === toId }, p.name); }));
      var note = el('input', { type: 'text', maxlength: 200, placeholder: 'nota (optional)', value: e ? e.note : null });
      var save = el('button', { type: 'submit', class: 'primary' }, e ? 'Salveaza corectura' : 'Salveaza');

      // Partile: bifat = participa; o suma scrisa de mana ramane fixa, restul se imparte egal.
      var included = {}, fixed = {}, inputs = {}, boxes = {};
      if (e && !isTransfer) e.group_shares.forEach(function (s) { included[s.person_id] = true; if (s.fixed) fixed[s.person_id] = cents(s.amount); });
      else ids.forEach(function (id) { included[id] = true; });
      var status = el('p', { class: 'muted', role: 'status' });
      var last = null;
      function chosen() { return ids.filter(function (id) { return included[id]; }); }
      function recompute() {
        if (isTransfer) return;
        var total = ctx.parseAmount(amount.value), n = chosen().length;
        var t = total === null ? null : cents(total);
        last = t === null || t <= 0 ? null : split(t, chosen(), fixed);
        ids.forEach(function (id) {
          var inp = inputs[id];
          inp.disabled = !included[id];
          inp.classList.toggle('auto', included[id] && typeof fixed[id] !== 'number');
          if (document.activeElement === inp) return; // nu se rescrie ce scrie utilizatorul acum
          inp.value = !included[id] || !last ? '' : typeof fixed[id] === 'number' ? inputText(fixed[id]) : inputText(last.shares[id] || 0);
        });
        var nFixed = chosen().filter(function (id) { return typeof fixed[id] === 'number'; }).length;
        status.className = last && last.problem ? 'error' : 'muted';
        status.textContent = !n ? 'Bifeaza cel putin un participant.'
          : !last ? 'Scrie suma; se imparte egal intre cei ' + n + ' bifati.'
          : last.problem === 'over' ? 'Partile scrise de mana depasesc suma cu ' + money(last.diff) + ' ' + cur() + '.'
          : last.problem === 'mismatch' ? 'Toate partile sunt scrise de mana, dar suma lor ' + (last.diff > 0 ? 'depaseste' : 'este sub') + ' total cu ' + money(Math.abs(last.diff)) + ' ' + cur() + '.'
          : nFixed ? nFixed + (nFixed === 1 ? ' parte scrisa' : ' parti scrise') + ' de mana; restul se imparte egal intre ceilalti ' + (n - nFixed) + '.'
          : 'Impartit egal intre ' + n + (n === 1 ? ' participant.' : ' participanti.');
      }
      var shareRows = isTransfer ? null : el('div', { class: 'shares' }, g.people.map(function (p) {
        var box = el('input', { type: 'checkbox', checked: !!included[p.id], 'aria-label': p.name + ' participa' });
        var inp = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Partea lui ' + p.name, placeholder: '0,00' });
        boxes[p.id] = box; inputs[p.id] = inp;
        box.addEventListener('change', function () {
          included[p.id] = box.checked;
          if (!box.checked) delete fixed[p.id];
          recompute();
        });
        inp.addEventListener('input', function () {
          var v = inp.value.trim() ? ctx.parseAmount(inp.value) : null;
          if (v === null || v < 0) delete fixed[p.id]; else fixed[p.id] = cents(v);
          recompute();
        });
        inp.addEventListener('blur', recompute);
        return el('label', { class: 'share-row' }, box, el('span', { class: 'name' }, p.name), inp);
      }));
      amount.addEventListener('input', recompute);
      var equal = isTransfer ? null : el('button', { type: 'button', onclick: function () { fixed = {}; recompute(); } }, 'Imparte egal');
      var all = isTransfer ? null : el('button', { type: 'button', onclick: function () {
        var every = ids.every(function (id) { return included[id]; });
        ids.forEach(function (id) { included[id] = !every; boxes[id].checked = !every; if (every) delete fixed[id]; });
        recompute();
      } }, 'Toti / niciunul');

      var form = el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        if (state.busy) return;
        message('');
        var total = ctx.parseAmount(amount.value);
        if (total === null || total <= 0) return message('Suma nu este valida. Exemplu: 245,50', true);
        var t = cents(total), shares;
        if (isTransfer) {
          if (paidBy.value === toPerson.value) return message('Alege doi participanti diferiti: cine da si cine primeste.', true);
          shares = [{ person_id: toPerson.value, amount: t / 100, fixed: false }];
        } else {
          if (!title.value.trim()) return message('Scrie ce s-a platit.', true);
          var res = split(t, chosen(), fixed);
          if (res.problem) { recompute(); return message(status.textContent, true); }
          shares = chosen().filter(function (id) { return res.shares[id] > 0; })
            .map(function (id) { return { person_id: id, amount: res.shares[id] / 100, fixed: typeof fixed[id] === 'number' }; });
          if (!shares.length) return message('Cel putin un participant trebuie sa aiba o parte mai mare decat 0.', true);
        }
        state.busy = true; save.disabled = true;
        try {
          var r = await db.rpc('save_group_entry', {
            p_wallet: state.wallet.id, p_id: e ? e.id : ctx.uuid(), p_kind: kind, p_date: date.value,
            p_title: title.value.trim() || (isTransfer ? 'Rambursare' : ''), p_amount: t / 100, p_paid_by: paidBy.value,
            p_note: note.value.trim() || null, p_shares: shares
          });
          if (r.error) throw r.error;
          g.editing = null;
          await ctx.refresh((e ? 'Corectat: ' : 'Salvat: ') + (title.value.trim() || 'Rambursare') + ', ' + money(t) + ' ' + cur() + '.');
        } catch (err) {
          message(explain(err), true);
        } finally { state.busy = false; save.disabled = false; }
      } },
        field(isTransfer ? 'Ce (optional)' : 'Ce s-a platit', title), field('Suma (' + cur() + ')', amount), field('Data', date),
        field(isTransfer ? 'Cine da banii' : 'A platit', paidBy),
        isTransfer ? field('Cine ii primeste', toPerson) : null,
        isTransfer ? null : el('div', { class: 'field wide' },
          el('span', null, 'Intre cine se imparte (bifeaza; scrie o suma ca sa o fixezi, restul se imparte egal)'),
          shareRows, el('div', { class: 'row' }, equal, all), status),
        el('label', { class: 'field wide' }, el('span', null, 'Nota'), note),
        save, e ? el('button', { type: 'button', onclick: function () { g.editing = null; message(''); render(); } }, 'Renunta') : null);

      var switcher = e ? null : el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Felul inregistrarii' },
        [['expense', 'Cheltuiala'], ['transfer', 'Rambursare']].map(function (k) {
          return el('button', { type: 'button', role: 'tab', 'aria-selected': k[0] === kind ? 'true' : 'false', onclick: function () { g.kind = k[0]; render(); } }, k[1]);
        }));
      var card = el('section', { class: 'card', id: 'cheltuiala' },
        el('h2', null, e ? 'Corecteaza: ' + e.title : isTransfer ? 'Rambursare noua' : 'Cheltuiala noua'),
        e && e.updated_by ? el('p', { class: 'muted' }, 'Adaugata de ' + (userName(e.created_by) || '?') + ', modificata ultima data de ' + userName(e.updated_by) + '.') : null,
        switcher,
        isTransfer && g.people.length < 2 ? el('p', { class: 'note' }, 'Pentru o rambursare e nevoie de cel putin doi participanti.') : form);
      recompute();
      return card;
    }

    // ---------------------------------------------------------------- lista, cu filtrul „doar ale mele” si sortare
    function listCard() {
      var mine = me(), n = names();
      if (g.filter !== 'all' && !person(g.filter.slice(2))) g.filter = 'all'; // participant sters intre timp
      var filter = el('select', { 'aria-label': 'Ce cheltuieli arat' },
        el('option', { value: 'all', selected: g.filter === 'all' }, 'Toate'),
        mine ? el('option', { value: 'p:' + mine.id, selected: g.filter === 'p:' + mine.id }, 'Doar ale mele') : null,
        g.people.filter(function (p) { return !mine || p.id !== mine.id; }).map(function (p) {
          return el('option', { value: 'p:' + p.id, selected: g.filter === 'p:' + p.id }, 'Unde apare ' + p.name);
        }));
      var sort = el('select', { 'aria-label': 'Ordinea' }, SORTS.map(function (s) { return el('option', { value: s[0], selected: s[0] === g.sort }, s[1]); }));
      var search = el('input', { type: 'search', placeholder: 'cauta (ce, nota)', value: g.search, 'aria-label': 'Cauta in cheltuieli' });
      var box = el('div');
      function focusPerson() { return g.filter.indexOf('p:') === 0 ? g.filter.slice(2) : mine ? mine.id : null; }
      function draw() {
        var who = focusPerson(), q = plain(g.search).trim();
        var list = g.entries.filter(function (e) {
          if (g.filter !== 'all' && !involves(e, g.filter.slice(2))) return false;
          return !q || plain(e.title + ' ' + (e.note || '')).indexOf(q) >= 0;
        });
        list = sortEntries(list, g.sort, n, who);
        var sumAll = 0, sumShare = 0;
        var rows = list.map(function (e) {
          var isTransfer = e.kind === 'transfer', share = who ? shareOf(e, who) : 0;
          if (!isTransfer) { sumAll += cents(e.amount); sumShare += share; }
          var label = e.title + ', ' + money(cents(e.amount)) + ' ' + cur();
          return el('tr', null,
            el('td', null, dayText(e.date)),
            el('td', null, e.title,
              isTransfer ? el('div', { class: 'muted' }, 'rambursare: ' + n[e.paid_by] + ' → ' + (e.group_shares[0] ? n[e.group_shares[0].person_id] : '?')) : null,
              e.note ? el('div', { class: 'muted' }, e.note) : null,
              !isTransfer ? el('div', { class: 'muted' }, 'intre ' + e.group_shares.length + (e.group_shares.length === g.people.length ? ' (toti)' : '')) : null),
            el('td', null, n[e.paid_by] || '?'),
            el('td', { class: 'n' }, money(cents(e.amount))),
            who ? el('td', { class: 'n' }, isTransfer ? el('span', { class: 'muted' }, '-') : share ? money(share) : el('span', { class: 'muted' }, '0')) : null,
            el('td', { class: 'actions' },
              el('button', { type: 'button', 'aria-label': 'Corecteaza: ' + label, onclick: function () {
                g.editing = e.id; message(''); render();
                var c = document.getElementById('cheltuiala'); if (c) c.scrollIntoView({ block: 'start' });
              } }, 'Modifica'),
              el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge: ' + label, onclick: function () {
                if (!window.confirm('Stergi „' + label + '”? Ramane in jurnal, dar nu mai intra in solduri.')) return;
                if (g.editing === e.id) g.editing = null;
                rpc('delete_group_entry', { p_id: e.id }, 'Sters: ' + label + '.');
              } }, 'Sterge')));
        });
        box.textContent = '';
        var meFilter = mine && g.filter === 'p:' + mine.id;
        if (g.filter !== 'all') ctx.add(box, el('p', { class: 'muted' }, 'Apar doar cheltuielile platite de ' + (meFilter ? 'tine' : n[g.filter.slice(2)]) +
          ' sau la care ' + (meFilter ? 'ai' : 'a') + ' participat, plus rambursarile ' + (meFilter ? 'tale' : 'lui') + '.'));
        ctx.add(box, rows.length
          ? el('div', { class: 'scroll' }, el('table', null,
            el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col' }, 'Ce'), el('th', { scope: 'col' }, 'A platit'),
              el('th', { scope: 'col', class: 'n' }, 'Suma'), who ? el('th', { scope: 'col', class: 'n' }, mine && who === mine.id ? 'Partea mea' : 'Partea: ' + n[who]) : null,
              el('th', { scope: 'col' }, ''))),
            el('tbody', null, rows),
            el('tfoot', null, el('tr', null, el('td', null, ''), el('td', null, rows.length + (rows.length === 1 ? ' rand' : ' randuri')), el('td', null, ''),
              el('td', { class: 'n' }, money(sumAll)), who ? el('td', { class: 'n' }, money(sumShare)) : null, el('td', null, '')))))
          : el('p', { class: 'muted' }, g.entries.length ? 'Nicio cheltuiala nu se potriveste cu filtrul.' : 'Nicio cheltuiala inca. Adaug-o pe prima mai sus.'),
          rows.length ? el('p', { class: 'muted' }, 'Totalurile de jos aduna doar cheltuielile, fara rambursari.') : null);
      }
      filter.addEventListener('change', function () { g.filter = filter.value; draw(); });
      sort.addEventListener('change', function () { g.sort = sort.value; draw(); });
      search.addEventListener('input', function () { g.search = search.value; draw(); });
      draw();
      return el('section', { class: 'card', id: 'lista' },
        el('h2', null, 'Cheltuieli'),
        el('div', { class: 'filters' }, filter, sort, search),
        box);
    }

    // ---------------------------------------------------------------- solduri si rambursari
    function balanceCard() {
      var bal = balances(g.people, g.entries), ids = g.people.map(function (p) { return p.id; }), mine = me();
      var plan = settle(bal, ids);
      var signed = function (c) { return (c > 0 ? '+' : c < 0 ? '−' : '') + money(Math.abs(c)); };
      return el('section', { class: 'card', id: 'solduri' },
        el('h2', null, 'Cine cui datoreaza'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Participant'), el('th', { scope: 'col', class: 'n' }, 'A platit'),
            el('th', { scope: 'col', class: 'n' }, 'Partea'), el('th', { scope: 'col', class: 'n' }, 'Rambursari (dat − primit)'), el('th', { scope: 'col', class: 'n' }, 'Sold'))),
          el('tbody', null, g.people.map(function (p) {
            var b = bal[p.id];
            return el('tr', null, el('td', null, p.name + (mine && p.id === mine.id ? ' (tu)' : '')),
              el('td', { class: 'n' }, money(b.paid)), el('td', { class: 'n' }, money(b.share)),
              el('td', { class: 'n' }, b.sent || b.received ? signed(b.sent - b.received) : el('span', { class: 'muted' }, '-')),
              el('td', { class: 'n' + (b.balance < 0 ? ' neg' : '') }, signed(b.balance)));
          })))),
        el('p', { class: 'muted' }, 'Sold pozitiv = are de primit; negativ = are de dat. Suma soldurilor este mereu 0.'),
        el('h3', null, 'Rambursari propuse'),
        plan.length ? el('ul', { class: 'settle' }, plan.map(function (t) {
          var text = personName(t.from) + ' da ' + money(t.amount) + ' ' + cur() + ' lui ' + personName(t.to);
          return el('li', null, el('span', null, text), ' ',
            el('button', { type: 'button', onclick: function () {
              if (!window.confirm('Inregistrezi rambursarea: ' + text + '?')) return;
              rpc('save_group_entry', { p_wallet: state.wallet.id, p_id: ctx.uuid(), p_kind: 'transfer', p_date: ctx.today(), p_title: 'Rambursare',
                p_amount: t.amount / 100, p_paid_by: t.from, p_note: null, p_shares: [{ person_id: t.to, amount: t.amount / 100, fixed: false }] },
              'Inregistrat: ' + text + '.');
            } }, 'Marcheaza ca platit'));
        })) : el('p', { class: 'muted' }, 'Toata lumea este la zi.'),
        plan.length ? el('p', { class: 'muted' }, 'Cu cat mai putine plati. „Marcheaza ca platit” adauga rambursarea in lista, cu data de azi.') : null);
    }

    // ---------------------------------------------------------------- participanti
    function peopleCard() {
      var admin = isAdmin(), mine = me();
      var invites = {};
      g.invites.forEach(function (i) { if (i.person_id) invites[i.person_id] = i.email; });
      var name = el('input', { type: 'text', required: true, maxlength: 40, placeholder: 'cum apare in grup' });
      var email = el('input', { type: 'email', autocomplete: 'off', placeholder: 'optional: adresa contului lui' });
      return el('section', { class: 'card', id: 'participanti' }, el('details', { open: g.openPeople || null, ontoggle: function (ev) { g.openPeople = ev.target.open; } },
        el('summary', null, el('strong', null, 'Participanti'), ' (' + g.people.length + ')'),
        el('ul', { class: 'people' }, g.people.map(function (p) {
          var isMe = mine && p.id === mine.id;
          var st = isMe ? 'tu' : p.user_id ? 'are cont in grup' : invites[p.id] ? 'invitat: ' + invites[p.id] : 'fara cont (doar nume)';
          return el('li', null, el('span', null, p.name), ' ', el('span', { class: 'muted' }, '· ' + st),
            admin ? el('span', { class: 'actions' },
              el('button', { type: 'button', onclick: function () {
                var v = window.prompt('Numele nou pentru ' + p.name + ':', p.name);
                if (v && v.trim() && v.trim() !== p.name) rpc('save_group_person', { p_wallet: state.wallet.id, p_person: p.id, p_name: v.trim(), p_email: null }, 'Redenumit: ' + v.trim() + '.');
              } }, 'Redenumeste'),
              !p.user_id ? el('button', { type: 'button', onclick: function () {
                var v = window.prompt('Adresa de e-mail a contului lui ' + p.name + ' in aplicatie:', invites[p.id] || '');
                if (v && v.trim()) rpc('save_group_person', { p_wallet: state.wallet.id, p_person: p.id, p_name: p.name, p_email: v.trim() },
                  'Invitatie salvata pentru ' + p.name + '. Intra in grup la prima intrare in aplicatie cu adresa ' + v.trim().toLowerCase() + '.');
              } }, invites[p.id] ? 'Schimba adresa' : 'Invita') : null,
              p.user_id && !isMe ? el('button', { type: 'button', class: 'danger', onclick: function () {
                if (window.confirm('Il scoti pe ' + p.name + ' din grup? Cheltuielile lui raman; doar nu mai vede grupul.')) {
                  rpc('remove_member', { p_wallet: state.wallet.id, p_user: p.user_id }, p.name + ' nu mai are acces la grup.');
                }
              } }, 'Scoate din grup') : null,
              !p.user_id ? el('button', { type: 'button', class: 'danger', onclick: function () {
                if (window.confirm('Stergi participantul ' + p.name + '? Merge doar daca nu apare in nicio cheltuiala.')) {
                  rpc('remove_group_person', { p_person: p.id }, 'Sters: ' + p.name + '.');
                }
              } }, 'Sterge') : null) : null);
        })),
        admin ? [
          el('h3', null, 'Adauga un participant'),
          el('form', { class: 'form', onsubmit: function (ev) {
            ev.preventDefault();
            rpc('save_group_person', { p_wallet: state.wallet.id, p_person: null, p_name: name.value, p_email: email.value.trim() || null },
              'Adaugat: ' + name.value.trim() + (email.value.trim() ? '; intra in grup la prima intrare in aplicatie cu adresa ' + email.value.trim().toLowerCase() + '.' : '.'));
          } }, ctx.field('Nume', name), ctx.field('E-mail (optional)', email), el('button', { type: 'submit', class: 'primary' }, 'Adauga')),
          el('p', { class: 'muted' }, 'Cu adresa de e-mail, persoana vede grupul si poate adauga, corecta si sterge cheltuieli (totul ramane in jurnal). ',
            'Aplicatia nu trimite e-mailuri: contul il creezi tu in Supabase (Authentication → Users → Add user, cu „Auto Confirm User”), ',
            'iar la prima intrare persoana vede direct grupul. Fara adresa, participantul este doar un nume pe care il folosesc ceilalti.')
        ] : el('p', { class: 'muted' }, 'Doar administratorul grupului adauga si invita participanti.')));
    }

    // ---------------------------------------------------------------- stergerea grupului
    function dangerCard() {
      if (!isAdmin()) return null;
      return el('section', { class: 'card', id: 'sterge-grup' }, el('details', null,
        el('summary', null, el('strong', null, 'Sterge grupul')),
        el('p', { class: 'muted' }, 'Sterge definitiv grupul, cu toate cheltuielile si participantii lui, pentru toti membrii. Jurnalul ramane.'),
        el('button', { type: 'button', class: 'danger', onclick: async function () {
          var typed = window.prompt('Scrie numele grupului („' + state.wallet.name + '”) ca sa confirmi stergerea:');
          if (typed === null) return;
          if (typed.trim() !== state.wallet.name) return message('Numele nu se potriveste; grupul nu a fost sters.', true);
          if (state.busy) return;
          state.busy = true; message('');
          try {
            var res = await db.rpc('delete_group', { p_wallet: state.wallet.id });
            if (res.error) throw res.error;
            try { window.localStorage.removeItem(ctx.walletKey); } catch (e) { /* fara stocare locala */ }
            var gone = state.wallet.name;
            reset();
            await ctx.reload();
            message('Grupul „' + gone + '” a fost sters.');
          } catch (err) { message(explain(err), true); } finally { state.busy = false; }
        } }, 'Sterge grupul definitiv')));
    }

    function view() {
      return [ctx.walletBar(), state.showPassword ? ctx.passwordCard() : null, summaryCard(), entryCard(), listCard(), balanceCard(), peopleCard(), dangerCard()];
    }

    return { load: load, view: view, reset: reset };
  }

  B.grup = { split: split, balances: balances, settle: settle, involves: involves, shareOf: shareOf, sortEntries: sortEntries, plain: plain, cents: cents, screen: screen };
})(window.Buget = window.Buget || {});
