// Jurnalul unui portofel, pentru oameni: randurile din audit_log (scrise de baza la fiecare operatie) se strang in
// operatii ("Dan a corectat cheltuiala „Cina”: suma 80,00 → 100,00; parti: ...") si se arata cate 15, cele mai noi sus.
// Acelasi card in orice fel de portofel (personal, grup si cele care vor veni); „Istoric” arata doar o miscare.
(function (B) {
  'use strict';

  var STEP = 15;      // operatii aratate la deschidere si la fiecare „Mai multe”
  var CHUNK = 100;    // randuri de jurnal citite pe cerere
  var NEAR = 10000;   // ms: randurile aceluiasi om despre acelasi lucru, atat de apropiate, sunt o singura operatie

  // ordinea in care se alege randul care da titlul operatiei
  var PRIORITY = { wallets: 0, transactions: 1, group_entries: 1, time_days: 1, wallet_members: 2, group_people: 3, wallet_invites: 4,
    accounts: 5, categories: 5, tags: 5, balance_snapshots: 5, time_settings: 5, transaction_tags: 8, group_shares: 8, group_photos: 8,
    bank_statements: 1, bank_lines: 1, bank_parties: 5 };
  // randurile „copil”: despre ce miscare sunt
  var PARENT = { transaction_tags: 'transaction_id', group_shares: 'entry_id', group_photos: 'entry_id' };

  var nf = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function pad(n) { return ('0' + n).slice(-2); }
  function money(v) { return v === null || v === undefined || v === '' ? '-' : nf.format(Number(v)); }
  function day(d) { return d ? String(d).slice(8, 10) + '.' + String(d).slice(5, 7) + '.' + String(d).slice(0, 4) : '-'; }
  function month(d) { return d ? String(d).slice(5, 7) + '.' + String(d).slice(0, 4) : '-'; }
  function when(at) { var d = new Date(at); return pad(d.getDate()) + '.' + pad(d.getMonth() + 1) + '.' + d.getFullYear() + ', ' + pad(d.getHours()) + ':' + pad(d.getMinutes()); }
  function q(s) { return '„' + s + '”'; }
  function data(r) { return r.new_row || r.old_row || {}; }
  function subject(r) { var k = PARENT[r.table_name]; return k ? data(r)[k] : r.row_id; }
  function empty(v) { return v === null || v === undefined || v === ''; }
  function same(a, b) {
    if (empty(a) && empty(b)) return true;
    if (empty(a) || empty(b)) return false;
    if (typeof a === 'boolean' || typeof b === 'boolean') return a === b;
    if (isFinite(Number(a)) && isFinite(Number(b)) && String(a).trim() !== '' && String(b).trim() !== '') return Number(a) === Number(b);
    return String(a) === String(b);
  }

  // ---------------------------------------------------------------- operatii
  // rows: cele mai noi intai (dupa id). Randurile aceluiasi om din aceeasi tranzactie a bazei (acelasi `at`), sau despre
  // aceeasi miscare la cateva secunde distanta (miscarea, apoi etichetele ei), devin o operatie.
  // Intoarce operatiile, cele mai noi intai; in fiecare, randurile in ordinea in care s-au scris.
  // La momente diferite se lipesc doar copiii (etichete, parti, poze) puse dupa miscarea lor: doua salvari ale aceleiasi
  // miscari raman doua operatii, oricat de apropiate.
  function group(rows) {
    var ops = [];
    rows.forEach(function (r) {
      var last = ops[ops.length - 1], t = Date.parse(r.at), s = subject(r);
      if (last && last.user_id === r.user_id &&
        (last.ats[r.at] || (s && last.subjects[s] && !last.main && Math.abs(last.t - t) <= NEAR))) {
        last.rows.unshift(r); last.ats[r.at] = true; if (s) last.subjects[s] = true; last.t = t;
        if (!PARENT[r.table_name]) last.main = true;
        return;
      }
      var op = { at: r.at, t: t, user_id: r.user_id, rows: [r], ats: {}, subjects: {}, main: !PARENT[r.table_name] };
      op.ats[r.at] = true; if (s) op.subjects[s] = true;
      ops.push(op);
    });
    return ops;
  }

  // ---------------------------------------------------------------- nume
  // base: { users: {id: nume}, accounts: {id: {name, currency}}, categories: {id: nume}, tags: {id: nume},
  //         people: {id: nume}, entries: {id: {title, date, kind}}, transactions: {id: rand}, currency, place: 'portofel'|'grup' }
  function names(base) {
    base = base || {};
    var N = { place: base.place || 'portofel', currency: base.currency || '' };
    ['users', 'accounts', 'categories', 'tags', 'people', 'entries', 'transactions', 'to'].forEach(function (k) {
      N[k] = {}; Object.keys(base[k] || {}).forEach(function (id) { N[k][id] = base[k][id]; });
    });
    return N;
  }
  // Completeaza numele din randurile jurnalului (conturi sterse, fosti membri...): ce stie deja pagina are prioritate,
  // apoi cel mai nou rand.
  function learn(N, rows) {
    rows.forEach(function (r) {
      var d = data(r), id = d.id;
      var put = function (map, key, v) { if (key && !(key in N[map])) N[map][key] = v; };
      if (r.table_name === 'accounts') put('accounts', id, { name: d.name, currency: d.currency });
      else if (r.table_name === 'categories') put('categories', id, d.name);
      else if (r.table_name === 'tags') put('tags', id, d.name);
      else if (r.table_name === 'group_people') put('people', id, d.name);
      else if (r.table_name === 'group_entries') put('entries', id, { id: id, title: d.title, date: d.date, kind: d.kind, paid_by: d.paid_by });
      else if (r.table_name === 'transactions' && id) put('transactions', id, d);
      else if (r.table_name === 'wallet_members') put('users', d.user_id, d.display_name);
      else if (r.table_name === 'group_shares') put('to', d.entry_id, d.person_id); // la o rambursare: cine primeste
    });
  }
  function who(N, userId) { return userId ? N.users[userId] || 'Un fost membru' : 'Sistemul'; }
  function acc(N, id) { return id ? (N.accounts[id] ? N.accounts[id].name : 'un cont sters') : '-'; }
  function cat(N, id) { return id ? N.categories[id] || 'o categorie stearsa' : '-'; }
  function person(N, id) { return id ? N.people[id] || 'un participant sters' : '-'; }
  function yesNo(v) { return v ? 'da' : 'nu'; }

  var KIND_TX = { expense: 'cheltuiala', income: 'venitul', transfer: 'transferul' };
  var KIND_CAT = { expense: 'cheltuieli', income: 'venituri' };
  var ROLE = { admin: 'administrator', member: 'membru' };
  // extrase bancare: ce inseamna o contrapartida; ce s-a facut cu o linie
  var PARTY_ACTION = { expense: 'cheltuiala', income: 'venit', transfer: 'transfer', ignore: 'de ignorat' };
  var LINE_KIND = { expense: 'cheltuiala noua', income: 'venit nou', transfer: 'transfer nou' };
  var LINE_ACTION = { link: 'legata de o miscare existenta', ignore: 'ignorata', reset: 'readusa la „de rezolvat”' };
  function lines(k) { return k === 1 ? '1 linie' : k + ' linii'; }
  function accountType(v) { var m = B.exporter && B.exporter.ACCOUNT_TYPE; return m && m[v] ? m[v] : v; }
  function snapshotKind(v) { var m = B.exporter && B.exporter.SNAPSHOT; return m && m[v] ? m[v] : v; }

  function txLabel(N, t) {
    if (!t || !t.kind) return 'o miscare';
    var what = t.kind === 'transfer' ? 'transferul ' + q(acc(N, t.account_id) + ' → ' + acc(N, t.to_account_id))
      : KIND_TX[t.kind] + ' ' + q(cat(N, t.category_id) + (t.merchant ? ', ' + t.merchant : ''));
    return what + ' din ' + day(t.date);
  }
  function entryLabel(N, e) {
    if (!e || !e.kind) return 'o cheltuiala';
    if (e.kind === 'transfer') return 'rambursarea ' + q(person(N, e.paid_by) + (N.to[e.id] ? ' → ' + person(N, N.to[e.id]) : '')) + ' din ' + day(e.date);
    return 'cheltuiala ' + q(e.title || '-') + ' din ' + day(e.date);
  }
  function txCurrency(N, t) { return t && N.accounts[t.account_id] ? N.accounts[t.account_id].currency : ''; }
  // pontaj: durate in minute („3:20”), ore („10:00”), felul zilei
  function dur(v) { if (empty(v)) return '-'; var m = Math.abs(Number(v)); return (Number(v) < 0 ? '−' : '') + Math.floor(m / 60) + ':' + pad(m % 60); }
  function hour(v) { return empty(v) ? '-' : String(v).slice(0, 5); }
  var DAY_KIND = { work: 'zi lucrata', off: 'zi libera', plan: 'programat' };
  var OFF_REASON = { leave: 'concediu', sick: 'medical', other: 'alt motiv' };
  function percent(v) { return empty(v) ? '-' : String(Number(v)).replace('.', ',') + '%'; }
  function settingText(N, s) {
    return 'norma ' + dur(s.day_minutes) + ' pe zi' + (empty(s.hourly_rate) ? '' : ', tarif ' + money(s.hourly_rate) + (N.currency ? ' ' + N.currency : '') + ' pe ora') +
      (Number(s.overtime_percent || 100) !== 100 ? ', spor ' + percent(s.overtime_percent) : '') + (empty(s.start_time) ? '' : ', interval de la ' + hour(s.start_time));
  }

  // campurile urmarite la corectura: [cheie, nume, cum se scrie valoarea]
  var FIELDS = {
    transactions: [['kind', 'felul', function (N, v) { return KIND_TX[v] || v; }], ['date', 'data', function (N, v) { return day(v); }],
      ['amount', 'suma', function (N, v) { return money(v); }], ['tip', 'bacsisul', function (N, v) { return money(v); }],
      ['account_id', 'contul', acc], ['to_account_id', 'contul destinatie', acc], ['to_amount', 'suma primita', function (N, v) { return money(v); }],
      ['category_id', 'categoria', cat], ['merchant', 'comerciantul', text], ['note', 'nota', text]],
    group_entries: [['date', 'data', function (N, v) { return day(v); }], ['title', 'titlul', text], ['amount', 'suma', function (N, v) { return money(v); }],
      ['paid_by', 'a platit', person], ['note', 'nota', text]],
    accounts: [['name', 'numele', text], ['type', 'felul', function (N, v) { return accountType(v); }], ['currency', 'moneda', text],
      ['owner_user_id', 'al cui', function (N, v) { return v ? who(N, v) : 'comun'; }], ['initial_balance', 'soldul de pornire', function (N, v) { return money(v); }],
      ['initial_balance_date', 'data soldului de pornire', function (N, v) { return day(v); }], ['active', 'activ', function (N, v) { return yesNo(v); }],
      ['iban', 'IBAN', text]],
    bank_parties: [['name', 'numele', text], ['account_id', 'contul nostru', acc], ['action', 'ce inseamna', function (N, v) { return PARTY_ACTION[v] || v || 'de lamurit'; }],
      ['category_id', 'categoria', cat], ['merchant', 'numele pe miscari', text], ['note', 'nota', text]],
    categories: [['name', 'numele', text], ['kind', 'pentru', function (N, v) { return KIND_CAT[v] || v; }], ['active', 'activa', function (N, v) { return yesNo(v); }]],
    tags: [['name', 'numele', text], ['active', 'activa', function (N, v) { return yesNo(v); }]],
    balance_snapshots: [['label', 'randul', text], ['amount', 'suma', function (N, v) { return money(v); }], ['expected', 'asteptat', function (N, v) { return money(v); }]],
    time_days: [['date', 'ziua', function (N, v) { return day(v); }], ['kind', 'felul', function (N, v) { return DAY_KIND[v] || v; }],
      ['minutes', 'timpul', function (N, v) { return dur(v); }], ['start_time', 'de la', function (N, v) { return hour(v); }],
      ['end_time', 'pana la', function (N, v) { return hour(v); }], ['off_reason', 'motivul', function (N, v) { return empty(v) ? '-' : OFF_REASON[v] || v; }],
      ['note', 'nota', text]],
    time_settings: [['valid_from', 'valabila de la', function (N, v) { return day(v); }], ['day_minutes', 'norma pe zi', function (N, v) { return dur(v); }],
      ['hourly_rate', 'tariful pe ora', function (N, v) { return money(v); }], ['overtime_percent', 'sporul', function (N, v) { return percent(v); }],
      ['start_time', 'inceputul intervalului', function (N, v) { return hour(v); }]],
    wallets: [['name', 'numele', text]],
    wallet_members: [['display_name', 'numele', text], ['role', 'rolul', function (N, v) { return ROLE[v] || v; }]]
  };
  function text(N, v) { return empty(v) ? '-' : String(v); }
  function changes(N, table, o, n) {
    return (FIELDS[table] || []).filter(function (f) { return !same(o[f[0]], n[f[0]]); })
      .map(function (f) { return f[1] + ': ' + f[2](N, o[f[0]]) + ' → ' + f[2](N, n[f[0]]); });
  }
  // stergere logica (deleted_at pus / scos), altfel corectura
  function softState(o, n) { return !o.deleted_at && n.deleted_at ? 'deleted' : o.deleted_at && !n.deleted_at ? 'restored' : null; }

  // Un rand -> { head: 'a corectat ...', details: [...] } (fara subiect: in fata se pune cine a facut-o).
  function phrase(N, r, op) {
    var o = r.old_row || {}, n = r.new_row || {}, d = data(r), a = r.action, t = r.table_name;
    var soft = a === 'update' ? softState(o, n) : null;
    var place = N.place === 'grup' ? 'grup' : 'portofel';
    var thing = function (word, name) { return word + ' ' + q(name || '-'); };
    var generic = function (word, label, ins) {
      if (a === 'insert') return { head: 'a adaugat ' + thing(word, label(n)), details: ins ? ins() : [] };
      if (a === 'delete') return { head: 'a sters definitiv ' + thing(word, label(o)), details: [] };
      if (soft === 'deleted') return { head: 'a sters ' + thing(word, label(n)), details: [] };
      if (soft === 'restored') return { head: 'a readus ' + thing(word, label(n)), details: [] };
      return { head: 'a modificat ' + thing(word, label(o)), details: changes(N, t, o, n) };
    };
    switch (t) {
      case 'transactions': {
        if (a === 'import') return { head: 'a importat ' + (n.count || 0) + ' miscari' + (n.snapshots ? ' si ' + n.snapshots + ' constatari lunare' : ''),
          details: n.months ? [n.months + ' luni'] : [] };
        if (a === 'import_delete') return { head: 'a sters importul: ' + (o.count || 0) + ' miscari' + (o.snapshots ? ' si ' + o.snapshots + ' constatari lunare' : ''), details: [] };
        if (a === 'insert') {
          var cur = txCurrency(N, n);
          var det = ['suma: ' + money(n.amount) + (cur ? ' ' + cur : '') + (Number(n.tip) ? ' + bacsis ' + money(n.tip) : '') +
            (n.kind === 'transfer' ? '' : ', contul ' + q(acc(N, n.account_id)))];
          if (n.note) det.push('nota: ' + n.note);
          return { head: 'a adaugat ' + txLabel(N, n), details: det };
        }
        if (a === 'delete') return { head: 'a sters definitiv ' + txLabel(N, o), details: [] };
        if (soft === 'deleted') return { head: 'a sters ' + txLabel(N, n), details: [] };
        if (soft === 'restored') return { head: 'a readus ' + txLabel(N, n), details: [] };
        return { head: 'a corectat ' + txLabel(N, o), details: changes(N, t, o, n) };
      }
      case 'group_entries': {
        if (a === 'insert') {
          var payer = person(N, n.paid_by);
          return { head: 'a adaugat ' + entryLabel(N, n), details: [(n.kind === 'transfer' ? '' : 'a platit ' + payer + ', ') +
            money(n.amount) + (N.currency ? ' ' + N.currency : '')].concat(n.note ? ['nota: ' + n.note] : []) };
        }
        if (a === 'delete') return { head: 'a sters definitiv ' + entryLabel(N, o), details: [] };
        if (soft === 'deleted') return { head: 'a sters ' + entryLabel(N, n), details: [] };
        if (soft === 'restored') return { head: 'a readus ' + entryLabel(N, n), details: [] };
        return { head: 'a corectat ' + entryLabel(N, o), details: changes(N, t, o, n) };
      }
      case 'accounts': return generic('contul', function (x) { return x.name; }, function () {
        return [accountType(n.type) + ', ' + n.currency + (Number(n.initial_balance) ? ', sold de pornire ' + money(n.initial_balance) : '')];
      });
      case 'categories': return generic('categoria', function (x) { return x.name; });
      case 'bank_statements': {
        var file = q(d.file_name || 'fara nume'), per = 'perioada ' + day(d.period_from) + ' – ' + day(d.period_to);
        if (a === 'import') {
          var known = (n.lines || 0) - (n.inserted || 0);
          return { head: 'a incarcat extrasul ' + file + ' pe contul ' + q(acc(N, n.account_id)), details: [per + ', ' +
            lines(n.inserted || 0) + ' noi' + (known ? ', ' + lines(known) + ' erau deja din alt extras' : '') + (n.parties ? ', ' + n.parties + ' contrapartide noi' : '')] };
        }
        if (a === 'delete') {
          var undone = [];
          if (o.created) undone.push(o.created === 1 ? '1 miscare facuta din el a fost stearsa' : o.created + ' miscari facute din el au fost sterse');
          if (o.linked) undone.push(o.linked === 1 ? '1 legatura cu o miscare existenta a fost anulata' : o.linked + ' legaturi cu miscari existente au fost anulate');
          return { head: 'a sters extrasul ' + file + ' de pe contul ' + q(acc(N, o.account_id)), details: [per + ', ' + lines(o.lines || 0)].concat(undone) };
        }
        return { head: 'a modificat extrasul ' + file, details: [] };
      }
      case 'bank_lines': {
        // o linie de jurnal pe toata rezolvarea: cate din fiecare, apoi primele linii (data, suma, cu cine, ce s-a facut)
        var count = n.count || 0, onlyReset = !n.create && !n.link && !n.ignore;
        var sums = [];
        if (n.create) sums.push(n.create === 1 ? '1 miscare noua' : n.create + ' miscari noi');
        if (n.link) sums.push(n.link === 1 ? '1 legata de o miscare existenta' : n.link + ' legate de miscari existente');
        if (n.ignore) sums.push(n.ignore === 1 ? '1 ignorata' : n.ignore + ' ignorate');
        if (n.reset && !onlyReset) sums.push(n.reset === 1 ? '1 readusa la „de rezolvat”' : n.reset + ' readuse la „de rezolvat”');
        var items = (n.items || []).map(function (x) {
          return day(x.date) + ', ' + money(x.amount) + (x.party ? ', ' + x.party : '') + ': ' +
            (x.action === 'create' ? LINE_KIND[x.kind] || x.kind : LINE_ACTION[x.action] || x.action);
        });
        if (count > items.length) items.push('si inca ' + lines(count - items.length));
        return { head: (onlyReset ? 'a anulat rezolvarea pentru ' : 'a rezolvat ') + lines(count) + ' din extras',
          details: (sums.length > 1 ? [sums.join(', ')] : []).concat(items) };
      }
      case 'bank_parties': return generic('contrapartida', function (x) { return x.name || x.key; });
      case 'tags': return generic('eticheta', function (x) { return x.name; });
      case 'balance_snapshots': return generic('constatarea', function (x) { return (x.label || snapshotKind(x.kind)) + ', ' + month(x.month); }, function () {
        return ['suma: ' + money(n.amount) + (empty(n.expected) ? '' : ', asteptat ' + money(n.expected))];
      });
      case 'time_days': {
        if (a === 'insert') {
          if (n.kind === 'off') return { head: 'a marcat ca zi libera ' + day(n.date), details: ['motivul: ' + (OFF_REASON[n.off_reason] || n.off_reason)].concat(n.note ? ['nota: ' + n.note] : []) };
          if (n.kind === 'plan') return { head: 'a programat ziua de ' + day(n.date), details: ['interval ' + hour(n.start_time) + ' – ' + hour(n.end_time) + ' (' + dur(n.minutes) + ')'].concat(n.note ? ['nota: ' + n.note] : []) };
          return { head: 'a pontat ziua de ' + day(n.date), details: ['timp: ' + dur(n.minutes) +
            (empty(n.start_time) && empty(n.end_time) ? '' : ', interval ' + hour(n.start_time) + ' – ' + hour(n.end_time))].concat(n.note ? ['nota: ' + n.note] : []) };
        }
        if (a === 'delete') return { head: 'a sters definitiv pontajul din ' + day(o.date), details: [] };
        if (soft === 'deleted' && n.kind === 'plan') return { head: 'a sters programul din ' + day(n.date), details: ['era ' + hour(n.start_time) + ' – ' + hour(n.end_time)] };
        if (soft === 'deleted') return { head: 'a sters pontajul din ' + day(n.date), details: [n.kind === 'off' ? 'era zi libera' : 'era ' + dur(n.minutes)] };
        if (soft === 'restored') return { head: 'a readus pontajul din ' + day(n.date), details: [] };
        // o zi programata care se ponteaza ramane acelasi rand: felul trece din „programat” in „zi lucrata”
        if (o.kind === 'plan' && n.kind === 'work') return { head: 'a pontat ziua programata de ' + day(n.date), details: ['timp: ' + dur(n.minutes) +
          (empty(n.start_time) && empty(n.end_time) ? '' : ', interval ' + hour(n.start_time) + ' – ' + hour(n.end_time))].concat(changes(N, t, o, n).filter(function (c) { return !/^(felul|motivul): /.test(c); })) };
        if (o.kind === 'plan' && n.kind === 'plan') return { head: 'a schimbat programul din ' + day(o.date), details: changes(N, t, o, n) };
        return { head: 'a corectat pontajul din ' + day(o.date), details: changes(N, t, o, n) };
      }
      case 'time_settings': {
        if (a === 'insert') return { head: 'a adaugat configurarea de la ' + day(n.valid_from), details: [settingText(N, n)] };
        if (a === 'delete') return { head: 'a sters configurarea de la ' + day(o.valid_from), details: [settingText(N, o)] };
        return { head: 'a modificat configurarea de la ' + day(o.valid_from), details: changes(N, t, o, n) };
      }
      case 'wallets': {
        var w = n.kind === 'group' || o.kind === 'group' ? 'grupul' : n.kind === 'time' || o.kind === 'time' ? 'portofelul de timp' : 'portofelul';
        if (a === 'insert') return { head: 'a creat ' + thing(w, n.name), details: [] };
        if (a === 'delete') return { head: 'a sters ' + thing(w, o.name), details: [] };
        return { head: 'a modificat ' + thing(w, o.name), details: changes(N, t, o, n) };
      }
      case 'wallet_members': {
        var self = r.user_id === d.user_id;
        if (a === 'insert') return { head: self ? 'a intrat in ' + place + ' ca ' + (ROLE[n.role] || n.role) : 'a adaugat in ' + place + ': ' + q(n.display_name), details: [] };
        if (a === 'delete') return { head: self ? 'a iesit din ' + place : 'a scos din ' + place + ': ' + q(o.display_name), details: [] };
        return { head: 'a modificat membrul ' + q(o.display_name), details: changes(N, t, o, n) };
      }
      case 'wallet_invites': {
        // fara adrese de e-mail: doar numele din invitatie sau al participantului
        var nm = d.display_name || (d.person_id ? person(N, d.person_id) : '') || 'fara nume';
        if (a === 'insert') return { head: 'a trimis o invitatie: ' + q(nm), details: [] };
        if (a === 'delete') return { head: 'a anulat invitatia: ' + q(nm), details: [] };
        if (!o.accepted_at && n.accepted_at) return { head: r.user_id === n.accepted_by ? 'a primit invitatia (' + q(nm) + ')' : 'invitatia ' + q(nm) + ' a fost primita', details: [] };
        return { head: 'a reinnoit invitatia: ' + q(nm), details: [] };
      }
      case 'group_people': {
        if (a === 'insert') return { head: 'a adaugat participantul ' + q(n.name), details: [] };
        if (a === 'delete') return { head: 'a sters participantul ' + q(o.name), details: [] };
        var out = [];
        if (!same(o.name, n.name)) out.push('a redenumit participantul ' + q(o.name) + ' in ' + q(n.name));
        if (!o.user_id && n.user_id) out.push(r.user_id === n.user_id ? 'si-a legat contul de participantul ' + q(n.name) : 'a legat un cont de participantul ' + q(n.name));
        if (o.user_id && !n.user_id) out.push('participantul ' + q(n.name) + ' nu mai are cont legat');
        return { head: out[0] || 'a modificat participantul ' + q(n.name), details: out.slice(1) };
      }
      default:
        return { head: 'a modificat ' + t + (a === 'insert' ? ' (adaugare)' : a === 'delete' ? ' (stergere)' : ''), details: [] };
    }
  }

  // Randurile „copil” (etichete, parti, poze) ale aceleiasi miscari se spun pe un singur rand.
  function childLines(N, rows) {
    var shares = [], tagsOn = [], tagsOff = [], photosIn = 0, photosOut = 0;
    var newEntry = rows.some(function (r) { return r.table_name === 'group_entries' && r.action === 'insert'; });
    rows.forEach(function (r) {
      var o = r.old_row || {}, n = r.new_row || {};
      if (r.table_name === 'group_shares') {
        var nm = person(N, (r.new_row || r.old_row).person_id), fx = function (x) { return x.fixed ? ' (fixata)' : ''; };
        if (r.action === 'insert') shares.push(newEntry ? nm + ' ' + money(n.amount) + fx(n) : nm + ' intra cu ' + money(n.amount) + fx(n));
        else if (r.action === 'delete') { if (!newEntry) shares.push(nm + ' iese (avea ' + money(o.amount) + ')'); }
        else if (!same(o.amount, n.amount)) shares.push(nm + ' ' + money(o.amount) + ' → ' + money(n.amount) + fx(n));
        else if (!same(o.fixed, n.fixed)) shares.push(nm + (n.fixed ? ' fixata la ' : ' calculata din nou, ') + money(n.amount));
      } else if (r.table_name === 'transaction_tags') {
        var tg = N.tags[(r.new_row || r.old_row).tag_id] || 'o eticheta stearsa';
        if (r.action === 'insert') tagsOn.push(q(tg)); else if (r.action === 'delete') tagsOff.push(q(tg));
      } else if (r.table_name === 'group_photos') {
        if (r.action === 'insert') photosIn++;
        else if (r.action === 'update' && !o.deleted_at && n.deleted_at) photosOut++;
      }
    });
    var out = [];
    var newTransfer = newEntry && rows.some(function (r) { return r.table_name === 'group_entries' && (r.new_row || {}).kind === 'transfer'; });
    if (shares.length && !newTransfer) out.push('parti: ' + shares.join(' · ')); // la rambursare, cine primeste e deja in titlu
    if (tagsOn.length) out.push((tagsOn.length === 1 ? 'a pus eticheta ' : 'a pus etichetele ') + tagsOn.join(', '));
    if (tagsOff.length) out.push((tagsOff.length === 1 ? 'a scos eticheta ' : 'a scos etichetele ') + tagsOff.join(', '));
    if (photosIn) out.push(photosIn === 1 ? 'a pus o poza' : 'a pus ' + photosIn + ' poze');
    if (photosOut) out.push(photosOut === 1 ? 'a scos o poza' : 'a scos ' + photosOut + ' poze');
    return out;
  }

  // O operatie -> { when, who, head, details } (head incepe cu verbul: „a corectat ...”).
  function describe(N, op) {
    var rows = op.rows;
    var main = rows.filter(function (r) { return !PARENT[r.table_name]; })
      .map(function (r, i) { return { r: r, i: i, p: PRIORITY[r.table_name] === undefined ? 6 : PRIORITY[r.table_name] }; })
      .sort(function (a, b) { return a.p - b.p || a.i - b.i; });
    var kids = childLines(N, rows); // toate randurile: partile unei cheltuieli noi se spun altfel
    var head, details = [];
    if (main.length) {
      var first = phrase(N, main[0].r, op);
      head = first.head; details = first.details.slice();
      main.slice(1).forEach(function (m) { var p = phrase(N, m.r, op); details.push(p.head); details = details.concat(p.details); });
      details = details.concat(kids);
    } else {
      // doar etichete / parti / poze: titlul spune despre ce miscare e vorba
      var any = rows[0], parentId = data(any)[PARENT[any.table_name]];
      var label = any.table_name === 'transaction_tags' ? txLabel(N, N.transactions[parentId]) : entryLabel(N, N.entries[parentId]);
      head = (kids[0] || 'a modificat') + ' la ' + label;
      details = kids.slice(1);
    }
    return { when: when(op.rows[op.rows.length - 1].at), at: op.rows[op.rows.length - 1].at, who: who(N, op.user_id), head: head, details: details };
  }

  // ---------------------------------------------------------------- citire
  // subject: { id, key } = doar randurile miscarii `id` si ale copiilor ei (key: transaction_id / entry_id)
  async function read(db, walletId, subject, from, size) {
    var qy = db.from('audit_log').select('id, at, user_id, table_name, action, row_id, old_row, new_row').eq('wallet_id', walletId);
    if (subject) qy = qy.or('row_id.eq.' + subject.id + ',new_row->>' + subject.key + '.eq.' + subject.id + ',old_row->>' + subject.key + '.eq.' + subject.id);
    var res = await qy.order('id', { ascending: false }).range(from, from + size - 1);
    if (res.error) throw res.error;
    return res.data;
  }
  // Citeste pana are `need` operatii intregi (ultima operatie citita poate continua in pagina urmatoare).
  async function load(db, walletId, subject, need, have) {
    var rows = have ? have.rows : [], done = have ? have.done : false;
    while (!done && group(rows).length <= need) {
      var page = await read(db, walletId, subject, rows.length, CHUNK);
      rows = rows.concat(page);
      if (page.length < CHUNK) done = true;
    }
    var ops = group(rows);
    return { rows: rows, done: done, ops: done ? ops : ops.slice(0, Math.max(0, ops.length - 1)) };
  }

  // ---------------------------------------------------------------- cardul
  var memo = {}; // pe portofel: { open, limit, subject: { id, key, label } | null }
  function stateOf(walletId) { return memo[walletId] || (memo[walletId] = { open: false, limit: STEP, subject: null }); }
  // Deschide jurnalul doar pentru o miscare (butonul „Istoric”); pagina se redeseneaza si apoi se duce la #jurnal.
  function focus(walletId, subject) { var s = stateOf(walletId); s.open = true; s.limit = STEP; s.subject = subject; }

  // o: { db, el, walletId, lookup: function () -> base pentru names(), place }
  function card(o) {
    var el = o.el, st = stateOf(o.walletId), cache = null, started = false;
    var list = el('div', { class: 'jurnal' }), status = el('p', { class: 'muted', role: 'status' });
    var top = el('div');
    function header() {
      top.textContent = '';
      if (!st.subject) return;
      top.appendChild(el('p', { class: 'row' }, el('strong', null, 'Istoricul pentru ' + st.subject.label), ' ',
        el('button', { type: 'button', onclick: function () { st.subject = null; st.limit = STEP; cache = null; header(); draw(); } }, 'Arata tot jurnalul')));
    }
    async function draw() {
      started = true;
      status.textContent = 'Citesc jurnalul...';
      try {
        var res = await load(o.db, o.walletId, st.subject, st.limit, cache);
        cache = { rows: res.rows, done: res.done };
        var N = names(o.lookup());
        N.place = o.place || N.place;
        learn(N, res.rows);
        var shown = res.ops.slice(0, st.limit);
        list.textContent = '';
        if (!shown.length) list.appendChild(el('p', { class: 'muted' }, st.subject ? 'Nimic in jurnal pentru aceasta miscare.' : 'Jurnalul este gol.'));
        else list.appendChild(el('ol', { class: 'log' }, shown.map(function (op) {
          var x = describe(N, op);
          return el('li', null, el('div', { class: 'muted' }, x.when), el('div', null, el('strong', null, x.who), ' ' + x.head),
            x.details.length ? el('ul', null, x.details.map(function (t) { return el('li', null, t); })) : null);
        })));
        var more = res.ops.length > st.limit || !res.done;
        status.textContent = '';
        if (st.subject && res.done && !res.rows.some(function (r) { return r.action === 'insert' && (r.table_name === 'transactions' || r.table_name === 'group_entries' || r.table_name === 'time_days'); })) {
          list.appendChild(el('p', { class: 'muted' }, 'Adaugarea nu apare in jurnal: miscarile venite din import sau din extrase bancare se scriu in jurnal o singura data, pe tot importul sau pe toata rezolvarea.'));
        }
        if (more) list.appendChild(el('p', null, el('button', { type: 'button', onclick: function () { st.limit += STEP; draw(); } }, 'Mai multe')));
      } catch (err) {
        status.textContent = 'Jurnalul nu a putut fi citit: ' + (err && err.message ? err.message : err);
      }
    }
    var box = el('details', { open: st.open },
      el('summary', null, el('strong', null, 'Jurnal')),
      el('p', { class: 'muted' }, 'Cine, cand si ce a schimbat in ' + (o.place === 'grup' ? 'grup' : 'portofel') + ', cele mai noi sus. ' +
        'Il vad toti membrii; nimeni nu il poate modifica sau sterge.'),
      top, list, status);
    box.addEventListener('toggle', function () {
      st.open = box.open;
      if (box.open && !started) draw();
    });
    header();
    if (st.open) draw();
    return el('section', { class: 'card', id: 'jurnal' }, box);
  }

  B.jurnal = { STEP: STEP, group: group, names: names, learn: learn, describe: describe, read: read, load: load, card: card, focus: focus, when: when };
})(window.Buget = window.Buget || {});
