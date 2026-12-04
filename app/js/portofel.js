// Portofelul comun: login, creare portofel, introducerea unei cheltuieli, lista ultimelor cheltuieli.
// Datele stau in Supabase; ce vede fiecare utilizator este hotarat de politicile din baza de date.
(function (B) {
  'use strict';

  var db = window.supabase.createClient(B.config.supabaseUrl, B.config.supabaseKey);
  var state = { user: null, wallet: null, member: null, accounts: [], categories: [], transactions: [], busy: false };
  var $ = function (id) { return document.getElementById(id); };
  var nf2 = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  function el(tag, attrs) {
    var node = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === 'on') node.addEventListener(k.slice(2), v);
      else node.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 2; i < arguments.length; i++) add(node, arguments[i]);
    return node;
  }
  function add(node, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) { add(node, c); });
    else node.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
  }
  function show(nodes) { var v = $('view'); v.textContent = ''; add(v, nodes); }
  function message(text, isError) {
    var m = $('message');
    m.textContent = text || ''; m.hidden = !text;
    m.className = isError ? 'note error' : 'note';
  }
  function explain(error) {
    var text = error && error.message ? error.message : String(error);
    if (/relation .* does not exist|Could not find the (table|function)|schema cache/i.test(text)) {
      return 'Baza de date nu este pregatita: tabelele lipsesc (trebuie rulat fisierul supabase/migrations/0001_portofel.sql). Detaliu: ' + text;
    }
    if (/rate limit|over_email_send_rate_limit/i.test(text)) return 'Prea multe e-mailuri de login intr-un timp scurt. Incearca din nou peste cateva minute.';
    if (/Failed to fetch|NetworkError/i.test(text)) return 'Nu am putut ajunge la server. Verifica legatura la internet.';
    return text;
  }
  function today() {
    var d = new Date();
    return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2);
  }
  // „12,50” sau „12.50” -> 12.5; text invalid -> null
  function parseAmount(text) {
    var clean = String(text || '').trim().replace(/\s/g, '').replace(',', '.');
    if (!/^-?\d+(\.\d{1,2})?$/.test(clean)) return null;
    return parseFloat(clean);
  }
  function field(label, control) { return el('label', { class: 'field' }, el('span', null, label), control); }

  // ---------------------------------------------------------------- login
  function viewLogin(sentTo) {
    if (sentTo) {
      return el('section', { class: 'card start' },
        el('h2', null, 'Verifica e-mailul'),
        el('p', null, 'Am trimis un link de intrare la ', el('strong', null, sentTo), '. Deschide-l pe acest dispozitiv, in acelasi browser.'),
        el('p', { class: 'muted' }, 'Linkul ajunge de obicei in mai putin de un minut; uita-te si in Spam.'),
        el('button', { type: 'button', onclick: function () { show(viewLogin()); } }, 'Foloseste alta adresa'));
    }
    var email = el('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'adresa@exemplu.ro' });
    return el('section', { class: 'card start' },
      el('h2', null, 'Intra in portofel'),
      el('p', null, 'Scrie adresa de e-mail si primesti un link de intrare. Nu exista parola.'),
      el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        message('');
        var address = email.value.trim();
        var res = await db.auth.signInWithOtp({ email: address, options: { emailRedirectTo: location.origin + location.pathname } });
        if (res.error) return message(explain(res.error), true);
        show(viewLogin(address));
      } }, field('E-mail', email), el('button', { type: 'submit', class: 'primary' }, 'Trimite linkul')));
  }

  // ---------------------------------------------------------------- portofel nou
  function viewNewWallet() {
    var name = el('input', { type: 'text', required: true, maxlength: 60, value: 'Familia' });
    var me = el('input', { type: 'text', required: true, maxlength: 40, placeholder: 'cum apari in portofel' });
    return el('section', { class: 'card start' },
      el('h2', null, 'Creeaza portofelul'),
      el('p', null, 'Contul tau nu face parte inca din niciun portofel. Creeaza unul; primeste categoriile de pornire si un cont „Numerar”.'),
      el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        message('');
        var res = await db.rpc('create_wallet', { p_name: name.value, p_display_name: me.value });
        if (res.error) return message(explain(res.error), true);
        await load();
      } }, field('Numele portofelului', name), field('Numele tau', me), el('button', { type: 'submit', class: 'primary' }, 'Creeaza')));
  }

  // ---------------------------------------------------------------- cheltuieli
  function viewMain() {
    var cats = state.categories.filter(function (c) { return c.kind === 'expense' && c.active; });
    var amount = el('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '0,00', autocomplete: 'off' });
    var date = el('input', { type: 'date', required: true, value: today() });
    var category = el('select', { required: true }, cats.map(function (c) { return el('option', { value: c.id }, c.name); }));
    var account = el('select', { required: true }, state.accounts.map(function (a) { return el('option', { value: a.id }, a.name); }));
    var merchant = el('input', { type: 'text', maxlength: 80, placeholder: 'unde (optional)' });
    var tip = el('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off' });
    var note = el('input', { type: 'text', maxlength: 200, placeholder: 'nota (optional)' });
    var save = el('button', { type: 'submit', class: 'primary' }, 'Salveaza cheltuiala');

    var form = el('form', { class: 'form', onsubmit: async function (ev) {
      ev.preventDefault();
      if (state.busy) return;
      message('');
      var value = parseAmount(amount.value), tipValue = tip.value.trim() ? parseAmount(tip.value) : 0;
      if (value === null || value === 0) return message('Suma nu este valida. Exemplu: 45,90', true);
      if (tipValue === null || tipValue < 0) return message('Bacsisul nu este valid. Exemplu: 5', true);
      state.busy = true; save.disabled = true;
      var res = await db.from('transactions').insert({
        wallet_id: state.wallet.id, kind: 'expense', date: date.value, account_id: account.value, category_id: category.value,
        amount: value, tip: tipValue, merchant: merchant.value.trim() || null, note: note.value.trim() || null
      });
      state.busy = false; save.disabled = false;
      if (res.error) return message(explain(res.error), true);
      await loadTransactions();
      show(viewMain());
      message('Salvat: ' + nf2.format(value) + ' lei.');
    } },
      field('Suma (lei)', amount), field('Data', date), field('Categorie', category), field('Cont', account),
      field('Comerciant', merchant), field('Bacsis (lei)', tip), field('Nota', note), save);

    var month = today().slice(0, 7);
    var monthTotal = state.transactions.reduce(function (s, t) { return s + (t.date.slice(0, 7) === month ? Number(t.amount) + Number(t.tip) : 0); }, 0);
    var names = {};
    state.categories.forEach(function (c) { names[c.id] = c.name; });
    state.accounts.forEach(function (a) { names[a.id] = a.name; });

    var rows = state.transactions.map(function (t) {
      return el('tr', null,
        el('td', null, t.date.slice(8) + '.' + t.date.slice(5, 7)),
        el('td', null, names[t.category_id] || '-', t.merchant ? el('div', { class: 'muted' }, t.merchant) : null, t.note ? el('div', { class: 'muted' }, t.note) : null),
        el('td', null, names[t.account_id] || '-'),
        el('td', { class: 'n' }, nf2.format(Number(t.amount)), Number(t.tip) ? el('div', { class: 'muted' }, '+ ' + nf2.format(Number(t.tip)) + ' bacsis') : null),
        el('td', null, el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge cheltuiala', onclick: async function () {
          if (!window.confirm('Stergi cheltuiala de ' + nf2.format(Number(t.amount)) + ' lei?')) return;
          var res = await db.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', t.id);
          if (res.error) return message(explain(res.error), true);
          await loadTransactions();
          show(viewMain());
          message('Cheltuiala a fost stearsa.');
        } }, 'Sterge')));
    });

    return [
      el('section', { class: 'card' },
        el('h2', null, 'Cheltuiala noua'),
        el('p', { class: 'muted' }, 'Portofel: ' + state.wallet.name + ' · ' + state.member.display_name), form),
      el('section', { class: 'card' },
        el('h2', null, 'Ultimele cheltuieli'),
        el('p', { class: 'muted' }, 'Luna aceasta, din cele afisate: ' + nf2.format(monthTotal) + ' lei (cu bacsis).'),
        rows.length
          ? el('div', { class: 'scroll' }, el('table', null,
            el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col' }, 'Categorie'), el('th', { scope: 'col' }, 'Cont'),
              el('th', { scope: 'col', class: 'n' }, 'Suma'), el('th', { scope: 'col' }, ''))),
            el('tbody', null, rows)))
          : el('p', { class: 'muted' }, 'Nicio cheltuiala inca. Adauga prima mai sus.'))
    ];
  }

  // ---------------------------------------------------------------- date
  async function loadTransactions() {
    var res = await db.from('transactions').select('id, date, amount, tip, merchant, note, account_id, category_id, created_at')
      .eq('wallet_id', state.wallet.id).is('deleted_at', null)
      .order('date', { ascending: false }).order('created_at', { ascending: false }).limit(50);
    if (res.error) throw res.error;
    state.transactions = res.data;
  }

  async function load() {
    message('');
    try {
      var members = await db.from('wallet_members').select('wallet_id, display_name, role, wallets (id, name)').eq('user_id', state.user.id).limit(1);
      if (members.error) throw members.error;
      if (!members.data.length) { show(viewNewWallet()); return; }
      state.member = members.data[0];
      state.wallet = members.data[0].wallets;
      var accounts = await db.from('accounts').select('id, name, type, active').eq('wallet_id', state.wallet.id).is('deleted_at', null).order('sort_order').order('name');
      if (accounts.error) throw accounts.error;
      var categories = await db.from('categories').select('id, name, kind, active').eq('wallet_id', state.wallet.id).order('sort_order');
      if (categories.error) throw categories.error;
      state.accounts = accounts.data.filter(function (a) { return a.active; });
      state.categories = categories.data;
      await loadTransactions();
      show(viewMain());
    } catch (err) {
      show(el('p', { class: 'muted' }, 'Datele nu au putut fi incarcate.'));
      message(explain(err), true);
    }
  }

  function setUser(user) {
    var changed = (user ? user.id : null) !== (state.user ? state.user.id : null);
    state.user = user;
    $('who').textContent = user ? user.email : '';
    $('btn-logout').hidden = !user;
    if (!user) { state.wallet = null; show(viewLogin()); return; }
    if (changed) load();
  }

  $('btn-logout').addEventListener('click', async function () { await db.auth.signOut(); });

  // Linkul din e-mail aduce utilizatorul inapoi aici; biblioteca citeste sesiunea din adresa.
  var linkError = new URLSearchParams(location.hash.replace(/^#/, '')).get('error_description');
  db.auth.onAuthStateChange(function (event, session) {
    // Lucrul cu baza se amana cu un pas, ca sa nu ruleze in interiorul notificarii de login.
    setTimeout(function () { setUser(session ? session.user : null); }, 0);
  });
  if (linkError) message('Linkul de intrare nu mai este valabil (' + linkError + '). Cere unul nou.', true);

  B.portofel = { parseAmount: parseAmount };
})(window.Buget = window.Buget || {});
