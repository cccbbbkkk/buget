// Interfata: incarcare fisier, taburi de analiza. Tot textul venit din fisier intra in pagina ca text, nu ca HTML.
(function (B) {
  'use strict';

  var state = { data: null, wb: null, wallet: null, edit: null, editMsg: '', busy: false, name: '', tab: 'rezumat', month: 0, tipThreshold: 15, merchantFilter: '', merchant: '', merchantYear: '', incomeYear: '', luniYear: '', chartYear: 'all', chartMonth: '', monthView: '', legacyCompact: false };
  var $ = function (id) { return document.getElementById(id); };

  // h('td', {class:'n'}, 'text', nod, ...) -> element
  function h(tag, attrs) {
    var el = document.createElementNS(tag === 'svg' || h.svg ? 'http://www.w3.org/2000/svg' : 'http://www.w3.org/1999/xhtml', tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) append(el, arguments[i]);
    return el;
  }
  function append(el, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) { append(el, c); });
    else el.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
  }
  function svg(tag, attrs) { h.svg = true; try { return h.apply(null, arguments); } finally { h.svg = false; } }

  var nf0 = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
  var nf2 = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  function f0(n) { return n === null || n === undefined ? '-' : nf0.format(n); }
  function f2(n) { return n === null || n === undefined ? '-' : nf2.format(n); }
  function sum(list, fn) { return list.reduce(function (s, x) { return s + (fn(x) || 0); }, 0); }

  function table(headers, rows, foot) {
    var t = h('table', null, h('thead', null, h('tr', null, headers.map(function (hd) {
      return h('th', { class: hd.n ? 'n' : null, scope: 'col' }, hd.t);
    }))), h('tbody', null, rows));
    if (foot) t.appendChild(h('tfoot', null, foot));
    return h('div', { class: 'scroll' }, t);
  }
  function td(v, cls) { return h('td', { class: cls || null }, v); }
  function tile(k, v, s) { return h('div', { class: 'tile' }, h('div', { class: 'k' }, k), h('div', { class: 'v' }, v), s ? h('div', { class: 's' }, s) : null); }

  // ---------- incarcare ----------
  function showError(msg) { var e = $('error'); e.textContent = msg; e.hidden = !msg; }

  function setData(wb, name) {
    setDataset(B.chelt.analyze(wb, { tipThreshold: state.tipThreshold }), name, wb);
  }
  // Orice set de date in forma scoasa de chelt.js: dintr-un fisier (wb) sau din portofel (prin bridge.js, fara wb).
  function setDataset(d, name, wb) {
    state.wb = wb || null; state.name = name; state.data = d;
    if (!isWallet(d)) state.wallet = null;
    var last = 0;
    d.months.forEach(function (m) { if (m.cheltuit !== 0) last = m.index; });
    state.month = last;
    if (!VIEWS[state.tab] || (isWallet(d) && state.tab === 'verificari')) state.tab = 'rezumat';
    $('start').hidden = true; $('work').hidden = false; $('source').hidden = false;
    $('source-name').textContent = name;
    $('btn-replace').textContent = isWallet(d) ? 'Inchide' : 'Incarca alt fisier';
    $('btn-reset').hidden = isWallet(d);
    render();
  }
  function isWallet(d) { return !!(d && d.meta && d.meta.source === 'portofel'); }

  // Datele din portofel: se citesc din baza cu sesiunea deja deschisa in pagina portofelului (acelasi browser).
  var walletDb = null;
  async function loadWallet() {
    showError('');
    var status = $('wallet-status');
    function say(t) { if (status) { status.textContent = t; status.hidden = !t; } }
    try {
      if (!window.supabase || !B.config || !B.bridge) throw new Error('pagina nu are legatura cu baza de date');
      walletDb = walletDb || window.supabase.createClient(B.config.supabaseUrl, B.config.supabaseKey);
      say('Citesc portofelul...');
      var t0 = performance.now();
      var session = await walletDb.auth.getSession();
      var user = session.data && session.data.session ? session.data.session.user : null;
      if (!user) { say(''); showError('Nu esti autentificat. Deschide intai pagina „Portofel”, intra in cont, apoi revino aici.'); return; }
      var members = await walletDb.from('wallet_members').select('wallet_id, created_at, wallets (id, name, kind)').eq('user_id', user.id).order('created_at', { ascending: false });
      if (members.error) throw new Error(members.error.message);
      // situatiile sunt pentru portofelul personal; grupurile cu prietenii au ecranul lor, in pagina „Portofel”
      members.data = members.data.filter(function (m) { return m.wallets && (m.wallets.kind || 'personal') === 'personal'; });
      if (!members.data.length) { say(''); showError('Contul tau nu are inca un portofel. Creeaza-l din pagina „Portofel”.'); return; }
      // acelasi portofel ca cel deschis ultima data in pagina „Portofel” (portofel.js il tine minte)
      var saved = null;
      try { saved = window.localStorage.getItem('buget-portofel'); } catch (e) { /* fara stocare locala */ }
      var wallet = (members.data.filter(function (m) { return m.wallet_id === saved; })[0] || members.data[0]).wallets;
      var t1 = performance.now();
      var raw = await B.bridge.load(walletDb, wallet.id, function (n) { say('Citesc portofelul: ' + nf0.format(n) + ' miscari...'); });
      var t2 = performance.now();
      state.wallet = { id: wallet.id, name: wallet.name, raw: raw };
      state.edit = null; state.editMsg = '';
      var d = buildWallet();
      say('');
      setDataset(d, walletTitle(d));
      showTiming({ session: t1 - t0, read: t2 - t1, draw: performance.now() - t2 });
    } catch (err) {
      say('');
      showError('Portofelul nu a putut fi citit: ' + (err && err.message ? err.message : err));
    }
  }
  function thisMonth() { var t = new Date(); return t.getFullYear() + '-' + ('0' + (t.getMonth() + 1)).slice(-2); }
  function buildWallet() { return B.bridge.build(state.wallet.raw, { through: thisMonth(), allCategories: true }); }
  function walletTitle(d) {
    return 'portofelul „' + state.wallet.name + '”: ' + nf0.format(d.meta.transactionCount) + ' miscari' +
      (d.meta.skippedCurrency ? ' (' + nf0.format(d.meta.skippedCurrency) + ' in alta moneda decat RON nu sunt incluse)' : '');
  }
  // Cat a durat deschiderea portofelului, estompat in subsol langa versiune (footer.js):
  // sesiunea si alegerea portofelului, citirea miscarilor din baza, calculul si construirea paginii.
  function showTiming(t) {
    var seconds = function (ms) { return (ms / 1000).toFixed(1).replace('.', ',') + ' s'; };
    var footer = document.querySelector('footer.ver');
    if (!footer) return;
    var span = $('load-time') || footer.insertBefore(Object.assign(document.createElement('span'), { id: 'load-time', className: 'ver-now' }), footer.children[1] || null);
    span.textContent = 'deschis in ' + seconds(t.session + t.read + t.draw) + ' (cont ' + seconds(t.session) + ', miscari ' + seconds(t.read) + ', calcul si desen ' + seconds(t.draw) + ')';
  }
  // Dupa o scriere: setul de date se reface din randurile tinute in pagina (fara a reciti baza), pe aceeasi luna.
  function rebuildWallet() {
    var key = state.data.months[state.month].key;
    var d = buildWallet();
    state.data = d;
    d.months.forEach(function (m) { if (m.key === key) state.month = m.index; });
    $('source-name').textContent = walletTitle(d);
    var y = window.scrollY;
    render();
    window.scrollTo(0, y);
  }

  // ---------- scriere din vederea „Ca in Excel” (doar pentru portofel) ----------
  function parseAmount(text) {
    var clean = String(text || '').trim().replace(/\s/g, '').replace(',', '.');
    if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return null;
    return parseFloat(clean);
  }
  function newId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) { var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16); });
  }
  function writableAccounts() {
    return state.wallet.raw.accounts.filter(function (a) { return a.currency === 'RON' && !a.deleted_at && a.active !== false; });
  }
  function lastAccount() {
    var saved = null;
    try { saved = window.localStorage.getItem('buget-cont'); } catch (e) { /* fara stocare locala */ }
    var list = writableAccounts();
    return list.some(function (a) { return a.id === saved; }) ? saved : (list[0] ? list[0].id : '');
  }
  // Citeste campurile unei plati din editor; intoarce { error } sau valorile.
  function readPayment(m, f) {
    var days = new Date(parseInt(m.key.slice(0, 4), 10), parseInt(m.key.slice(5), 10), 0).getDate();
    var day = parseInt(f.day.value, 10), amount = parseAmount(f.amount.value), tip = f.tip.value.trim() === '' ? 0 : parseAmount(f.tip.value);
    if (!(day >= 1 && day <= days) || String(day) !== f.day.value.trim()) return { error: 'Ziua trebuie sa fie intre 1 si ' + days + '.' };
    if (amount === null || amount === 0) return { error: 'Suma nu este un numar (exemplu: 45,90). Pentru un retur pune minus in fata.' };
    if (tip === null || tip < 0) return { error: 'Bacsisul trebuie sa fie un numar pozitiv sau gol.' };
    if (!f.account.value) return { error: 'Alege contul. Daca lista e goala, adauga un cont in lei din pagina „Portofel”.' };
    return { date: m.key + '-' + ('0' + day).slice(-2), amount: amount, tip: tip, account_id: f.account.value };
  }
  async function writeTx(action, row, id) {
    if (state.busy) return;
    state.busy = true; state.editMsg = '';
    try {
      var list = state.wallet.raw.transactions, res;
      if (action === 'insert') {
        res = await walletDb.from('transactions').insert(row);
        if (!res.error) list.push(Object.assign({ to_account_id: null, import_ref: null, created_at: new Date().toISOString() }, row));
      } else if (action === 'update') {
        res = await walletDb.from('transactions').update(row).eq('id', id);
        if (!res.error) list.forEach(function (t) { if (t.id === id) Object.assign(t, row); });
      } else {
        res = await walletDb.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', id);
        if (!res.error) state.wallet.raw.transactions = list.filter(function (t) { return t.id !== id; });
      }
      if (res.error) throw new Error(res.error.message);
      if (row && row.account_id) { try { window.localStorage.setItem('buget-cont', row.account_id); } catch (e) { /* fara stocare locala */ } }
      state.editMsg = action === 'insert' ? 'Plata adaugata.' : action === 'update' ? 'Plata modificata.' : 'Plata stearsa.';
    } catch (err) {
      state.editMsg = '✗ Nu s-a salvat: ' + (err && err.message ? err.message : err);
    } finally { state.busy = false; }
    rebuildWallet();
  }
  // Editorul care se deschide sub un rand: platile randului, una pe linie, si o linie goala pentru o plata noua.
  // target: { line } (rand cu plati), { merchant } (rand gol al unui comerciant) sau { fresh: true } (rand nou in categorie).
  function paymentEditor(m, c, target) {
    var accounts = writableAccounts(), isNow = m.key === thisMonth();
    function fields(t) {
      var f = {
        day: h('input', { type: 'text', inputmode: 'numeric', class: 'ed-day', 'aria-label': 'Ziua', value: t ? parseInt(String(t.date).slice(8, 10), 10) : (isNow ? new Date().getDate() : 13) }),
        amount: h('input', { type: 'text', inputmode: 'decimal', class: 'ed-num', 'aria-label': 'Suma', placeholder: 'suma', value: t ? String(t.amount).replace('.', ',') : '' }),
        tip: h('input', { type: 'text', inputmode: 'decimal', class: 'ed-num', 'aria-label': 'Bacsis', placeholder: 'bacsis', value: t && Number(t.tip) ? String(t.tip).replace('.', ',') : '' }),
        account: h('select', { 'aria-label': 'Contul' }, accounts.map(function (a) { return h('option', { value: a.id, selected: a.id === (t ? t.account_id : lastAccount()) }, a.name); }))
      };
      // contul unei plati vechi poate sa nu mai fie in lista (inactiv sau in alta moneda): ramane cum este
      if (t && !accounts.some(function (a) { return a.id === t.account_id; })) {
        var old = state.wallet.raw.accounts.filter(function (a) { return a.id === t.account_id; })[0];
        f.account.insertBefore(h('option', { value: t.account_id, selected: true }, old ? old.name : 'cont necunoscut'), f.account.firstChild);
      }
      return f;
    }
    // mesajul de eroare se scrie pe loc, fara redesenare, ca sa nu se piarda ce s-a tastat
    var msgBox = h('p', { class: 'note' + (state.editMsg.charAt(0) === '✗' ? ' error' : ''), role: 'status', hidden: !state.editMsg }, state.editMsg);
    function fail(msg) { msgBox.textContent = '✗ ' + msg; msgBox.className = 'note error'; msgBox.hidden = false; }
    var rows = [];
    (target.line ? target.line.tx : []).forEach(function (t) {
      var f = fields(t);
      rows.push(h('div', { class: 'ed-row' }, f.day, f.amount, f.tip, f.account,
        h('button', { type: 'button', onclick: function () { var v = readPayment(m, f); if (v.error) return fail(v.error); writeTx('update', v, t.id); } }, 'Salveaza'),
        h('button', { type: 'button', class: 'danger', onclick: function () {
          if (window.confirm('Stergi plata de ' + f2(Number(t.amount) + Number(t.tip || 0)) + ' lei din ' + parseInt(String(t.date).slice(8, 10), 10) + ' ' + m.label + '?')) writeTx('delete', null, t.id);
        } }, 'Sterge'),
        t.import_ref ? h('span', { class: 'muted' }, 'din import') : null));
    });
    var nf = fields(null);
    var name = target.fresh ? h('input', { type: 'text', class: 'ed-name', 'aria-label': 'Comerciantul sau ce este', placeholder: 'comerciant (ex. magazin)' }) : null;
    function add() {
      var v = readPayment(m, nf), merchant = target.fresh ? name.value.trim().toLowerCase() : target.line ? target.line.merchant : target.merchant;
      if (target.fresh && !merchant) return fail('Scrie comerciantul sau ce este cheltuiala.');
      if (v.error) return fail(v.error);
      writeTx('insert', { id: newId(), wallet_id: state.wallet.id, kind: 'expense', date: v.date, account_id: v.account_id, category_id: c.id,
        amount: v.amount, tip: v.tip, merchant: merchant || null, note: null });
    }
    [nf.day, nf.amount, nf.tip].concat(name ? [name] : []).forEach(function (inp) { inp.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') add(); }); });
    rows.push(h('div', { class: 'ed-row new' }, name, nf.day, nf.amount, nf.tip, nf.account,
      h('button', { type: 'button', class: 'primary', onclick: add }, target.fresh ? 'Adauga randul' : 'Adauga plata')));
    setTimeout(function () { (name || nf.amount).focus(); }, 0);
    return h('tr', { class: 'ed' }, h('td', { colspan: 7 },
      h('div', { class: 'ed-head' }, h('strong', null, target.fresh ? 'Rand nou in ' + c.name : (target.line ? target.line.label || target.line.merchant : target.merchant) + ', ' + m.label),
        h('span', { class: 'muted' }, ' zi · suma · bacsis · cont'),
        h('button', { type: 'button', onclick: function () { state.edit = null; state.editMsg = ''; render(); } }, 'Inchide')),
      msgBox,
      rows));
  }
  async function loadBuffer(buffer, name, persist) {
    showError('');
    try {
      var wb = await B.xlsx.readWorkbook(buffer, 'chelt');
      setData(wb, name);
      if (persist) B.store.save({ kind: 'file', name: name, buffer: buffer, savedAt: Date.now() });
    } catch (err) {
      reset(false);
      showError('Fisierul nu a putut fi citit: ' + (err && err.message ? err.message : err));
    }
  }
  function loadDemo(persist) {
    showError('');
    setData(B.demo.build(), 'date demonstrative (fictive)');
    if (persist) B.store.save({ kind: 'demo', name: 'demo', savedAt: Date.now() });
  }
  function reset(clearStore) {
    state.data = null; state.wb = null; state.wallet = null; state.edit = null; state.name = ''; state.tab = 'rezumat'; state.merchantFilter = ''; state.merchant = '';
    $('file').value = '';
    $('start').hidden = false; $('work').hidden = true; $('source').hidden = true;
    $('view').textContent = '';
    if ($('load-time')) $('load-time').remove();
    if (clearStore) B.store.clear();
  }
  function readFile(file) {
    if (!file) return;
    file.arrayBuffer().then(function (buf) { loadBuffer(buf, file.name, true); });
  }

  // ---------- taburi ----------
  var TABS = [
    ['rezumat', 'Rezumat'], ['grafice', 'Grafice'], ['avere', 'Avere'], ['luni', 'Pe luni'], ['luna', 'Detaliu luna'], ['comercianti', 'Comercianti'],
    ['venituri', 'Venituri si solduri'], ['verificari', 'Verificari']
  ];
  function render() {
    var tabs = $('tabs'); tabs.textContent = '';
    TABS.forEach(function (t) {
      if (t[0] === 'verificari' && isWallet(state.data)) return; // verificarile compara cu fisierul; in portofel nu au cu ce
      tabs.appendChild(h('button', { type: 'button', role: 'tab', 'aria-selected': state.tab === t[0] ? 'true' : 'false',
        onclick: function () { state.tab = t[0]; render(); } }, t[1]));
    });
    var view = $('view'); view.textContent = '';
    append(view, VIEWS[state.tab](state.data));
  }
  function openMonth(i) { state.month = i; state.tab = 'luna'; render(); window.scrollTo(0, 0); }

  // ---------- grafic: cheltuieli pe luna (o singura serie) ----------
  function monthChart(d, valueOf, title) {
    // Latimea desenului urmeaza ecranul, ca textul axelor sa ramana lizibil pe telefon.
    var months = d.months, W = Math.max(320, Math.min(720, window.innerWidth - 66)), H = 220, left = 46, right = 8, top = 10, bottom = 24;
    var max = Math.max.apply(null, months.map(valueOf).concat([1]));
    var step = Math.pow(10, Math.floor(Math.log10(max)));
    var ticks = max / step < 2 ? step / 4 : max / step < 5 ? step / 2 : step;
    var top_ = Math.ceil(max / ticks) * ticks;
    var pw = W - left - right, ph = H - top - bottom, bw = pw / months.length;
    var root = svg('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': title });
    for (var v = 0; v <= top_ + 0.001; v += ticks) {
      var y = top + ph - (v / top_) * ph;
      root.appendChild(svg('line', { class: 'grid', x1: left, x2: W - right, y1: y, y2: y }));
      root.appendChild(svg('text', { class: 'axis', x: left - 6, y: y + 4, 'text-anchor': 'end' }, f0(v)));
    }
    var tip = $('tooltip');
    months.forEach(function (m, i) {
      var val = Math.max(0, valueOf(m)), x = left + i * bw, bh = (val / top_) * ph;
      var gap = bw > 6 ? 2 : bw > 3 ? 1 : 0;
      if (m.key.slice(5) === '01' || i === 0) {
        root.appendChild(svg('text', { class: 'axis', x: x + bw / 2, y: H - 6, 'text-anchor': i === 0 ? 'start' : 'middle' }, m.key.slice(0, 4)));
      }
      var mark = svg('rect', { class: 'mark' + (val ? '' : ' empty'), x: x + gap / 2, y: top + ph - Math.max(bh, 1), width: Math.max(bw - gap, 1), height: Math.max(bh, 1), rx: Math.min(4, (bw - gap) / 2) });
      var hit = svg('rect', { class: 'hit click', x: x, y: top, width: bw, height: ph, tabindex: 0, 'aria-label': m.label + ': ' + f0(valueOf(m)) + ' lei' });
      function show(ev) {
        tip.textContent = m.label + ': ' + f0(valueOf(m)) + ' lei';
        tip.hidden = false; mark.classList.add('hover');
        var r = hit.getBoundingClientRect();
        var px = ev && ev.clientX !== undefined ? ev.clientX : r.left, py = ev && ev.clientY !== undefined ? ev.clientY : r.top;
        tip.style.left = Math.min(px + 12, window.innerWidth - 180) + 'px'; tip.style.top = Math.max(py - 34, 4) + 'px';
      }
      function hide() { tip.hidden = true; mark.classList.remove('hover'); }
      hit.addEventListener('pointermove', show); hit.addEventListener('pointerleave', hide);
      hit.addEventListener('focus', show); hit.addEventListener('blur', hide);
      hit.addEventListener('click', function () { hide(); openMonth(i); });
      hit.addEventListener('keydown', function (ev) { if (ev.key === 'Enter') { hide(); openMonth(i); } });
      root.appendChild(mark); root.appendChild(hit);
    });
    return root;
  }

  // ---------- vederi ----------
  var VIEWS = {};

  VIEWS.rezumat = function (d) {
    var used = d.months.filter(function (m) { return m.cheltuit !== 0; });
    var total = sum(used, function (m) { return m.cheltuitFaraTransferuri; });
    var transfers = sum(used, function (m) { return m.cheltuit - m.cheltuitFaraTransferuri; });
    var tips = sum(used, function (m) { return m.tips; });
    var income = sum(used, function (m) { return m.incomeReceived; });
    var catRows = d.categories.map(function (c) {
      return { c: c, total: sum(used, function (m) { return m.byCategory[c.index].cheltuit; }), lines: sum(d.months, function (m) { return m.byCategory[c.index].lines; }) };
    });
    var maxCat = Math.max.apply(null, catRows.map(function (r) { return r.total; }).concat([1]));
    return [
      h('div', { class: 'card' },
        h('div', { class: 'tiles' },
          tile('Perioada', B.chelt.monthLabel(d.meta.firstMonth) + ' - ' + B.chelt.monthLabel(d.meta.lastMonth), d.months.length + ' luni, ' + used.length + ' cu cheltuieli'),
          tile('Cheltuieli', f0(total) + ' lei', 'fara transferuri / imprumuturi'),
          tile('Medie pe luna', f0(used.length ? total / used.length : 0) + ' lei', 'pe lunile cu cheltuieli'),
          tile('Venituri incasate', f0(income) + ' lei', isWallet(d) ? 'veniturile din portofel' : 'din formulele soldurilor'),
          tile('Transferuri', f0(transfers) + ' lei', 'categoria Datorii'),
          tile('Bacsis', f0(tips) + ' lei', isWallet(d) ? 'asa cum e notat pe fiecare miscare' : 'prag ' + d.meta.tipThreshold + ' lei pe termen'))),
      h('div', { class: 'card' },
        h('h2', null, 'Cheltuieli pe luna'),
        h('p', { class: 'muted' }, 'Lei, fara transferuri. Atinge o luna pentru detalii; tabelul complet este in „Pe luni”.'),
        monthChart(d, function (m) { return m.cheltuitFaraTransferuri; }, 'Cheltuieli pe luna, in lei')),
      h('div', { class: 'card' },
        h('h2', null, 'Pe categorii'),
        table([{ t: 'Categorie' }, { t: 'Cheltuit', n: 1 }, { t: '' }, { t: 'Medie / luna', n: 1 }, { t: 'Linii', n: 1 }, { t: isWallet(d) ? 'Randuri' : 'Randuri in fisier' }],
          catRows.map(function (r) {
            return h('tr', null, td(r.c.name + (r.c.transfer ? ' (transferuri)' : '')), td(f0(r.total), 'n'),
              h('td', { class: 'bar-cell' }, h('div', { class: 'bar', style: 'width:' + Math.max(0, r.total / maxCat * 100).toFixed(1) + '%' })),
              td(f0(used.length ? r.total / used.length : 0), 'n'), td(f0(r.lines), 'n'), h('td', { class: 'ref' }, r.c.rowStart + '-' + r.c.rowEnd));
          })))
    ];
  };

  VIEWS.luni = function (d) {
    // butoane cu anii: lista arata doar lunile anului ales (implicit ultimul), sau toate; dedesubt, totalurile lunilor aratate
    var years = yearsOf(d.months);
    if (state.luniYear !== 'all' && years.indexOf(state.luniYear) < 0) state.luniYear = years[years.length - 1];
    var shown = state.luniYear === 'all' ? d.months : d.months.filter(function (m) { return m.key.slice(0, 4) === state.luniYear; });
    var rows = shown.map(function (m) {
      return h('tr', { class: 'click', onclick: function () { openMonth(m.index); } },
        td(m.label), td(f0(m.estimat), 'n'), td(f0(m.cheltuit), 'n'), td(f0(m.cheltuitFaraTransferuri), 'n'),
        td(f0(m.incomeReceived), 'n'), td(f0(m.recon.arRamane), 'n'), td(f0(m.recon.sunt), 'n'), td(m.lineCount, 'n'),
        h('td', null, h('span', { class: 'status ' + (m.checkOk ? 'ok' : 'bad') }, m.checkOk ? '✓ corect' : '✗ difera')));
    });
    var total = function (fn) { return td(f0(sum(shown, fn)), 'n'); };
    var foot = h('tr', null, td(state.luniYear === 'all' ? 'Total' : 'Total ' + state.luniYear), total(function (m) { return m.estimat; }), total(function (m) { return m.cheltuit; }),
      total(function (m) { return m.cheltuitFaraTransferuri; }), total(function (m) { return m.incomeReceived; }), td(''), td(''), total(function (m) { return m.lineCount; }), td(''));
    return h('div', { class: 'card' },
      h('h2', null, 'Toate lunile'),
      h('div', { class: 'tabs', style: 'margin:0 0 12px', role: 'group', 'aria-label': 'Anul' },
        years.concat(['all']).map(function (y) {
          return h('button', { type: 'button', 'aria-pressed': state.luniYear === y ? 'true' : 'false', 'aria-selected': state.luniYear === y ? 'true' : 'false',
            onclick: function () { state.luniYear = y; render(); } }, y === 'all' ? 'Toti anii' : y);
        })),
      h('p', { class: 'muted' }, 'Sume in lei. „Verificare” compara totalul recalculat aici cu totalul din fisier (randul TOTAL).'),
      table([{ t: 'Luna' }, { t: 'Estimat', n: 1 }, { t: 'Cheltuit', n: 1 }, { t: 'Fara transferuri', n: 1 }, { t: 'Venituri', n: 1 },
        { t: 'Ar ramane', n: 1 }, { t: 'Sold real', n: 1 }, { t: 'Linii', n: 1 }, { t: 'Verificare' }], rows, foot));
  };

  function termChips(line) {
    if (!line.terms || line.terms.length < 2) return null;
    return h('div', { class: 'chips' }, line.terms.map(function (t) {
      var cls = 'chip' + (t.group ? ' g1' : '') + (t.tip ? ' tip' : '') + (t.value < 0 ? ' neg' : '');
      return h('span', { class: cls, title: t.tip ? 'bacsis' : t.group ? 'grupul ' + (t.group + 1) + ' (alta sursa de plata)' : null }, f2(t.value) + (t.tip ? ' bacsis' : ''));
    }));
  }

  // Luna asa cum arata in foaia de calcul: aceleasi randuri si coloane, cu zona de solduri dedesubt.
  function legacyMonth(d, m) {
    var X = B.xlsx, meta = d.meta, byRow = {};
    d.lines.forEach(function (l) { if (l.month === m.index) byRow[l.row] = l; });
    function colName(role) { return m.cols[role] ? X.indexToCol(m.cols[role]) : ''; }
    function num(v) { return v === null || v === undefined || v === 0 ? '' : f2(v); }
    function cell(v, cls, title) { return h('td', { class: cls || null, title: title || null }, v); }
    var rows = [];
    // In portofel se poate scrie: un rand cu plati sau randul gol al unui comerciant se deschide la atingere.
    var canWrite = isWallet(d) && !!state.wallet, ed = canWrite ? state.edit : null;
    function open(e) { return function () { state.edit = ed && ed.cat === e.cat && ed.row === e.row && !!ed.fresh === !!e.fresh ? null : e; state.editMsg = ''; render(); }; }
    d.categories.forEach(function (c) {
      var writable = canWrite && !c.transfer && c.id !== '';
      for (var r = c.rowStart; r <= c.rowEnd; r++) {
        var l = byRow[r], first = r === c.rowStart, slot = d.slots ? d.slots[r] : null;
        var hint = !l && slot && slot.merchant ? slot.merchant : '';
        var isOpen = ed && !ed.fresh && ed.cat === c.index && ed.row === r;
        if (!l && !first && state.legacyCompact && !isOpen) continue;
        var click = writable && (l || hint) ? open({ cat: c.index, row: r }) : null;
        rows.push(h('tr', { class: (first ? 'cat-start' : '') + (click ? ' can-edit' : '') + (isOpen ? ' is-open' : '') || null, onclick: click,
            tabindex: click ? 0 : null, onkeydown: click ? function (ev) { if (ev.key === 'Enter' && ev.target === ev.currentTarget) ev.currentTarget.click(); } : null },
          h('th', { class: 'rownum', scope: 'row' }, r),
          h('td', { class: 'cat' }, first ? c.name : '', first && writable ? h('button', { type: 'button', class: 'add-row', title: 'Rand nou in ' + c.name,
            onclick: function (ev) { ev.stopPropagation(); open({ cat: c.index, row: 0, fresh: true })(); } }, '+ rand') : null),
          h('td', { class: 'ce' }, l ? l.label : hint ? h('span', { class: 'hint' }, hint) : '', l && l.comment ? h('span', { class: 'cmt', title: l.comment }, ' 💬') : null),
          cell(l ? num(l.valoare) : '', 'n' + (l && l.formula ? ' has-f' : ''), l && l.formula ? '=' + l.formula : null),
          cell(l && l.yn !== null ? l.yn : '', 'n'),
          cell(l ? num(l.cheltuit) : '', 'n' + (l && l.missingSpent ? ' miss' : '')),
          cell(first ? num(m.byCategory[c.index].cheltuit) : '', 'n tcat')));
        if (isOpen) rows.push(paymentEditor(m, c, l ? { line: l } : { merchant: hint }));
        if (first && ed && ed.fresh && ed.cat === c.index) rows.push(paymentEditor(m, c, { fresh: true }));
      }
    });
    rows.push(h('tr', { class: 'total' }, h('th', { class: 'rownum', scope: 'row' }, meta.totalRow), cell('TOTAL', 'cat'), cell('estimat', 'ce'),
      cell(f2(m.estimat), 'n'), cell(''), cell(f2(m.cheltuit), 'n'), cell('')));
    m.accounts.forEach(function (a) {
      rows.push(h('tr', { class: 'acc' }, h('th', { class: 'rownum', scope: 'row' }, a.row), cell('', 'cat'), cell(a.label, 'ce'),
        cell(num(a.start), 'n' + (a.formula ? ' has-f' : ''), a.formula ? '=' + a.formula : null), cell(''), cell(num(a.real), 'n'), cell('')));
    });
    function extra(label, v1, v2, v3) {
      if (v1 === null && v2 === null && v3 === null) return;
      rows.push(h('tr', { class: 'acc sum' }, h('th', { class: 'rownum', scope: 'row' }, ''), cell('', 'cat'), cell(label, 'ce'),
        cell(v1 === null ? '' : v1, 'n'), cell(v2 === null ? '' : v2, 'n'), cell(v3 === null ? '' : v3, 'n'), cell('')));
    }
    var rc = m.recon, opt = function (v) { return v === null || v === undefined ? null : f2(v); };
    extra('ar tre sa fie / ar ramane', opt(rc.arTrebui), opt(rc.arRamane), rc.arTrebui === null ? null : f2(rc.arTrebui - m.cheltuit));
    extra('sunt', null, null, opt(rc.sunt));
    extra('EUR / nu sunt', rc.curs === null ? null : rc.curs.toFixed(4), null, opt(rc.nuSunt));
    extra('Casa EUR', opt(rc.cashEur), null, null);
    extra('in this mth', opt(rc.savedEur), null, null);
    extra('t E', opt(rc.netWorthEur), null, null);

    return h('div', { class: 'card' },
      h('div', { class: 'row' },
        h('h2', { style: 'margin:0' }, m.label + ', ca in foaia de calcul'),
        h('label', null, h('input', { type: 'checkbox', checked: state.legacyCompact, onchange: function (ev) { state.legacyCompact = ev.target.checked; render(); } }), ' ascunde randurile goale')),
      h('p', { class: 'muted' }, isWallet(d)
        ? 'Fiecare rand strange platile aceluiasi comerciant din luna. Atinge un rand ca sa-i vezi platile, sa le corectezi sau sa adaugi una; un rand gol cu nume gri este al unui comerciant din alte luni si se completeaza la fel; „+ rand” adauga un comerciant nou in categorie. ' +
          'Ce scrii aici ajunge in portofel ca o cheltuiala obisnuita. Datorii si zona de solduri de sub TOTAL sunt doar de citit. Randurile sunt renumerotate fata de fisier.'
        : 'Numerele din stanga sunt randurile din fisier, literele de sus coloanele lunii. Tine cursorul pe o suma subliniata ca sa vezi formula; 💬 = comentariu. Doar citire.'),
      h('div', { class: 'scroll' }, h('table', { class: 'legacy' },
        h('thead', null,
          h('tr', { class: 'letters' }, h('th', null, ''), h('th', null, 'A'), h('th', null, colName('ce')), h('th', null, colName('valoare')), h('th', null, colName('yn')), h('th', null, colName('cheltuit')), h('th', null, colName('tcat'))),
          h('tr', null, h('th', { class: 'rownum' }, meta.headerRow), h('th', null, 'categ'), h('th', null, 'ce'), h('th', { class: 'n' }, 'valoare'), h('th', { class: 'n' }, 'yn'), h('th', { class: 'n' }, 'cheltuit'), h('th', { class: 'n' }, 't/cat'))),
        h('tbody', null, rows))));
  }

  // Drumul din „Detaliu luna” spre „Grafice”, cu filtrul pus pe luna aceea.
  function openMonthCharts(m) { state.chartYear = m.key.slice(0, 4); state.chartMonth = m.key.slice(5); state.tab = 'grafice'; render(); window.scrollTo(0, 0); }

  // Veniturile lunii, unul cate unul, cu totalul lor (si cel neincasat, cand foaia are venituri asteptate).
  function monthIncomeCard(d, m) {
    var list = m.incomes || [], wallet = isWallet(d);
    var notReceived = list.filter(function (i) { return !i.received; });
    // in portofel: ziua, de unde (categoria, de la cine), contul; din foaie: randul de sold la care s-a adunat venitul
    var cols = wallet
      ? [{ t: 'Ziua', n: 1, cell: function (i) { return td(i.day || '', 'n'); } },
        { t: 'De unde', cell: function (i) { return h('td', null, [i.category, i.merchant].filter(Boolean).join(' · ') || '-', i.note ? h('div', { class: 'muted' }, i.note) : null); } },
        { t: 'Cont', cell: function (i) { return td(i.account); } }]
      : [{ t: 'Randul din foaie', cell: function (i) { return td(i.account + (i.source === 'chirie' && !/chirie/i.test(i.account) ? ' (chirie)' : '')); } }];
    cols.push({ t: 'Suma', n: 1, sum: true, cell: function (i) { return td(f2(i.amount), 'n'); } });
    if (notReceived.length) cols.push({ t: '', cell: function (i) { return td(i.received ? '' : 'neincasat'); } });
    var footRow = function (label, value) {
      return h('tr', null, cols.map(function (c, k) { return k === 0 ? td(label) : c.sum ? td(f2(value), 'n') : td(''); }));
    };
    return h('div', { class: 'card' },
      h('h2', null, 'Veniturile lunii'),
      list.length ? table(cols, list.map(function (i) { return h('tr', null, cols.map(function (c) { return c.cell(i); })); }),
        [footRow('Total incasat', m.incomeReceived), notReceived.length ? footRow('Neincasat', sum(notReceived, function (i) { return i.amount; })) : null])
        : h('p', { class: 'muted' }, 'Niciun venit in ' + m.label + '.'),
      h('p', { class: 'row', style: 'margin-top:12px' },
        h('button', { type: 'button', onclick: function () { openMonthCharts(m); } }, 'Graficele lunii ' + m.label),
        h('button', { type: 'button', onclick: function () { state.incomeYear = m.key.slice(0, 4); state.tab = 'venituri'; render(); window.scrollTo(0, 0); } }, 'Veniturile pe ani')));
  }

  VIEWS.luna = function (d) {
    var m = d.months[state.month];
    var lines = d.lines.filter(function (l) { return l.month === m.index; });
    var picker = h('div', { class: 'row' },
      h('button', { type: 'button', disabled: m.index === 0, 'aria-label': 'Luna anterioara', onclick: function () { state.month--; render(); } }, '‹'),
      h('select', { 'aria-label': 'Luna', onchange: function (ev) { state.month = parseInt(ev.target.value, 10); render(); } },
        d.months.map(function (x) { return h('option', { value: x.index, selected: x.index === m.index }, x.label); })),
      h('button', { type: 'button', disabled: m.index === d.months.length - 1, 'aria-label': 'Luna urmatoare', onclick: function () { state.month++; render(); } }, '›'),
      h('button', { type: 'button', onclick: function () { openMonthCharts(m); } }, 'Graficele lunii'));
    var out = [h('div', { class: 'card' }, picker,
      h('div', { class: 'tiles', style: 'margin-top:12px' },
        tile('Estimat', f0(m.estimat) + ' lei', isWallet(d) ? 'portofelul nu tine estimari; este egal cu ce s-a cheltuit' : m.checkOk ? 'egal cu totalul din fisier' : 'difera de fisier: ' + f2(m.fileEstimat)),
        tile('Cheltuit', f0(m.cheltuit) + ' lei', 'din care transferuri ' + f0(m.cheltuit - m.cheltuitFaraTransferuri)),
        tile('Venituri incasate', f0(m.incomeReceived) + ' lei', m.incomeExpected !== m.incomeReceived ? 'asteptate ' + f0(m.incomeExpected) : null),
        tile('Ar ramane', f0(m.recon.arRamane) + ' lei', 'sold real ' + f0(m.recon.sunt) + (m.recon.nuSunt !== null ? ', diferenta ' + f0(m.recon.nuSunt) : ''))))];

    out[0].insertBefore(h('div', { class: 'tabs', style: 'margin:0 0 12px' },
      [['', 'Pe categorii'], ['excel', 'Ca in Excel']].map(function (v) {
        return h('button', { type: 'button', 'aria-pressed': state.monthView === v[0] ? 'true' : 'false', 'aria-selected': state.monthView === v[0] ? 'true' : 'false',
          onclick: function () { state.monthView = v[0]; render(); } }, v[1]);
      })), out[0].firstChild);
    if (state.monthView === 'excel') { out.push(legacyMonth(d, m), monthIncomeCard(d, m)); return out; }
    d.categories.forEach(function (c) {
      var ls = lines.filter(function (l) { return l.category === c.index && (l.valoare !== 0 || l.cheltuit !== 0); });
      if (!ls.length) return;
      out.push(h('div', { class: 'card' },
        h('h2', null, c.name + (c.transfer ? ' (transferuri / imprumuturi)' : '')),
        table([{ t: 'Eticheta' }, { t: 'Valoare', n: 1 }, { t: 'Platit' }, { t: 'Cheltuit', n: 1 }, { t: 'Termeni' }, { t: 'Celula' }],
          ls.map(function (l) {
            return h('tr', null,
              h('td', null, l.label || h('span', { class: 'muted' }, '(fara eticheta)'), l.comment ? h('div', { class: 'muted' }, '💬 ' + l.comment) : null),
              td(f2(l.valoare), 'n'), td(l.yn === null ? '-' : l.yn === 1 ? 'da' : l.yn === 0 ? 'nu' : Math.round(l.yn * 100) + '%'),
              td(f2(l.cheltuit), 'n'), h('td', null, termChips(l)), h('td', { class: 'ref' }, l.ref));
          }),
          h('tr', null, td('Total'), td(f2(m.byCategory[c.index].estimat), 'n'), td(''), td(f2(m.byCategory[c.index].cheltuit), 'n'), td(''), td('')))));
    });

    if (m.accounts.length) {
      out.push(h('div', { class: 'card' },
        h('h2', null, 'Conturi si venituri'),
        h('p', { class: 'muted' }, '„La inceput” = soldul lunii trecute plus veniturile lunii; „Real” = soldul constatat la sfarsitul lunii.'),
        table([{ t: 'Cont' }, { t: 'La inceput', n: 1 }, { t: 'Real', n: 1 }, { t: 'Venituri detectate' }, { t: 'Celula' }],
          m.accounts.map(function (a) {
            return h('tr', null, td(a.label + (a.kind === 'creanta' ? ' (creanta)' : a.kind === 'chirie' ? ' (venit)' : '')), td(f2(a.start), 'n'), td(f2(a.real), 'n'),
              h('td', null, h('div', { class: 'chips' }, a.incomes.map(function (i) {
                return h('span', { class: 'chip' + (i.received ? '' : ' g1') }, f2(i.amount) + (i.received ? '' : ' neincasat'));
              }))), h('td', { class: 'ref' }, a.ref));
          }))));
    }
    out.push(monthIncomeCard(d, m));
    return out;
  };

  // ---------- situatii pe o singura marime (un comerciant, veniturile): pe ani, pe luni fata de anul dinainte, luna de luna ----------
  var nf0p = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
  function change(now, before) {
    if (!before) return now ? 'nou' : '-';
    var p = (now - before) / before * 100;
    return (p > 0 ? '+' : p < 0 ? '−' : '') + nf0p.format(Math.abs(p)) + '%';
  }
  function signed(v) { return (v > 0 ? '+' : v < 0 ? '−' : '') + f0(Math.abs(v)); }
  // lunile pana la ultima cu cheltuieli sau venituri (fara lunile goale de la sfarsit)
  function liveMonths(d) {
    var last = -1;
    d.months.forEach(function (m) { if (m.cheltuit !== 0 || m.incomeReceived) last = m.index; });
    return d.months.filter(function (m) { return m.index <= last; });
  }
  function yearsOf(months) {
    var ys = [];
    months.forEach(function (m) { var y = m.key.slice(0, 4); if (ys.indexOf(y) < 0) ys.push(y); });
    return ys;
  }
  function monthIn(live, y, j) { return live.filter(function (m) { return m.key === y + '-' + ('0' + (j + 1)).slice(-2); })[0] || null; }

  // Un an fata de cel dinainte, doar pe lunile pe care le au amandoi (un an inceput sau primul an, pornit din mijloc,
  // nu se compara cu un an intreg). Intoarce null daca anul dinainte lipseste; altfel { text: '+5% (+120)', label }.
  function vsPrevYear(live, y, value) {
    var prev = String(+y - 1), mo = function (m) { return +m.key.slice(5); };
    var a = live.filter(function (m) { return m.key.slice(0, 4) === y; }), b = live.filter(function (m) { return m.key.slice(0, 4) === prev; });
    if (!a.length || !b.length) return null;
    var inB = {};
    b.forEach(function (m) { inB[mo(m)] = true; });
    var both = a.filter(function (m) { return inB[mo(m)]; }), common = {};
    both.forEach(function (m) { common[mo(m)] = true; });
    if (!both.length) return null;
    var now = sum(both, value), before = sum(b.filter(function (m) { return common[mo(m)]; }), value);
    var whole = both.length === 12;
    return { text: change(now, before) + ' (' + signed(now - before) + ')',
      label: whole ? 'fata de ' + prev : 'fata de aceleasi luni din ' + prev + ' (' + MONTHS_SHORT[mo(both[0]) - 1] + '–' + MONTHS_SHORT[mo(both[both.length - 1]) - 1] + ')' };
  }

  // nota de sub tabelul pe ani, doar cand vreun an se compara pe o parte din luni
  function partialNote(live, years, value) {
    var any = years.some(function (y) { var c = vsPrevYear(live, y, value); return c && c.label.indexOf('aceleasi') >= 0; });
    return any ? h('p', { class: 'muted' }, '* anul nu e intreg (sau anul dinainte nu e): se compara doar lunile pe care le au amandoi.') : null;
  }

  // Lunile anului ales, alaturi de aceleasi luni din anul dinainte, si diferenta dintre ele.
  // o = { name, live, value(m), years, year, onYear(y), more: {name, color}, less: {name, color}, moreText }
  function monthsVsPrev(o) {
    var C = B.charts, year = o.year, prev = String(+year - 1), hasPrev = o.years.indexOf(prev) >= 0;
    var at = function (y) { return MONTHS_SHORT.map(function (_, j) { var m = monthIn(o.live, y, j); return m ? o.value(m) || 0 : null; }); };
    var cur = at(year), old = at(prev);
    var diff = MONTHS_SHORT.map(function (_, j) { return cur[j] === null || old[j] === null ? null : cur[j] - old[j]; });
    var series = [{ name: year, color: C.COLORS[0], values: cur }]; // null = luna lipseste (fara coloana)
    if (hasPrev) series.push({ name: prev, color: C.COLORS[1], values: old });
    return chartCard('Pe luni, ' + year + (hasPrev ? ' fata de ' + prev : ''), 'Atinge o luna pentru detaliile ei.',
      h('div', { class: 'filters' }, h('label', null, 'Anul', h('select', { 'aria-label': 'Anul aratat pe luni', onchange: function (ev) { o.onYear(ev.target.value); } },
        o.years.slice().reverse().map(function (y) { return h('option', { value: y, selected: y === year }, y); })))),
      series.length > 1 ? C.legend(series) : null,
      C.columns({ title: o.name + ', pe luni, ' + year, labels: MONTHS_SHORT, series: series, mode: 'grouped', unit: 'lei',
        tipTitle: function (j) { return MONTHS_SHORT[j] + ' ' + year; },
        onClick: function (j) { var m = monthIn(o.live, year, j); if (m) openMonth(m.index); } }),
      hasPrev ? [
        h('h3', null, 'Cat s-a schimbat fata de ' + prev),
        h('p', { class: 'muted' }, 'Fiecare luna din ' + year + ' minus aceeasi luna din ' + prev + '. ' + o.moreText),
        C.legend([o.more, o.less]),
        C.columns({ title: o.name + ', diferenta ' + year + ' fata de ' + prev, labels: MONTHS_SHORT, mode: 'grouped', unit: 'lei', height: 180,
          series: [{ name: 'Diferenta', values: diff, colorOf: function (v) { return v > 0 ? o.more.color : o.less.color; } }],
          tipTitle: function (j) { return MONTHS_SHORT[j] + ' ' + year + ' fata de ' + prev; } })] : null,
      C.tableView(['Luna', year].concat(hasPrev ? [prev, 'Diferenta', 'Schimbare'] : []), MONTHS_SHORT.map(function (mn, j) {
        var row = [mn, cur[j] === null ? '-' : cur[j]];
        if (hasPrev) row.push(old[j] === null ? '-' : old[j], diff[j] === null ? '-' : signed(diff[j]), cur[j] === null || old[j] === null ? '-' : change(cur[j], old[j]));
        return row;
      })));
  }

  // Luna de luna pe toata perioada, cu media ultimelor 12 luni (tendinta, peste lunile mai bune sau mai slabe).
  // o = { name, live, value(m), extra (noduri puse dupa grafic) }
  function trendCard(o) {
    var C = B.charts, live = o.live;
    var monthly = live.map(function (m) { return o.value(m) || 0; });
    var rolling = monthly.map(function (_, i) {
      if (i < 11) return null;
      var s = 0; for (var k = i - 11; k <= i; k++) s += monthly[k];
      return s / 12;
    });
    var januaries = [];
    live.forEach(function (m, i) { if (i === 0 || m.key.slice(5) === '01') januaries.push(i); });
    if (januaries.length > 1 && januaries[1] - januaries[0] < 4) januaries.shift();
    var series = [{ name: 'pe luna', color: C.COLORS[0], values: monthly }];
    if (rolling.some(function (v) { return v !== null; })) series.push({ name: 'media ultimelor 12 luni', color: C.COLORS[1], values: rolling });
    return chartCard('Luna de luna, toata perioada', 'Linia a doua este media ultimelor 12 luni: urca sau coboara cand se schimba obiceiul, nu doar o luna.',
      series.length > 1 ? C.legend(series) : null,
      C.lines({ title: o.name + ', luna de luna', labels: live.map(function (m) { return m.key.slice(0, 4); }), ticks: januaries, series: series, unit: 'lei',
        tipTitle: function (i) { return live[i].label; }, onClick: function (i) { openMonth(live[i].index); } }),
      o.extra || null);
  }

  // platile dintr-un rand: termenii fara bacsis (in portofel, un rand strange platile unui comerciant din luna)
  function payments(l) {
    if (l.terms && l.terms.length) return l.terms.filter(function (t) { return !t.tip && t.value !== 0; }).length || 1;
    return l.cheltuit ? 1 : 0;
  }

  // ---------- un singur comerciant ----------
  function merchantView(d, name) {
    var C = B.charts, live = liveMonths(d), years = yearsOf(live);
    var per = {}, count = {}, tips = {}, cats = {};
    d.lines.forEach(function (l) {
      if (l.merchant !== name || d.categories[l.category].transfer || l.cheltuit === 0) return;
      per[l.month] = (per[l.month] || 0) + l.cheltuit;
      count[l.month] = (count[l.month] || 0) + payments(l);
      tips[l.month] = (tips[l.month] || 0) + (l.tip || 0);
      cats[l.category] = (cats[l.category] || 0) + l.cheltuit;
    });
    var value = function (m) { return per[m.index] || 0; };
    var used = live.filter(function (m) { return per[m.index]; });
    var total = sum(used, value), nPay = sum(used, function (m) { return count[m.index]; });
    var tipTotal = sum(used, function (m) { return tips[m.index]; });
    var inYear = function (y) { return live.filter(function (m) { return m.key.slice(0, 4) === y; }); };
    var yearVals = years.map(function (y) { return sum(inYear(y), value); });
    var withData = years.filter(function (y, i) { return yearVals[i]; });
    if (withData.indexOf(state.merchantYear) < 0) state.merchantYear = withData[withData.length - 1] || years[years.length - 1];
    var year = state.merchantYear, yi = years.indexOf(year);
    var pickYear = function (y) { state.merchantYear = y; render(); };
    var catText = Object.keys(cats).sort(function (a, b) { return cats[b] - cats[a]; }).map(function (c) { return d.categories[c].name + ' ' + f0(cats[c]) + ' lei'; }).join(', ');

    return [
      h('div', { class: 'card' },
        h('p', null, h('button', { type: 'button', onclick: function () { state.merchant = ''; render(); window.scrollTo(0, 0); } }, '‹ Toti comerciantii')),
        h('h2', null, name),
        h('p', { class: 'muted' }, catText ? 'Categorii: ' + catText + '. ' : '', 'Sume in lei, fara transferuri.'),
        h('div', { class: 'tiles' },
          tile('Total', f0(total) + ' lei', used.length + (used.length === 1 ? ' luna' : ' luni') + ' cu plati, ' + nPay + (nPay === 1 ? ' plata' : ' plati')),
          tile('Medie pe luna', f0(used.length ? total / used.length : 0) + ' lei', 'pe lunile cu plati'),
          tile('Anul ' + year, f0(yearVals[yi]) + ' lei', vsPrevYear(live, year, value) ? vsPrevYear(live, year, value).text + ' lei, ' + vsPrevYear(live, year, value).label : 'primul an cu date'),
          tipTotal ? tile('Bacsis', f0(tipTotal) + ' lei', total ? C.pct(tipTotal, total) + ' din total' : null) : null)),

      chartCard('Pe ani', 'Atinge un an ca sa-l vezi pe luni, mai jos.',
        C.columns({ title: name + ', pe ani', labels: years, series: [{ name: name, color: C.COLORS[0], values: yearVals }], mode: 'grouped', unit: 'lei',
          tipTitle: function (i) { return 'anul ' + years[i]; }, onClick: function (i) { pickYear(years[i]); } }),
        table([{ t: 'An' }, { t: 'Total', n: 1 }, { t: 'Fata de anul dinainte', n: 1 }, { t: 'Luni cu plati', n: 1 }, { t: 'Plati', n: 1 }, { t: 'Medie / luna cu plati', n: 1 }],
          years.map(function (y, i) {
            var ms = inYear(y).filter(function (m) { return per[m.index]; }), n = sum(ms, function (m) { return count[m.index]; });
            return h('tr', { class: 'click' + (y === year ? ' current' : ''), onclick: function () { pickYear(y); } },
              td(y), td(f0(yearVals[i]), 'n'), td(vsPrevYear(live, y, value) ? h('span', { title: vsPrevYear(live, y, value).label }, vsPrevYear(live, y, value).text + (vsPrevYear(live, y, value).label.indexOf('aceleasi') >= 0 ? ' *' : '')) : '-', 'n'),
              td(ms.length, 'n'), td(n, 'n'), td(f0(ms.length ? yearVals[i] / ms.length : 0), 'n'));
          })),
        partialNote(live, years, value)),

      monthsVsPrev({ name: name, live: live, value: value, years: years, year: year, onYear: pickYear,
        more: { name: 'mai mult', color: C.COLORS[7] }, less: { name: 'mai putin', color: C.COLORS[0] },
        moreText: 'In sus: s-a cheltuit mai mult; in jos: mai putin.' }),

      trendCard({ name: name, live: live, value: value, extra: [
        h('h3', null, 'Lunile cu plati'),
        table([{ t: 'Luna' }, { t: 'Suma', n: 1 }, { t: 'Plati', n: 1 }, { t: 'Fata de aceeasi luna, anul dinainte', n: 1 }],
          used.slice().reverse().map(function (m) {
            var before = monthIn(live, String(+m.key.slice(0, 4) - 1), +m.key.slice(5) - 1), b = before ? value(before) : null;
            return h('tr', { class: 'click', onclick: function () { openMonth(m.index); } },
              td(m.label), td(f2(per[m.index]), 'n'), td(count[m.index], 'n'), td(b === null ? '-' : change(per[m.index], b) + ' (' + signed(per[m.index] - b) + ')', 'n'));
          }))] })
    ];
  }

  function openMerchant(name) { state.merchant = name; state.merchantYear = ''; state.tab = 'comercianti'; render(); window.scrollTo(0, 0); }

  VIEWS.comercianti = function (d) {
    if (state.merchant && d.merchants.some(function (x) { return x.name === state.merchant; })) return merchantView(d, state.merchant);
    state.merchant = '';
    var body = h('div');
    function draw() {
      var q = state.merchantFilter.toLowerCase();
      var list = d.merchants.filter(function (x) { return !q || x.name.indexOf(q) >= 0; });
      var max = Math.max.apply(null, list.map(function (x) { return x.total; }).concat([1]));
      body.textContent = '';
      body.appendChild(table([{ t: 'Comerciant' }, { t: 'Categorie' }, { t: 'Total', n: 1 }, { t: '' }, { t: 'Luni', n: 1 }, { t: 'Medie / luna', n: 1 }, { t: 'Bacsis', n: 1 }],
        list.slice(0, 300).map(function (x) {
          return h('tr', { class: 'click', onclick: function () { openMerchant(x.name); } },
            h('td', null, h('button', { type: 'button', class: 'link', 'aria-label': 'Situatia comerciantului ' + x.name }, x.name)), td(d.categories[x.category].name), td(f0(x.total), 'n'),
            h('td', { class: 'bar-cell' }, h('div', { class: 'bar', style: 'width:' + Math.max(0, x.total / max * 100).toFixed(1) + '%' })),
            td(x.months, 'n'), td(f0(x.total / x.months), 'n'), td(x.tips ? f0(x.tips) : '', 'n'));
        })));
      if (list.length > 300) body.appendChild(h('p', { class: 'muted' }, 'Afisate primele 300 din ' + list.length + '.'));
    }
    draw();
    return h('div', { class: 'card' },
      h('h2', null, 'Comercianti (' + d.merchants.length + ')'),
      h('p', { class: 'muted' }, 'Comerciantul este primul cuvant din eticheta liniei; sume in lei, fara transferuri. Atinge un comerciant ca sa-i vezi situatia pe ani si pe luni, cu grafice.'),
      h('div', { class: 'row' },
        h('input', { type: 'search', placeholder: 'Cauta comerciant', 'aria-label': 'Cauta comerciant', value: state.merchantFilter,
          oninput: function (ev) { state.merchantFilter = ev.target.value; draw(); } }),
        state.wb ? [h('label', { for: 'tip' }, 'Prag bacsis (lei)'),
        h('input', { type: 'number', id: 'tip', min: 0, max: 100, step: 1, value: state.tipThreshold, style: 'width:80px',
          onchange: function (ev) {
            var v = parseFloat(ev.target.value);
            if (isNaN(v) || v < 0) return;
            state.tipThreshold = v; state.data = B.chelt.analyze(state.wb, { tipThreshold: v }); render();
          } })] : null),
      body);
  };

  // De unde vine un venit, pentru grafice: in portofel categoria lui; din foaie, randul (contul) la care s-a adunat.
  function incomeSource(i) { return i.category || (i.source === 'chirie' ? 'chirie' : i.account) || 'venit'; }

  VIEWS.venituri = function (d) {
    var C = B.charts, live = liveMonths(d), years = yearsOf(live), wallet = isWallet(d);
    var rows = d.months.map(function (m) {
      var diff = m.incomeReceived - m.cheltuitFaraTransferuri;
      return h('tr', { class: 'click', onclick: function () { openMonth(m.index); } },
        td(m.label), td(f0(m.incomeReceived), 'n'), td(m.incomeExpected !== m.incomeReceived ? f0(m.incomeExpected - m.incomeReceived) : '', 'n'),
        td(f0(m.cheltuitFaraTransferuri), 'n'), td(f0(diff), 'n'), td(f0(m.recon.arTrebui), 'n'), td(f0(m.recon.sunt), 'n'),
        td(f0(m.recon.nuSunt), 'n'), td(m.recon.curs === null ? '-' : m.recon.curs.toFixed(4), 'n'));
    });
    var tableCard = h('div', { class: 'card' },
      h('h2', null, 'Venituri si solduri pe luna'),
      h('p', { class: 'muted' }, (wallet ? 'Veniturile sunt miscarile de venit din portofel (conturile in lei). '
        : 'Veniturile sunt deduse din formulele soldurilor (termenii adunati la soldul lunii trecute) si din randul de chirie. ') +
        '„Diferenta” = ce ar trebui sa fie dupa cheltuieli minus soldul real.'),
      table([{ t: 'Luna' }, { t: 'Incasat', n: 1 }, { t: 'Neincasat', n: 1 }, { t: 'Cheltuit', n: 1 }, { t: 'Incasat - cheltuit', n: 1 },
        { t: 'Ar trebui sa fie', n: 1 }, { t: 'Sold real', n: 1 }, { t: 'Diferenta', n: 1 }, { t: 'Curs EUR', n: 1 }], rows));
    if (!live.length || !live.some(function (m) { return m.incomeReceived; })) return tableCard;

    // sursele, cu culoarea dupa totalul pe toata perioada (nu se schimba cu anul ales); peste 7, „Altele”
    var bySource = {};
    live.forEach(function (m) {
      (m.incomes || []).forEach(function (i) {
        if (!i.received) return;
        var k = incomeSource(i), s = bySource[k] || (bySource[k] = { name: k, total: 0, months: {} });
        s.total += i.amount; s.months[m.index] = (s.months[m.index] || 0) + i.amount;
      });
    });
    var sources = Object.keys(bySource).map(function (k) { return bySource[k]; }).sort(function (a, b) { return b.total - a.total; });
    var main = sources.slice(0, 7), rest = sources.slice(7);
    main.forEach(function (s, i) { s.color = C.COLORS[i]; });
    var srcVal = function (s, months) { return sum(months, function (m) { return s.months[m.index]; }); };
    function stack(groups) {
      var out = main.map(function (s) { return { name: s.name, color: s.color, values: groups.map(function (g) { return Math.max(0, srcVal(s, g)); }) }; });
      if (rest.length) out.push({ name: 'Altele', color: C.OTHER, values: groups.map(function (g) { return sum(rest, function (s) { return Math.max(0, srcVal(s, g)); }); }) });
      return out.filter(function (x) { return x.values.some(function (v) { return v > 0; }); });
    }

    var value = function (m) { return m.incomeReceived; };
    var inYear = function (y) { return live.filter(function (m) { return m.key.slice(0, 4) === y; }); };
    var yearVals = years.map(function (y) { return sum(inYear(y), value); });
    var withData = years.filter(function (y, i) { return yearVals[i]; });
    if (withData.indexOf(state.incomeYear) < 0) state.incomeYear = withData[withData.length - 1] || years[years.length - 1];
    var year = state.incomeYear, yi = years.indexOf(year);
    var pickYear = function (y) { state.incomeYear = y; render(); };
    var yearMonths = inYear(year), withIncome = live.filter(function (m) { return m.incomeReceived; });
    var total = sum(live, value);
    var yearSeries = stack(years.map(inYear)), monthSeries = stack(yearMonths.map(function (m) { return [m]; }));
    var srcTable = function (first, labels, series) {
      return C.tableView([first].concat(series.map(function (x) { return x.name; })).concat(['Total']), labels.map(function (l, i) {
        return [l].concat(series.map(function (x) { return x.values[i] || 0; })).concat([sum(series, function (x) { return x.values[i]; })]);
      }));
    };

    return [
      h('div', { class: 'card' },
        h('h2', null, 'Venituri'),
        h('div', { class: 'tiles' },
          tile('Total incasat', f0(total) + ' lei', 'toata perioada, ' + withIncome.length + ' luni cu venituri'),
          tile('Medie pe luna', f0(withIncome.length ? total / withIncome.length : 0) + ' lei', 'pe lunile cu venituri'),
          tile('Anul ' + year, f0(yearVals[yi]) + ' lei', vsPrevYear(live, year, value) ? vsPrevYear(live, year, value).text + ' lei, ' + vsPrevYear(live, year, value).label : 'primul an cu date'),
          tile('Surse', String(sources.length), main.slice(0, 3).map(function (s) { return s.name; }).join(', ') + (sources.length > 3 ? '…' : '')))),

      chartCard('Pe ani, pe surse', (wallet ? 'Sursa este categoria venitului. ' : 'Sursa este randul din foaie la care s-a adunat venitul. ') + 'Atinge un an ca sa-l vezi pe luni.',
        C.legend(yearSeries),
        C.columns({ title: 'Venituri pe ani, pe surse', labels: years, series: yearSeries, mode: 'stacked', unit: 'lei',
          tipTitle: function (i) { return 'anul ' + years[i]; }, onClick: function (i) { pickYear(years[i]); } }),
        table([{ t: 'An' }, { t: 'Incasat', n: 1 }, { t: 'Fata de anul dinainte', n: 1 }, { t: 'Medie / luna', n: 1 }],
          years.map(function (y, i) {
            var ms = inYear(y).filter(function (m) { return m.incomeReceived; });
            return h('tr', { class: 'click' + (y === year ? ' current' : ''), onclick: function () { pickYear(y); } },
              td(y), td(f0(yearVals[i]), 'n'), td(vsPrevYear(live, y, value) ? h('span', { title: vsPrevYear(live, y, value).label }, vsPrevYear(live, y, value).text + (vsPrevYear(live, y, value).label.indexOf('aceleasi') >= 0 ? ' *' : '')) : '-', 'n'),
              td(f0(ms.length ? yearVals[i] / ms.length : 0), 'n'));
          })),
        partialNote(live, years, value),
        srcTable('An', years, yearSeries)),

      chartCard('Pe luni, ' + year + ', pe surse', 'Aceleasi culori ca mai sus. Atinge o luna pentru detaliile ei.',
        C.legend(monthSeries),
        C.columns({ title: 'Venituri pe luni, ' + year + ', pe surse', labels: yearMonths.map(function (m) { return m.label.slice(0, 3); }), series: monthSeries, mode: 'stacked', unit: 'lei',
          tipTitle: function (i) { return yearMonths[i].label; }, onClick: function (i) { openMonth(yearMonths[i].index); } }),
        srcTable('Luna', yearMonths.map(function (m) { return m.label; }), monthSeries)),

      monthsVsPrev({ name: 'Venituri', live: live, value: value, years: years, year: year, onYear: pickYear,
        more: { name: 'mai mult', color: C.COLORS[0] }, less: { name: 'mai putin', color: C.COLORS[7] },
        moreText: 'In sus: a intrat mai mult; in jos: mai putin.' }),

      trendCard({ name: 'Venituri', live: live, value: value }),
      tableCard
    ];
  };

  // ---------- grafice ----------
  var MONTHS_SHORT = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
  var PLATFORM_ALIAS = { glov: 'glovo', fresh: 'freshful' };

  function chartCard(title, sub) {
    return h('div', { class: 'card' }, h('h2', null, title), sub ? h('p', { class: 'muted' }, sub) : null, Array.prototype.slice.call(arguments, 2));
  }

  // Soldurile gasite ale unei luni care nu vine din foaie: din extras unde se poate, restul scrise sau corectate aici.
  // values: { account_id: text, '#curs': text }; un camp gol sterge soldul scris de mana (ramane cel din extras, daca exista).
  async function saveFound(m, values) {
    if (state.busy) return;
    var todo = [], bad = null;
    foundRows(m).forEach(function (f) {
      var t = String(values[f.account_id] || '').trim(), v = t === '' ? null : f.isRate ? parseRate(t) : parseAmount(t);
      if (t !== '' && v === null) { bad = bad || (f.isRate ? 'Cursul EUR nu este un numar potrivit (exemplu: 4,9755).' : 'Soldul pentru „' + f.name + '” nu este un numar (exemplu: 1250,40).'); return; }
      if (v === (f.manual ? f.manual.amount : null)) return;
      todo.push({ f: f, v: v });
    });
    if (bad) { state.foundMsg = bad; return false; }
    if (!todo.length) { state.foundMsg = 'Nimic de salvat.'; return false; }
    state.busy = true;
    var raw = state.wallet.raw, failed = null, done = 0;
    for (var i = 0; i < todo.length && !failed; i++) {
      var f = todo[i].f, v = todo[i].v, res, what = f.isRate ? { kind: 'eur_rate', label: null, account_id: null } : { kind: 'account', label: f.name, account_id: f.account_id };
      if (v === null) res = await walletDb.from('balance_snapshots').delete().eq('id', f.manual.id).select('id');
      else if (f.manual) res = await walletDb.from('balance_snapshots').update({ amount: v }).eq('id', f.manual.id).select('id');
      else res = await walletDb.from('balance_snapshots').insert(Object.assign({ wallet_id: state.wallet.id, month: m.key + '-01', amount: v, source: 'manual' }, what)).select('id');
      if (res.error || !res.data || !res.data.length) { failed = res.error ? res.error.message : 'baza nu a primit modificarea'; break; }
      if (v === null) raw.snapshots = raw.snapshots.filter(function (s) { return s.id !== f.manual.id; });
      else if (f.manual) raw.snapshots.forEach(function (s) { if (s.id === f.manual.id) s.amount = v; });
      else raw.snapshots.push(Object.assign({ id: res.data[0].id, month: m.key + '-01', amount: v, expected: null, sort_order: 0, import_ref: null }, what));
      done++;
    }
    state.busy = false;
    state.foundMsg = failed ? 'Nu s-au salvat toate soldurile (' + done + ' din ' + todo.length + '): ' + failed : 'Soldurile au fost salvate.';
    return true;
  }
  function parseRate(text) {
    var t = String(text).trim().replace(',', '.'), v = /^\d+(\.\d{1,4})?$/.test(t) ? parseFloat(t) : 0;
    return v > 0 ? v : null;
  }
  function rateText(fx) { return 'cursul ' + String(fx.rate).replace('.', ',') + ' din ' + B.chelt.monthLabel(fx.from); }
  // Randurile de completat: conturile in lei, cele in EUR si, daca sunt conturi in EUR, cursul lunii.
  function foundRows(m) {
    return m.found.concat(m.foundEur, m.foundEur.length ? [{ account_id: '#curs', isRate: true, name: 'Cursul EUR', manual: m.rate.manual, bank: null, value: m.rate.value }] : []);
  }
  function foundCard(m) {
    var inputs = {}, have = m.found.filter(function (f) { return f.value !== null; }).length, msg = h('p', { class: 'muted', role: 'status' }, state.foundMsg || '');
    state.foundMsg = '';
    async function save() {
      var values = {};
      Object.keys(inputs).forEach(function (k) { values[k] = inputs[k].value; });
      msg.textContent = 'Salvez...';
      if (await saveFound(m, values)) rebuildWallet(); else { msg.textContent = state.foundMsg || ''; state.foundMsg = ''; }
    }
    return h('div', { class: 'card' }, h('h2', null, 'Soldurile gasite la sfarsitul lunii ' + m.label),
      h('p', { class: 'muted' }, 'Unde exista extras, soldul vine din el; scrie doar ce lipseste sau ce vrei sa corectezi. Un camp gol inseamna soldul din extras. ' +
        'Platile cu cardul se socotesc in luna in care au fost facute, deci cele din ultimele zile apar dupa ce incarci si extrasul urmator.'),
      h('p', null, !m.found.length ? 'Nu exista conturi in lei.' : have === m.found.length ? 'Toate conturile in lei au sold, deci luna foloseste banii gasiti.' : 'Conturi in lei cu sold: ' + have + ' din ' + m.found.length + '. Pana au toate, „La vedere” ramane calculat.'),
      m.foundEur.length ? h('p', null, m.fx ? 'Valuta: ' + f2(m.fx.eur) + ' EUR la ' + rateText(m.fx) + ' = ' + f0(m.fx.value) + ' lei, la „Pus deoparte”.'
        : 'Valuta: ' + (m.foundEur.some(function (f) { return f.value === null; }) ? 'nu toate conturile in EUR au sold' : 'lipseste cursul') + '; pana atunci „Pus deoparte” o tine la valoarea dinainte.') : null,
      m.otherCurrency.length ? h('p', { class: 'muted' }, 'Nu intra inca in avere, fiind in alta moneda: ' + m.otherCurrency.join(', ') + '.') : null,
      h('div', { class: 'scroll' }, table([{ t: 'Cont' }, { t: 'Sold' }, { t: 'De unde' }], foundRows(m).map(function (f) {
        var unit = f.isRate ? 'lei' : m.foundEur.indexOf(f) >= 0 ? 'EUR' : 'lei';
        inputs[f.account_id] = h('input', { type: 'text', inputmode: 'decimal', style: 'width:130px', value: f.manual ? String(f.manual.amount).replace('.', ',') : '', placeholder: f.isRate ? (f.value ? String(f.value).replace('.', ',') : '') : f.bank ? f2(f.bank.amount) : '', 'aria-label': f.isRate ? 'Cursul EUR al lunii' : 'Soldul gasit pentru ' + f.name + ', in ' + unit });
        var bank = f.bank ? 'extras, la ' + f.bank.through.slice(8, 10) + '.' + f.bank.through.slice(5, 7) + '.' + f.bank.through.slice(0, 4) : '';
        if (f.isRate && !f.manual && f.value) bank = 'cursul din ' + B.chelt.monthLabel(m.rate.from);
        return h('tr', null, td(f.name), h('td', { style: 'white-space:nowrap' }, inputs[f.account_id], ' ' + unit), h('td', { class: 'muted' }, f.manual ? 'scris de tine' + (f.bank ? '; in extras ' + f2(f.bank.amount) : '') : bank || 'lipseste'));
      }))),
      h('p', { class: 'row' }, h('button', { type: 'button', class: 'primary', onclick: save }, 'Salveaza soldurile'),
        m.found.concat(m.foundEur).some(function (f) { return f.value === null; }) ? h('button', { type: 'button', onclick: function () { m.found.concat(m.foundEur).forEach(function (f) { var x = inputs[f.account_id]; if (f.value === null && !x.value.trim()) x.value = '0'; }); } }, 'Pune 0 la cele lipsa') : null), msg);
  }

  // Averea: calculul lunii alese (adus + intrat - cheltuit = ramas), evolutia in timp si toate lunile. Socoteala e in avere.js.
  VIEWS.avere = function (d) {
    var C = B.charts, w = B.avere.compute(d), all = w.months, wallet = isWallet(d);
    if (!all.length) return h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Nu exista luni cu miscari.'));
    var r = all[Math.min(state.month, all.length - 1)], i = all.indexOf(r), before = all[i - 1] || null;
    var go = function (n) { state.month = all[n].m.index; render(); };
    var delta = function (k) {
      if (!before || r[k] === null || before[k] === null) return null;
      var v = r[k] - before[k];
      if (Math.abs(v) < 0.5) return 'la fel ca in ' + before.label;
      return (v < 0 ? '−' : '+') + f0(Math.abs(v)) + ' fata de ' + before.label;
    };
    var picker = h('div', { class: 'row' },
      h('button', { type: 'button', disabled: i === 0, 'aria-label': 'Luna anterioara', onclick: function () { go(i - 1); } }, '‹'),
      h('select', { 'aria-label': 'Luna', onchange: function (ev) { go(parseInt(ev.target.value, 10)); } },
        all.map(function (x, k) { return h('option', { value: k, selected: k === i }, x.label); })),
      h('button', { type: 'button', disabled: i === all.length - 1, 'aria-label': 'Luna urmatoare', onclick: function () { go(i + 1); } }, '›'),
      h('button', { type: 'button', onclick: function () { openMonth(r.m.index); } }, 'Detaliul lunii'));

    function row(sign, name, v, why, strong) {
      return h('tr', strong ? { style: 'font-weight:600' } : null, td(sign), td(name), td(f0(v), 'n'), h('td', { class: 'muted', style: 'font-weight:400' }, why || ''));
    }
    var missing = function (v) { return v === null ? '-' : Math.abs(v) < 1 ? '0' : v > 0 ? 'lipsesc ' + f0(v) : 'in plus ' + f0(-v); };
    var steps = [];
    if (r.adus !== null) steps.push(row('', 'Adus din luna dinainte', r.adus, r.gap !== null && Math.abs(r.gap) >= 1 ? 'cu ' + f0(Math.abs(r.gap)) + (r.gap > 0 ? ' mai mult' : ' mai putin') + ' decat soldul gasit in ' + before.label
      : r.m.recon.carry === null ? 'soldul de la sfarsitul lui ' + before.label : ''));
    steps.push(row('+', 'Intrat', r.intrat, 'veniturile lunii'));
    if (r.intors) steps.push(row('+', 'Intors din depozite', r.intors, 'capitalul; dobanda e la venituri'));
    steps.push(row('−', 'Cheltuit', r.cheltuit, 'fara Datorii'));
    if (r.depus) steps.push(row('−', 'Pus in depozite', r.depus, ''));
    if (r.valuta) steps.push(r.valuta > 0 ? row('−', 'Valuta cumparata', r.valuta, 'la suma platita in lei') : row('+', 'Valuta schimbata in lei', -r.valuta, ''));
    if (r.credit) steps.push(row('−', 'Rambursari de credit', r.credit, ''));
    if (r.alte) steps.push(row('−', 'Alte Datorii', r.alte, r.other.map(function (l) { return l.label; }).join('; ')));
    if (r.arRamane !== null) steps.push(row('=', 'Ar trebui sa ramana', r.arRamane, '', true));
    steps.push(row('', 'Gasit in conturi', r.gasit, r.gasit === null ? (r.m.found ? 'nu toate conturile au sold; vezi mai jos' : 'luna nu are solduri notate') : '', true));
    if (r.lipsa !== null) steps.push(h('tr', null, td(''), td('Diferenta neexplicata'), td(missing(r.lipsa), 'n'), td('')));
    var found = (r.m.accounts || []).filter(function (a) { return a.real !== null && a.real !== 0; });

    var years = yearsOf(all.map(function (x) { return x.m; }));
    if (state.avereYear !== 'all' && years.indexOf(state.avereYear) < 0) state.avereYear = years[years.length - 1];
    var shown = all.filter(function (x) { return state.avereYear === 'all' || x.key.slice(0, 4) === state.avereYear; });
    var total = function (fn) { return td(f0(sum(shown, fn)), 'n'); };
    var aside = function (x) { return x.depus - x.intors + x.valuta; }, gone = function (x) { return x.credit + x.alte; };

    var series = [{ name: 'Avere', color: C.COLORS[0], values: all.map(function (x) { return x.avere; }) },
      { name: 'La vedere', color: C.COLORS[1], values: all.map(function (x) { return x.laVedere; }) }];
    var januaries = [];
    all.forEach(function (x, k) { if (k === 0 || x.key.slice(5) === '01') januaries.push(k); });
    if (januaries.length > 1 && januaries[1] - januaries[0] < 4) januaries.shift();
    var anyCalc = all.some(function (x) { return x.calculat && x.laVedere !== null; }), low = all.some(function (x) { return x.deoparte < -1; });

    return [
      w.suspects.length ? h('div', { class: 'card' }, h('p', { class: 'note' }, (w.suspects.length === 1 ? 'O incasare dintr-un rand de depozit e trecuta intreaga ca venit' : w.suspects.length + ' incasari din randuri de depozit sunt trecute intregi ca venit') +
        ' (' + w.suspects.map(function (x) { return x.month.label; }).filter(function (x, k, a) { return a.indexOf(x) === k; }).join(', ') + '). Pana cand capitalul devine transfer, banii apar de doua ori: la „La vedere” si la „Pus deoparte”.' +
        (wallet ? ' Se rezolva din „Extrase bancare”, la liniile de depozit.' : ''))) : null,
      h('div', { class: 'card' }, picker,
        h('div', { class: 'tiles', style: 'margin-top:12px' },
          tile('La vedere', f0(r.laVedere) + ' lei', r.calculat && r.laVedere !== null ? 'calculat, nu gasit in conturi' : delta('laVedere')),
          tile('Pus deoparte', f0(r.deoparte) + ' lei', delta('deoparte') || 'depozite si valuta'),
          tile('Avere', f0(r.avere) + ' lei', delta('avere'))),
        h('h3', null, 'Luna ' + r.label + ', pas cu pas'),
        r.adus === null ? h('p', { class: 'muted' }, 'In aceasta luna foaia nu aducea soldurile din luna dinainte, deci nu se poate calcula cat ar fi trebuit sa ramana.') : null,
        h('div', { class: 'scroll' }, h('table', { class: 'steps' }, h('tbody', null, steps))),
        r.fx ? h('p', { class: 'muted' }, 'Pus deoparte: depozite ' + f0(r.inDepozite) + ' lei, valuta ' + f0(r.inValuta) + ' lei (' + f0(r.fx.eur) + ' EUR la ' + rateText(r.fx) + ').' +
          (Math.abs(r.fxDiff) >= 1 ? ' Valuta e cu ' + f0(Math.abs(r.fxDiff)) + ' lei ' + (r.fxDiff > 0 ? 'mai mult' : 'mai putin') + ' decat cea dinainte plus ce s-a cumparat: din curs sau din cheltuieli si incasari in EUR.' : '')) : null,
        found.length ? h('details', null, h('summary', null, 'Soldul gasit pe conturi (' + found.length + ')'),
          table([{ t: 'Cont' }, { t: 'Gasit', n: 1 }], found.map(function (a) { return h('tr', null, td(a.label), td(f0(a.real), 'n')); }))) : null),

      wallet && state.wallet && r.m.found && (r.m.found.length || r.m.foundEur.length) ? foundCard(r.m) : null,

      chartCard('Evolutia averii', 'In lei, la sfarsitul fiecarei luni. Distanta dintre linii este ce e pus deoparte: depozite si valuta, la suma platita sau, in lunile cu sold gasit in EUR, la cursul lunii.' +
        (anyCalc ? ' Lunile fara sold gasit folosesc soldul calculat.' : '') + (low ? ' „Pus deoparte” scade sub zero unde lipseste deschiderea unui depozit intors.' : ''),
        C.legend(series.map(function (x) { return { name: x.name, color: x.color, value: f0(x.values.filter(function (v) { return v !== null; }).pop()) + ' lei' }; })),
        C.lines({ title: 'Evolutia averii in lei', labels: all.map(function (x) { return x.key.slice(0, 4); }), ticks: januaries, series: series, unit: 'lei', tipTitle: function (k) { return all[k].label; }, onClick: go })),

      h('div', { class: 'card' }, h('h2', null, 'Toate lunile'),
        h('div', { class: 'tabs', style: 'margin:0 0 12px', role: 'group', 'aria-label': 'Anul' }, years.concat(['all']).map(function (y) {
          return h('button', { type: 'button', 'aria-pressed': state.avereYear === y ? 'true' : 'false', 'aria-selected': state.avereYear === y ? 'true' : 'false',
            onclick: function () { state.avereYear = y; render(); } }, y === 'all' ? 'Toti anii' : y);
        })),
        h('p', { class: 'muted' }, 'Sume in lei. „Deoparte” = depus minus intors, plus valuta. „Alte Datorii” include rambursarile de credit. * = sold calculat, nu gasit.'),
        table([{ t: 'Luna' }, { t: 'Adus', n: 1 }, { t: 'Intrat', n: 1 }, { t: 'Cheltuit', n: 1 }, { t: 'Deoparte', n: 1 }, { t: 'Alte Datorii', n: 1 }, { t: 'Ar trebui', n: 1 },
          { t: 'La vedere', n: 1 }, { t: 'Diferenta', n: 1 }, { t: 'Avere', n: 1 }], shown.map(function (x) {
          return h('tr', { class: 'click', onclick: function () { go(all.indexOf(x)); window.scrollTo(0, 0); } }, td(x.label), td(f0(x.adus), 'n'), td(f0(x.intrat), 'n'), td(f0(x.cheltuit), 'n'),
            td(f0(aside(x)), 'n'), td(f0(gone(x)), 'n'), td(f0(x.arRamane), 'n'), td(f0(x.laVedere) + (x.calculat && x.laVedere !== null ? ' *' : ''), 'n'), td(missing(x.lipsa), 'n'), td(f0(x.avere), 'n'));
        }), h('tr', null, td(state.avereYear === 'all' ? 'Total' : 'Total ' + state.avereYear), td(''), total(function (x) { return x.intrat; }), total(function (x) { return x.cheltuit; }),
          total(aside), total(gone), td(''), td(''), td(''), td(''))))
    ];
  };

  VIEWS.grafice = function (d) {
    var C = B.charts;
    var lastUsed = -1;
    d.months.forEach(function (m) { if (m.cheltuit !== 0) lastUsed = m.index; });
    var live = d.months.filter(function (m) { return m.index <= lastUsed; });
    if (!live.length) return h('div', { class: 'card' }, h('p', { class: 'muted' }, 'Nu exista luni cu cheltuieli.'));
    var years = [];
    live.forEach(function (m) { var y = m.key.slice(0, 4); if (years.indexOf(y) < 0) years.push(y); });

    // Filtrul: toata perioada, un an sau o luna dintr-un an. Toate graficele din prima parte folosesc aceeasi alegere.
    if (state.chartYear !== 'all' && years.indexOf(state.chartYear) < 0) state.chartYear = 'all';
    var year = state.chartYear;
    var yearMonths = year === 'all' ? live : live.filter(function (m) { return m.key.slice(0, 4) === year; });
    if (year === 'all' || !yearMonths.some(function (m) { return m.key.slice(5) === state.chartMonth; })) state.chartMonth = '';
    var monthSel = state.chartMonth;
    var scope = monthSel ? yearMonths.filter(function (m) { return m.key.slice(5) === monthSel; }) : yearMonths;
    var scopeName = monthSel ? scope[0].label : year === 'all' ? 'toata perioada' : 'anul ' + year;
    var inScope = {};
    scope.forEach(function (m) { inScope[m.index] = true; });

    // Coloanele: pe ani cand se vede toata perioada, pe luni cand e ales un an.
    var byYear = year === 'all';
    var buckets = byYear
      ? years.map(function (y) { return { label: y, name: 'anul ' + y, months: live.filter(function (m) { return m.key.slice(0, 4) === y; }), year: y }; })
      : yearMonths.map(function (m) { return { label: m.label.slice(0, 3), name: m.label, months: [m], month: m }; });
    var per = byYear ? 'pe ani' : 'pe luni, ' + year;
    function openBucket(i) {
      if (buckets[i].month) openMonth(buckets[i].month.index);
      else { state.chartYear = buckets[i].year; render(); }
    }
    var clickHint = byYear ? ' Atinge un an ca sa-l vezi pe luni.' : ' Atinge o luna pentru detalii.';

    // Culoarea tine de categorie, dupa locul ei pe toata perioada; nu se schimba cand schimbi filtrul.
    var cats = d.categories.filter(function (c) { return !c.transfer; }).map(function (c) {
      return { c: c, total: sum(live, function (m) { return m.byCategory[c.index].cheltuit; }) };
    }).sort(function (a, b) { return b.total - a.total; });
    var main = cats.slice(0, 7), rest = cats.slice(7);
    main.forEach(function (x, i) { x.color = C.COLORS[i]; });
    function catSum(x, months) { return sum(months, function (m) { return m.byCategory[x.c.index].cheltuit; }); }
    function restSum(months) { return sum(rest, function (x) { return Math.max(0, catSum(x, months)); }); }

    var spent = sum(scope, function (m) { return m.cheltuitFaraTransferuri; });
    var income = sum(scope, function (m) { return m.incomeReceived; });
    var tips = sum(scope, function (m) { return m.tips; });

    // 1. inel pe categorii: feliile sub 3% se aduna in „Altele”
    var slices = [], other = restSum(scope);
    main.forEach(function (x) {
      var v = catSum(x, scope);
      if (v <= 0) return;
      if (v < spent * 0.03) other += v; else slices.push({ name: x.c.name, value: v, color: x.color });
    });
    if (other > 0) slices.push({ name: 'Altele', value: other, color: C.OTHER });

    // 2. categorii pe coloane
    var catSeries = main.map(function (x) {
      return { name: x.c.name, color: x.color, values: buckets.map(function (b) { return Math.max(0, catSum(x, b.months)); }) };
    });
    if (rest.length) catSeries.push({ name: 'Altele', color: C.OTHER, values: buckets.map(function (b) { return restSum(b.months); }) });
    catSeries = catSeries.filter(function (x) { return x.values.some(function (v) { return v > 0; }); });

    // 3. venituri fata de cheltuieli
    var incomeVals = buckets.map(function (b) { return sum(b.months, function (m) { return m.incomeReceived; }); });
    var spentVals = buckets.map(function (b) { return sum(b.months, function (m) { return m.cheltuitFaraTransferuri; }); });
    var savedVals = buckets.map(function (b, i) { return incomeVals[i] - spentVals[i]; });
    var flowSeries = [{ name: 'Venituri', color: C.COLORS[2], values: incomeVals }, { name: 'Cheltuieli', color: C.COLORS[0], values: spentVals }];

    // 4. comercianti din perioada aleasa
    var merchantMap = {};
    d.lines.forEach(function (l) {
      if (!inScope[l.month] || !l.merchant || d.categories[l.category].transfer || l.cheltuit === 0) return;
      var e = merchantMap[l.merchant] || (merchantMap[l.merchant] = { name: l.merchant, value: 0, months: {} });
      e.value += l.cheltuit; e.months[l.month] = 1;
    });
    var merchants = Object.keys(merchantMap).map(function (k) {
      var e = merchantMap[k], n = Object.keys(e.months).length;
      return { name: e.name, value: e.value, sub: n + (n === 1 ? ' luna' : ' luni') + ', in medie ' + f0(e.value / n) + ' lei pe luna' };
    }).sort(function (a, b) { return b.value - a.value; }).slice(0, 12);

    // 5. bacsis pe platforma (culoarea tine de platforma, dupa totalul pe toata perioada)
    var platformTotals = {}, tipByMonth = {};
    d.lines.forEach(function (l) {
      if (!l.tip || l.month > lastUsed) return;
      var p = PLATFORM_ALIAS[l.merchant] || l.merchant;
      platformTotals[p] = (platformTotals[p] || 0) + l.tip;
      (tipByMonth[l.month] || (tipByMonth[l.month] = {}))[p] = ((tipByMonth[l.month] || {})[p] || 0) + l.tip;
    });
    var platforms = Object.keys(platformTotals).sort(function (a, b) { return platformTotals[b] - platformTotals[a]; }).slice(0, 8);
    var tipSeries = platforms.map(function (p, i) {
      return { name: p, color: C.COLORS[i], values: buckets.map(function (b) { return sum(b.months, function (m) { return (tipByMonth[m.index] || {})[p]; }); }) };
    }).filter(function (x) { return x.values.some(function (v) { return v > 0; }); });

    // 6. averea in EUR, pe toata perioada
    var worth = live.map(function (m) { return m.recon.netWorthEur; }), cash = live.map(function (m) { return m.recon.cashEur; });
    var hasWorth = worth.some(function (v) { return v !== null; }), hasCash = cash.some(function (v) { return v !== null; });
    var wealthSeries = [];
    if (hasWorth) wealthSeries.push({ name: 'Avere totala', color: C.COLORS[0], values: worth });
    if (hasCash) wealthSeries.push({ name: 'Bani in conturi', color: C.COLORS[1], values: cash });
    var januaries = [];
    live.forEach(function (m, i) { if (i === 0 || m.key.slice(5) === '01') januaries.push(i); });
    if (januaries.length > 1 && januaries[1] - januaries[0] < 4) januaries.shift();

    // 7. an peste an si harta termica: aceeasi luna, in ani diferiti
    var grid = years.map(function (y) {
      return MONTHS_SHORT.map(function (_, j) {
        var m = live.filter(function (x) { return x.key === y + '-' + ('0' + (j + 1)).slice(-2); })[0];
        return m && m.cheltuit !== 0 ? { v: m.cheltuitFaraTransferuri, m: m } : null;
      });
    });
    function gridVals(i) { return grid[i].map(function (x) { return x ? x.v : null; }); }
    var focus = byYear ? years[years.length - 1] : year, fi = years.indexOf(focus);
    var yoySeries = years.map(function (y, i) {
      return { name: y, values: gridVals(i), muted: i !== fi && i !== fi - 1, color: i === fi ? C.COLORS[0] : C.COLORS[1] };
    });

    function unitTable(first, series, withTotal) {
      return C.tableView([first].concat(series.map(function (x) { return x.name; })).concat(withTotal ? ['Total'] : []),
        buckets.map(function (b, i) {
          var row = [b.name].concat(series.map(function (x) { return x.values[i] || 0; }));
          if (withTotal) row.push(sum(series, function (x) { return x.values[i]; }));
          return row;
        }));
    }

    var filters = h('div', { class: 'card filters' },
      h('label', null, 'Perioada',
        h('select', { onchange: function (ev) { state.chartYear = ev.target.value; state.chartMonth = ''; render(); } },
          h('option', { value: 'all', selected: byYear }, 'Toata perioada'),
          years.slice().reverse().map(function (y) { return h('option', { value: y, selected: y === year }, y); }))),
      h('label', null, 'Luna',
        h('select', { disabled: byYear, onchange: function (ev) { state.chartMonth = ev.target.value; render(); } },
          h('option', { value: '', selected: !monthSel }, byYear ? 'alege intai un an' : 'Tot anul'),
          byYear ? null : yearMonths.map(function (m) { return h('option', { value: m.key.slice(5), selected: m.key.slice(5) === monthSel }, m.label); }))),
      h('span', { class: 'muted' }, 'Sume in lei, fara transferuri.'));

    return [
      filters,
      h('div', { class: 'card' }, h('div', { class: 'tiles' },
        tile('Cheltuieli', f0(spent) + ' lei', scopeName),
        tile('Venituri incasate', f0(income) + ' lei', scopeName),
        tile(income - spent >= 0 ? 'Ramas din venituri' : 'Cheltuit peste venituri', f0(Math.abs(income - spent)) + ' lei', 'venituri minus cheltuieli'),
        tile('Bacsis', f0(tips) + ' lei', spent ? C.pct(tips, spent) + ' din cheltuieli' : null))),

      chartCard('Pe ce s-au dus banii', 'Cheltuieli pe categorii, ' + scopeName + '.',
        C.donut({ title: 'Cheltuieli pe categorii, ' + scopeName, items: slices, unit: 'lei', centerLabel: 'cheltuit' })),

      chartCard('Categorii ' + per, 'Aceleasi culori ca in inel.' + clickHint,
        C.legend(catSeries),
        C.columns({ title: 'Cheltuieli pe categorii, ' + per, labels: buckets.map(function (b) { return b.label; }), series: catSeries, mode: 'stacked', unit: 'lei',
          tipTitle: function (i) { return buckets[i].name; }, onClick: openBucket }),
        unitTable(byYear ? 'An' : 'Luna', catSeries, true)),

      chartCard('Venituri si cheltuieli ' + per, 'Veniturile sunt cele incasate, deduse din formulele soldurilor.',
        C.legend(flowSeries),
        C.columns({ title: 'Venituri si cheltuieli, ' + per, labels: buckets.map(function (b) { return b.label; }), series: flowSeries, mode: 'grouped', unit: 'lei',
          tipTitle: function (i) { return buckets[i].name; }, onClick: openBucket }),
        h('h3', null, 'Ce a ramas din venituri'),
        h('p', { class: 'muted' }, 'Venituri minus cheltuieli. Sub zero inseamna ca s-a cheltuit mai mult decat a intrat.'),
        C.legend([{ name: 'a ramas', color: C.COLORS[0] }, { name: 'peste venituri', color: C.COLORS[7] }]),
        C.columns({ title: 'Venituri minus cheltuieli, ' + per, labels: buckets.map(function (b) { return b.label; }), mode: 'grouped', unit: 'lei', height: 180,
          series: [{ name: 'Venituri minus cheltuieli', values: savedVals, colorOf: function (v) { return v < 0 ? C.COLORS[7] : C.COLORS[0]; } }],
          tipTitle: function (i) { return buckets[i].name; }, onClick: openBucket }),
        unitTable(byYear ? 'An' : 'Luna', flowSeries.concat([{ name: 'Diferenta', values: savedVals }]), false)),

      chartCard('Unde s-a cheltuit cel mai mult', 'Primii ' + merchants.length + ' comercianti, ' + scopeName + '. Lista completa este in „Comercianti”; atinge unul ca sa-i vezi situatia.',
        C.hbars({ items: merchants, unit: 'lei', onClick: function (x) { openMerchant(x.name); } })),

      chartCard('Bacsis pe platforma, ' + per, 'Bacsisul este dedus din formule: un termen mic (cel mult ' + d.meta.tipThreshold + ' lei) dupa o comanda la o platforma de livrare.',
        tipSeries.length
          ? [C.legend(tipSeries),
            C.columns({ title: 'Bacsis pe platforma, ' + per, labels: buckets.map(function (b) { return b.label; }), series: tipSeries, mode: 'stacked', unit: 'lei', height: 200,
              tipTitle: function (i) { return buckets[i].name; } }),
            unitTable(byYear ? 'An' : 'Luna', tipSeries, true)]
          : h('p', { class: 'muted' }, 'Niciun bacsis gasit in ' + scopeName + '.')),

      h('h2', { class: 'section' }, 'Toata perioada (nu depinde de filtrul de sus)'),

      chartCard('Evolutia averii', 'In EUR, luna de luna, asa cum este calculata in fisier. In foaie, un depozit in lei ajuns la termen poate ramane numarat si la depozite, si in conturi; averea fara dublari este in tabul „Avere”.',
        wealthSeries.length
          ? [C.legend(wealthSeries.map(function (x) {
            var last = x.values.filter(function (v) { return v !== null; }).pop();
            return { name: x.name, color: x.color, value: f0(last) + ' EUR' };
          })),
          C.lines({ title: 'Evolutia averii in EUR', labels: live.map(function (m) { return m.key.slice(0, 4); }), ticks: januaries, series: wealthSeries, unit: 'EUR',
            tipTitle: function (i) { return live[i].label; } }),
          C.tableView(['Luna'].concat(wealthSeries.map(function (x) { return x.name + ' (EUR)'; })), live.map(function (m, i) {
            return [m.label].concat(wealthSeries.map(function (x) { return x.values[i] === null ? '-' : x.values[i]; }));
          }))]
          : h('p', { class: 'muted' }, 'Fisierul nu are randurile „t E” sau „Casa EUR” sub zona de solduri.')),

      chartCard('An peste an', 'Cheltuielile fiecarei luni din ' + focus + (fi > 0 ? ' fata de ' + years[fi - 1] : '') +
        (yoySeries.some(function (x) { return x.muted; }) ? '; ceilalti ani sunt liniile gri.' : '.') + ' Anul se alege din filtrul de sus.',
        C.legend(yoySeries.filter(function (x) { return !x.muted; }).reverse().concat(yoySeries.some(function (x) { return x.muted; }) ? [{ name: 'alti ani', color: C.OTHER }] : [])),
        C.lines({ title: 'Cheltuieli pe luna, an peste an', labels: MONTHS_SHORT, series: yoySeries, unit: 'lei' }),
        C.tableView(['Luna'].concat(years), MONTHS_SHORT.map(function (name, j) {
          return [name].concat(years.map(function (_, i) { return grid[i][j] ? grid[i][j].v : '-'; }));
        }))),

      chartCard('Toate lunile dintr-o privire', 'Un patratel pe luna: cu cat e mai plin, cu atat s-a cheltuit mai mult. Atinge unul pentru detalii.',
        C.heatmap({ title: 'Cheltuieli pe luna si an', rows: years, cols: MONTHS_SHORT, unit: 'lei',
          values: years.map(function (_, i) { return gridVals(i); }),
          tipTitle: function (i, j) { return MONTHS_SHORT[j] + ' ' + years[i]; },
          onClick: function (i, j) { openMonth(grid[i][j].m.index); } }))
    ];
  };

  function lineList(d, title, lines, extra) {
    return h('details', null,
      h('summary', null, title + ': ', h('strong', null, lines.length)),
      lines.length ? table([{ t: 'Luna' }, { t: 'Celula' }, { t: 'Eticheta' }, { t: 'Valoare', n: 1 }, { t: extra ? extra.t : '' }],
        lines.slice(0, 200).map(function (l) {
          return h('tr', null, td(d.months[l.month].label), h('td', { class: 'ref' }, l.ref), td(l.label), td(f2(l.valoare), 'n'), td(extra ? extra.f(l) : ''));
        })) : null,
      lines.length > 200 ? h('p', { class: 'muted' }, 'Afisate primele 200.') : null);
  }

  VIEWS.verificari = function (d) {
    var c = d.checks, meta = d.meta;
    var bad = c.monthsMismatch.map(function (i) { return d.months[i]; });
    return [
      h('div', { class: 'card' },
        h('h2', null, 'Ce a fost recunoscut in fisier'),
        d.warnings.map(function (w) { return h('p', { class: 'note' }, '⚠ ' + w); }),
        table([{ t: 'Element' }, { t: 'Gasit' }], [
          h('tr', null, td('Foaia citita'), td(meta.sheetName + ' (din: ' + meta.sheetNames.join(', ') + ')')),
          h('tr', null, td('Celule / formule / comentarii'), td(f0(meta.cellCount) + ' / ' + f0(meta.formulaCount) + ' / ' + f0(meta.commentCount))),
          h('tr', null, td('Randul de antet'), td(meta.headerRow)),
          h('tr', null, td('Luni'), td(d.months.length + ' (' + B.chelt.monthLabel(meta.firstMonth) + ' - ' + B.chelt.monthLabel(meta.lastMonth) + '); ultima cu cheltuieli: ' + (meta.lastUsedMonth ? B.chelt.monthLabel(meta.lastUsedMonth) : '-'))),
          h('tr', null, td('Categorii'), td(d.categories.map(function (x) { return x.name + ' ' + x.rowStart + '-' + x.rowEnd; }).join('; '))),
          h('tr', null, td('Randul TOTAL'), td(meta.totalRow)),
          h('tr', null, td('Zona de solduri'), td(meta.sumRow ? 'randurile ' + (meta.totalRow + 1) + '-' + (meta.sumRow - 1) + ', insumate pe randul ' + meta.sumRow : 'negasita')),
          h('tr', null, td('Linii cu eticheta sau suma'), td(f0(d.lines.length)))
        ])),
      h('div', { class: 'card' },
        h('h2', null, 'Totaluri recalculate fata de fisier'),
        bad.length
          ? [h('p', null, h('span', { class: 'status bad' }, '✗ ' + bad.length + ' luni difera'), ' de totalul din fisier:'),
            table([{ t: 'Luna' }, { t: 'Estimat aici', n: 1 }, { t: 'Estimat fisier', n: 1 }, { t: 'Cheltuit aici', n: 1 }, { t: 'Cheltuit fisier', n: 1 }],
              bad.map(function (m) { return h('tr', { class: 'click', onclick: function () { openMonth(m.index); } }, td(m.label), td(f2(m.estimat), 'n'), td(f2(m.fileEstimat), 'n'), td(f2(m.cheltuit), 'n'), td(f2(m.fileCheltuit), 'n')); }))]
          : h('p', null, h('span', { class: 'status ok' }, '✓ Toate cele ' + d.months.length + ' luni'), ' au totalul egal cu cel din fisier (estimat si cheltuit).')),
      h('div', { class: 'card' },
        h('h2', null, 'Linii de verificat'),
        lineList(d, 'Plati partiale (platit intre 0 si 1)', c.fractionalYn, { t: 'Platit', f: function (l) { return Math.round(l.yn * 100) + '%'; } }),
        lineList(d, 'Linii planificate si neplatite', c.unpaid),
        lineList(d, 'Sume cu celula „cheltuit” goala (nu intra in totalul lunii)', c.missingSpent),
        lineList(d, 'Sume fara eticheta', c.noLabel),
        lineList(d, 'Linii cu total negativ (retururi, rambursari)', c.negative, { t: 'Cheltuit', f: function (l) { return f2(l.cheltuit); } }),
        lineList(d, 'Formule care nu au putut fi descompuse in termeni', c.unparsed, { t: 'Formula', f: function (l) { return l.formula; } }))
    ];
  };

  // ---------- pornire ----------
  function init() {
    $('file').addEventListener('change', function (ev) { readFile(ev.target.files[0]); });
    $('btn-demo').addEventListener('click', function () { loadDemo(true); });
    if ($('btn-wallet')) $('btn-wallet').addEventListener('click', loadWallet);
    $('btn-replace').addEventListener('click', function () { reset(false); });
    $('btn-reset').addEventListener('click', function () {
      if (window.confirm('Stergi datele incarcate din acest browser? Fisierul tau original nu este atins.')) reset(true);
    });
    var drop = $('drop');
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (ev) { readFile(ev.dataTransfer.files[0]); });

    // Graficele isi iau latimea de la fereastra: se redeseneaza cand aceasta se schimba (de exemplu la rotirea telefonului).
    var resizeTimer = null, lastWidth = window.innerWidth;
    window.addEventListener('resize', function () {
      if (window.innerWidth === lastWidth) return;
      lastWidth = window.innerWidth;
      clearTimeout(resizeTimer);
      resizeTimer = setTimeout(function () { if (state.data && ['grafice', 'rezumat', 'comercianti', 'venituri'].indexOf(state.tab) >= 0) render(); }, 200);
    });

    // index.html?demo deschide direct datele demonstrative; &tab=grafice alege tabul, &an=2025 si &luna=07 filtrul graficelor;
    // &comerciant=nume deschide situatia unui comerciant; &tab=luna&luna-index=N o anumita luna.
    var params = new URLSearchParams(location.search);
    // index.html?sursa=portofel deschide direct datele din portofel (legatura „Situatii” din pagina portofelului).
    function applyParams() {
      if (!state.data) return;
      if (params.get('an')) state.chartYear = params.get('an');
      if (params.get('luna')) state.chartMonth = params.get('luna');
      if (params.has('excel')) state.monthView = 'excel';
      if (params.get('comerciant')) { state.merchant = params.get('comerciant'); state.tab = 'comercianti'; render(); } // &comerciant=nume: situatia lui
      if (params.get('luna-index')) state.month = parseInt(params.get('luna-index'), 10) || 0; // &tab=luna&luna-index=N: a N-a luna
      if (params.has('excel') && isWallet(state.data)) state.month = state.data.months.length - 1; // luna curenta, gata de completat
      if (VIEWS[params.get('tab')]) { state.tab = params.get('tab'); render(); }
    }
    if (params.get('sursa') === 'portofel') { loadWallet().then(applyParams); return; }
    if (params.has('demo')) { loadDemo(false); applyParams(); return; }
    B.store.load().then(function (rec) {
      if (!rec || state.data) return;
      if (rec.kind === 'demo') loadDemo(false);
      else if (rec.buffer) loadBuffer(rec.buffer, rec.name, false);
    });
  }

  B.app = { state: state, loadBuffer: loadBuffer, loadDemo: loadDemo, loadWallet: loadWallet, setDataset: setDataset, reset: reset, views: VIEWS };
  if (document.getElementById('start')) init();
})(window.Buget = window.Buget || {});
