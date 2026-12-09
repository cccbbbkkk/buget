// Portofelul comun: login, creare portofel, cheltuieli cu etichete, conturi cu sold.
// Datele stau in Supabase; ce vede fiecare utilizator este hotarat de politicile din baza de date.
(function (B) {
  'use strict';

  var db = window.supabase.createClient(B.config.supabaseUrl, B.config.supabaseKey);
  var state = {
    user: null, wallet: null, member: null, members: [], accounts: [], balances: {}, categories: [], tags: [],
    transactions: [], busy: false, editingAccount: null, // null = inchis, 'new' = cont nou, altfel id-ul contului
    editingTx: null, // id-ul cheltuielii aflate in corectare
    draftTags: {} // etichetele bifate in formularul de cheltuiala
  };
  var $ = function (id) { return document.getElementById(id); };
  var nf2 = new Intl.NumberFormat('ro-RO', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

  var ACCOUNT_TYPES = [
    ['current', 'Cont curent'], ['cash', 'Numerar'], ['credit_card', 'Card de credit'], ['meal_vouchers', 'Bonuri de masa'],
    ['savings', 'Economii'], ['deposit', 'Depozit'], ['fx_cash', 'Valuta numerar'], ['crypto', 'Crypto'], ['other', 'Altul']
  ];
  var CURRENCIES = ['RON', 'EUR', 'USD'];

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
    if (text && isError) m.scrollIntoView({ block: 'nearest' });
  }
  function explain(error) {
    var text = error && error.message ? error.message : String(error);
    if (/does not exist|Could not find|schema cache/i.test(text)) {
      return 'Baza de date nu este la zi: trebuie rulat ultimul fisier din supabase/migrations in SQL Editor. Detaliu: ' + text;
    }
    if (/tags_wallet_name_idx/.test(text)) return 'Exista deja o eticheta cu acest nume.';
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
  function options(list, selected) {
    return list.map(function (o) { return el('option', { value: o[0], selected: o[0] === selected }, o[1]); });
  }
  function uuid() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, function (c) {
      var r = Math.random() * 16 | 0; return (c === 'x' ? r : (r & 3) | 8).toString(16);
    });
  }
  function memberName(userId) {
    var m = state.members.filter(function (x) { return x.user_id === userId; })[0];
    return m ? m.display_name : 'comun';
  }
  function typeName(type) {
    var t = ACCOUNT_TYPES.filter(function (x) { return x[0] === type; })[0];
    return t ? t[1] : type;
  }
  async function refresh(text) { await loadData(); show(viewMain()); if (text) message(text); }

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

  // ---------------------------------------------------------------- cheltuiala noua
  // Acelasi formular serveste la adaugare si la corectarea unei cheltuieli existente (state.editingTx).
  function expenseCard() {
    var tx = state.editingTx ? state.transactions.filter(function (t) { return t.id === state.editingTx; })[0] : null;
    var cats = state.categories.filter(function (c) { return c.kind === 'expense' && (c.active || (tx && tx.category_id === c.id)); });
    var active = state.accounts.filter(function (a) { return a.active || (tx && tx.account_id === a.id); });
    var text = function (n) { return String(n).replace('.', ','); };
    var amount = el('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '0,00', autocomplete: 'off', value: tx ? text(tx.amount) : null });
    var date = el('input', { type: 'date', required: true, value: tx ? tx.date : today() });
    var category = el('select', { required: true }, cats.map(function (c) { return el('option', { value: c.id, selected: !!tx && tx.category_id === c.id }, c.name); }));
    var account = el('select', { required: true }, active.map(function (a) { return el('option', { value: a.id, selected: !!tx && tx.account_id === a.id }, a.name + ' (' + a.currency + ')'); }));
    var merchant = el('input', { type: 'text', maxlength: 80, placeholder: 'unde (optional)', value: tx ? tx.merchant : null });
    var tip = el('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', value: tx && Number(tx.tip) ? text(tx.tip) : null });
    var note = el('input', { type: 'text', maxlength: 200, placeholder: 'nota (optional)', value: tx ? tx.note : null });
    var newTag = el('input', { type: 'text', maxlength: 40, placeholder: 'eticheta noua (optional)', autocomplete: 'off' });
    var save = el('button', { type: 'submit', class: 'primary' }, tx ? 'Salveaza corectura' : 'Salveaza cheltuiala');
    var cancel = tx ? el('button', { type: 'button', onclick: function () { state.editingTx = null; state.draftTags = {}; show(viewMain()); } }, 'Renunta') : null;

    var tagBox = el('div', { class: 'chips' }, state.tags.filter(function (t) { return t.active; }).map(function (t) {
      var b = el('button', { type: 'button', class: 'chip toggle', 'aria-pressed': state.draftTags[t.id] ? 'true' : 'false', onclick: function () {
        state.draftTags[t.id] = !state.draftTags[t.id];
        b.setAttribute('aria-pressed', state.draftTags[t.id] ? 'true' : 'false');
      } }, t.name);
      return b;
    }));

    var form = el('form', { class: 'form', onsubmit: async function (ev) {
      ev.preventDefault();
      if (state.busy) return;
      message('');
      var value = parseAmount(amount.value), tipValue = tip.value.trim() ? parseAmount(tip.value) : 0;
      if (value === null || value === 0) return message('Suma nu este valida. Exemplu: 45,90', true);
      if (tipValue === null || tipValue < 0) return message('Bacsisul nu este valid. Exemplu: 5', true);
      state.busy = true; save.disabled = true;
      try {
        var tagIds = Object.keys(state.draftTags).filter(function (id) { return state.draftTags[id]; });
        var typed = newTag.value.trim();
        if (typed) {
          var existing = state.tags.filter(function (t) { return t.name.toLowerCase() === typed.toLowerCase(); })[0];
          if (existing) { if (tagIds.indexOf(existing.id) < 0) tagIds.push(existing.id); }
          else {
            var created = await db.from('tags').insert({ wallet_id: state.wallet.id, name: typed }).select('id').single();
            if (created.error) throw created.error;
            tagIds.push(created.data.id);
          }
        }
        var row = {
          date: date.value, account_id: account.value, category_id: category.value,
          amount: value, tip: tipValue, merchant: merchant.value.trim() || null, note: note.value.trim() || null
        };
        var id = tx ? tx.id : uuid(), had = tx ? (tx.transaction_tags || []).map(function (x) { return x.tag_id; }) : [];
        var res = tx
          ? await db.from('transactions').update(row).eq('id', id)
          : await db.from('transactions').insert(Object.assign({ id: id, wallet_id: state.wallet.id, kind: 'expense' }, row));
        if (res.error) throw res.error;
        // Etichetele: se sterg legaturile debifate si se adauga cele noi.
        var toRemove = had.filter(function (t) { return tagIds.indexOf(t) < 0; });
        var toAdd = tagIds.filter(function (t) { return had.indexOf(t) < 0; });
        if (toRemove.length) {
          var gone = await db.from('transaction_tags').delete().eq('transaction_id', id).in('tag_id', toRemove);
          if (gone.error) throw new Error('Cheltuiala a fost salvata, dar etichetele nu: ' + explain(gone.error));
        }
        if (toAdd.length) {
          var links = await db.from('transaction_tags').insert(toAdd.map(function (t) { return { wallet_id: state.wallet.id, transaction_id: id, tag_id: t }; }));
          if (links.error) throw new Error('Cheltuiala a fost salvata, dar etichetele nu: ' + explain(links.error));
        }
        state.draftTags = {}; state.editingTx = null;
        await refresh((tx ? 'Corectat: ' : 'Salvat: ') + nf2.format(value) + '.');
      } catch (err) {
        message(explain(err), true);
        try { await loadData(); } catch (ignore) { /* mesajul de eroare ramane cel de sus */ }
      } finally {
        state.busy = false; save.disabled = false;
      }
    } },
      field('Suma', amount), field('Data', date), field('Categorie', category), field('Cont', account),
      field('Comerciant', merchant), field('Bacsis', tip), field('Nota', note),
      el('div', { class: 'field wide' }, el('span', null, 'Etichete (oricate; atinge pentru a bifa)'), tagBox, newTag),
      save, cancel);

    return el('section', { class: 'card', id: 'cheltuiala' },
      el('h2', null, tx ? 'Corecteaza cheltuiala' : 'Cheltuiala noua'),
      el('p', { class: 'muted' }, 'Portofel: ' + state.wallet.name + ' · ' + state.member.display_name),
      active.length ? form : el('p', { class: 'note' }, 'Nu exista niciun cont activ. Adauga unul mai jos.'));
  }

  // ---------------------------------------------------------------- conturi
  function accountForm(acc) {
    var isNew = !acc;
    acc = acc || { name: '', type: 'current', currency: 'RON', owner_user_id: state.user.id, initial_balance: 0, initial_balance_date: today(), active: true };
    var name = el('input', { type: 'text', required: true, maxlength: 60, value: acc.name, placeholder: 'ex. Card salariu, Plic acasa' });
    var type = el('select', null, options(ACCOUNT_TYPES, acc.type));
    var currency = el('select', null, options(CURRENCIES.map(function (c) { return [c, c]; }), acc.currency));
    var owner = el('select', null, options([['', 'comun']].concat(state.members.map(function (m) { return [m.user_id, m.display_name]; })), acc.owner_user_id || ''));
    var balance = el('input', { type: 'text', inputmode: 'decimal', required: true, autocomplete: 'off', value: String(acc.initial_balance).replace('.', ',') });
    var since = el('input', { type: 'date', required: true, value: acc.initial_balance_date });
    var activeBox = el('input', { type: 'checkbox', checked: acc.active });

    return el('form', { class: 'form boxed', onsubmit: async function (ev) {
      ev.preventDefault();
      message('');
      var value = parseAmount(balance.value);
      if (value === null) return message('Soldul de pornire nu este valid. Exemplu: 1250,00 (sau 0)', true);
      var row = {
        name: name.value.trim(), type: type.value, currency: currency.value, owner_user_id: owner.value || null,
        initial_balance: value, initial_balance_date: since.value, active: activeBox.checked
      };
      var res = isNew
        ? await db.from('accounts').insert(Object.assign({ wallet_id: state.wallet.id }, row))
        : await db.from('accounts').update(row).eq('id', acc.id);
      if (res.error) return message(explain(res.error), true);
      state.editingAccount = null;
      await refresh(isNew ? 'Cont adaugat: ' + row.name + '.' : 'Cont modificat: ' + row.name + '.');
    } },
      field('Nume', name), field('Tip', type), field('Moneda', currency), field('Al cui este', owner),
      field('Sold de pornire', balance), field('Soldul este valabil din', since),
      isNew ? null : el('label', { class: 'field check' }, activeBox, el('span', null, 'Cont activ (apare la introducerea cheltuielilor)')),
      el('button', { type: 'submit', class: 'primary' }, isNew ? 'Adauga contul' : 'Salveaza'),
      el('button', { type: 'button', onclick: function () { state.editingAccount = null; show(viewMain()); } }, 'Renunta'));
  }

  function accountsCard() {
    var totals = {};
    state.accounts.forEach(function (a) { totals[a.currency] = (totals[a.currency] || 0) + (state.balances[a.id] || 0); });
    var totalText = Object.keys(totals).sort().map(function (c) { return nf2.format(totals[c]) + ' ' + c; }).join(' · ') || '-';

    var rows = state.accounts.map(function (a) {
      var bal = state.balances[a.id] || 0;
      return el('tr', { class: a.active ? null : 'inactive' },
        el('td', null, a.name, el('div', { class: 'muted' }, typeName(a.type) + ' · ' + memberName(a.owner_user_id) + (a.active ? '' : ' · inactiv'))),
        el('td', { class: 'n' + (bal < 0 ? ' neg' : '') }, nf2.format(bal) + ' ' + a.currency),
        el('td', null, el('button', { type: 'button', onclick: function () { state.editingAccount = a.id; show(viewMain()); } }, 'Modifica')));
    });
    var editing = state.editingAccount === 'new' ? accountForm(null)
      : state.editingAccount ? accountForm(state.accounts.filter(function (a) { return a.id === state.editingAccount; })[0]) : null;

    return el('section', { class: 'card', id: 'conturi' },
      el('h2', null, 'Ce bani am si unde'),
      el('p', null, 'Total: ', el('strong', null, totalText)),
      el('p', { class: 'muted' }, 'Sold = soldul de pornire minus cheltuielile introduse de atunci. Veniturile si transferurile intre conturi nu se pot introduce inca.'),
      el('div', { class: 'scroll' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Cont'), el('th', { scope: 'col', class: 'n' }, 'Sold'), el('th', { scope: 'col' }, ''))),
        el('tbody', null, rows))),
      editing || el('p', null, el('button', { type: 'button', onclick: function () { state.editingAccount = 'new'; show(viewMain()); } }, '+ Adauga un cont')));
  }

  // ---------------------------------------------------------------- lista
  function listCard() {
    var month = today().slice(0, 7);
    var monthTotal = state.transactions.reduce(function (s, t) { return s + (t.date.slice(0, 7) === month ? Number(t.amount) + Number(t.tip) : 0); }, 0);
    var names = {}, tagNames = {};
    state.categories.forEach(function (c) { names[c.id] = c.name; });
    state.accounts.forEach(function (a) { names[a.id] = a.name; });
    state.tags.forEach(function (t) { tagNames[t.id] = t.name; });

    var rows = state.transactions.map(function (t) {
      var tags = (t.transaction_tags || []).map(function (x) { return tagNames[x.tag_id]; }).filter(Boolean);
      return el('tr', null,
        el('td', null, t.date.slice(8) + '.' + t.date.slice(5, 7)),
        el('td', null, names[t.category_id] || '-', t.merchant ? el('div', { class: 'muted' }, t.merchant) : null, t.note ? el('div', { class: 'muted' }, t.note) : null,
          tags.length ? el('div', { class: 'chips' }, tags.map(function (n) { return el('span', { class: 'chip' }, n); })) : null),
        el('td', null, names[t.account_id] || '-'),
        el('td', { class: 'n' }, nf2.format(Number(t.amount)), Number(t.tip) ? el('div', { class: 'muted' }, '+ ' + nf2.format(Number(t.tip)) + ' bacsis') : null),
        el('td', { class: 'actions' }, el('button', { type: 'button', 'aria-label': 'Corecteaza cheltuiala', onclick: function () {
          state.editingTx = t.id; state.draftTags = {};
          (t.transaction_tags || []).forEach(function (x) { state.draftTags[x.tag_id] = true; });
          message(''); show(viewMain());
          var card = $('cheltuiala'); if (card) card.scrollIntoView({ block: 'start' });
        } }, 'Modifica'), el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge cheltuiala', onclick: async function () {
          if (!window.confirm('Stergi cheltuiala de ' + nf2.format(Number(t.amount)) + '?')) return;
          var res = await db.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', t.id);
          if (res.error) return message(explain(res.error), true);
          await refresh('Cheltuiala a fost stearsa.');
        } }, 'Sterge')));
    });

    return el('section', { class: 'card' },
      el('h2', null, 'Ultimele cheltuieli'),
      el('p', { class: 'muted' }, 'Luna aceasta, din cele afisate: ' + nf2.format(monthTotal) + ' (cu bacsis).'),
      rows.length
        ? el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col' }, 'Categorie'), el('th', { scope: 'col' }, 'Cont'),
            el('th', { scope: 'col', class: 'n' }, 'Suma'), el('th', { scope: 'col' }, ''))),
          el('tbody', null, rows)))
        : el('p', { class: 'muted' }, 'Nicio cheltuiala inca. Adauga prima mai sus.'));
  }

  function viewMain() { return [expenseCard(), accountsCard(), listCard()]; }

  // ---------------------------------------------------------------- date
  async function loadData() {
    var w = state.wallet.id;
    var results = await Promise.all([
      db.from('wallet_members').select('user_id, display_name, role').eq('wallet_id', w).order('created_at'),
      db.from('accounts').select('id, name, type, currency, owner_user_id, initial_balance, initial_balance_date, active')
        .eq('wallet_id', w).is('deleted_at', null).order('active', { ascending: false }).order('sort_order').order('name'),
      db.from('account_balances').select('account_id, balance').eq('wallet_id', w),
      db.from('categories').select('id, name, kind, active').eq('wallet_id', w).order('sort_order'),
      db.from('tags').select('id, name, active').eq('wallet_id', w).order('name'),
      db.from('transactions').select('id, date, amount, tip, merchant, note, account_id, category_id, created_at, transaction_tags (tag_id)')
        .eq('wallet_id', w).is('deleted_at', null).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(50)
    ]);
    results.forEach(function (r) { if (r.error) throw r.error; });
    state.members = results[0].data;
    state.accounts = results[1].data;
    state.balances = {};
    results[2].data.forEach(function (b) { state.balances[b.account_id] = Number(b.balance); });
    state.categories = results[3].data;
    state.tags = results[4].data;
    state.transactions = results[5].data;
  }

  async function load() {
    message('');
    try {
      var members = await db.from('wallet_members').select('wallet_id, display_name, role, wallets (id, name)').eq('user_id', state.user.id).limit(1);
      if (members.error) throw members.error;
      if (!members.data.length) { show(viewNewWallet()); return; }
      state.member = members.data[0];
      state.wallet = members.data[0].wallets;
      await loadData();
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
