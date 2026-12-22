// Portofelul comun: login, creare portofel, cheltuieli cu etichete, conturi cu sold.
// Datele stau in Supabase; ce vede fiecare utilizator este hotarat de politicile din baza de date.
(function (B) {
  'use strict';

  var db = window.supabase.createClient(B.config.supabaseUrl, B.config.supabaseKey);
  var state = {
    user: null, wallet: null, member: null, members: [], accounts: [], balances: {}, categories: [], tags: [],
    transactions: [], monthTx: [], importCount: 0, importPlan: null, busy: false, editingAccount: null, // null = inchis, 'new' = cont nou, altfel id-ul contului
    editingTx: null, // id-ul miscarii aflate in corectare
    formKind: 'expense', // felul ales in formular: expense / income / transfer
    draftTags: {} // etichetele bifate in formularul de cheltuiala
  };
  var $ = function (id) { return document.getElementById(id); };
  var WALLET_KEY = 'buget-portofel'; // portofelul ales pe acest dispozitiv (cand utilizatorul are mai multe); citit si de ui.js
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
  // Portofelul deschis poate fi personal (conturi, solduri) sau de grup (js/grup.js, cheltuieli impartite intre prieteni).
  function isGroup() { return !!state.wallet && state.wallet.kind === 'group'; }
  var groupScreen = null;
  function grp() {
    return groupScreen || (groupScreen = B.grup.screen({
      db: db, state: state, el: el, field: field, add: add, show: show, message: message, explain: explain, today: today,
      parseAmount: parseAmount, uuid: uuid, nf2: nf2, refresh: refresh, reload: load, walletBar: walletBar,
      passwordCard: passwordCard, walletKey: WALLET_KEY
    }));
  }
  // ... sau de timp (js/pontaj.js, pontajul zilnic).
  function isTime() { return !!state.wallet && state.wallet.kind === 'time'; }
  var timeScreen = null;
  function tm() {
    return timeScreen || (timeScreen = B.pontaj.screen({
      db: db, state: state, el: el, field: field, add: add, show: show, message: message, explain: explain, today: today,
      parseAmount: parseAmount, uuid: uuid, nf2: nf2, refresh: refresh, reload: load, walletBar: walletBar,
      passwordCard: passwordCard, membersCard: membersCard, walletKey: WALLET_KEY
    }));
  }
  function render() { show(isGroup() ? grp().view() : isTime() ? tm().view() : state.all ? viewAll() : viewMain()); }
  async function refresh(text) {
    if (isGroup()) await grp().load(); else if (isTime()) await tm().load(); else await loadData();
    render();
    if (text) message(text);
  }

  // ---------------------------------------------------------------- login
  function viewLogin(sentTo) {
    if (sentTo) {
      // Codul din e-mail se poate scrie pe orice dispozitiv si in orice browser; linkul merge doar unde este deschis.
      var code = el('input', { type: 'text', inputmode: 'numeric', autocomplete: 'one-time-code', required: true, maxlength: 10,
        pattern: '[0-9 ]{6,12}', placeholder: '123456', style: 'max-width:180px;letter-spacing:2px' });
      return el('section', { class: 'card start' },
        el('h2', null, 'Verifica e-mailul'),
        el('p', null, 'Am trimis un e-mail la ', el('strong', null, sentTo), '. Daca are un cod, scrie-l aici (merge pe orice dispozitiv, in orice browser); ' +
          'daca are doar un link, deschide-l pe acest dispozitiv, in acest browser.'),
        el('form', { class: 'form', onsubmit: async function (ev) {
          ev.preventDefault();
          message('');
          var res = await db.auth.verifyOtp({ email: sentTo, token: code.value.replace(/\s/g, ''), type: 'email' });
          if (res.error) return message('Codul nu a fost primit: ' + explain(res.error) + ' Daca a expirat, cere altul.', true);
          // sesiunea noua ajunge prin onAuthStateChange, care deschide portofelul
        } }, field('Codul din e-mail', code), el('button', { type: 'submit', class: 'primary' }, 'Intra')),
        el('p', { class: 'muted' }, 'Uita-te si in Spam. ' +
          'Dupa ce ai intrat, browserul tine minte sesiunea; nu e nevoie de cod la fiecare deschidere.'),
        el('button', { type: 'button', onclick: function () { show(viewLogin()); } }, 'Foloseste alta adresa sau cere alt cod'));
    }
    var email = el('input', { type: 'email', required: true, autocomplete: 'email', placeholder: 'adresa@exemplu.ro' });
    var password = el('input', { type: 'password', autocomplete: 'current-password', placeholder: 'parola' });
    async function sendLink() {
      message('');
      var address = email.value.trim();
      if (!email.checkValidity()) return message('Scrie intai adresa de e-mail.', true);
      var res = await db.auth.signInWithOtp({ email: address, options: { emailRedirectTo: location.origin + location.pathname } });
      if (res.error) return message(explain(res.error), true);
      show(viewLogin(address));
    }
    return el('section', { class: 'card start' },
      el('h2', null, 'Intra in portofel'),
      el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        message('');
        if (!password.value) return sendLink();
        var res = await db.auth.signInWithPassword({ email: email.value.trim(), password: password.value });
        if (res.error) {
          return message(/invalid login credentials/i.test(res.error.message)
            ? 'E-mailul sau parola nu se potrivesc. Daca nu ti-ai pus inca o parola sau ai uitat-o, foloseste „Trimite-mi un link de intrare”.'
            : explain(res.error), true);
        }
        // sesiunea noua ajunge prin onAuthStateChange, care deschide portofelul
      } }, field('E-mail', email), field('Parola', password), el('button', { type: 'submit', class: 'primary' }, 'Intra')),
      el('p', { class: 'muted' }, 'Prima data, sau daca ai uitat parola: lasa parola goala si cere un link pe e-mail. ',
        'Dupa ce ai intrat iti poti pune o parola din „Parola”, sus, si apoi intri cu ea pe orice dispozitiv.'),
      el('button', { type: 'button', onclick: sendLink }, 'Trimite-mi un link de intrare'));
  }

  // ---------------------------------------------------------------- parola
  // Parola se pune sau se schimba dupa ce utilizatorul a intrat (cu link sau cu parola veche).
  function passwordCard() {
    var p1 = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
    var p2 = el('input', { type: 'password', autocomplete: 'new-password', required: true, minlength: 8 });
    return el('section', { class: 'card', id: 'parola' },
      el('h2', null, 'Parola ta'),
      el('p', { class: 'muted' }, 'Cu o parola intri pe orice dispozitiv cu e-mailul si parola, fara sa mai astepti un e-mail. ' +
        'Linkul pe e-mail ramane valabil, de exemplu daca uiti parola. Cel putin 8 caractere.'),
      el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        message('');
        if (p1.value !== p2.value) return message('Cele doua parole nu sunt la fel.', true);
        if (p1.value.length < 8) return message('Parola trebuie sa aiba cel putin 8 caractere.', true);
        var res = await db.auth.updateUser({ password: p1.value });
        if (res.error) {
          return message(/same_password|different from the old/i.test(res.error.code + ' ' + res.error.message) ? 'Aceasta este deja parola ta.'
            : /reauthentication|recent/i.test(res.error.message) ? 'Pentru schimbare, iesi din cont, intra din nou cu link pe e-mail si reincearca.'
            : explain(res.error), true);
        }
        state.showPassword = false;
        render();
        message('Parola a fost salvata. De acum poti intra cu e-mailul si parola pe orice dispozitiv.');
      } }, field('Parola noua', p1), field('Inca o data', p2),
        el('button', { type: 'submit', class: 'primary' }, 'Salveaza parola'), ' ',
        el('button', { type: 'button', onclick: function () { state.showPassword = false; render(); } }, 'Renunta')));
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
      } }, field('Numele portofelului', name), field('Numele tau', me), el('button', { type: 'submit', class: 'primary' }, 'Creeaza')),
      el('h2', { style: 'margin-top:24px' }, 'Sau un grup cu prietenii'),
      el('p', null, 'Pentru cheltuieli comune (iesiri in oras, o excursie): cine a platit, intre cine se imparte si cine cui datoreaza.'),
      newGroupForm(''),
      el('h2', { style: 'margin-top:24px' }, 'Sau un pontaj'),
      el('p', null, 'Pentru timpul lucrat: bifezi in fiecare zi norma, corectezi orele cand difera si vezi suplimentarul.'),
      newTimeForm(''));
  }

  // ---------------------------------------------------------------- alegerea portofelului si grup nou
  function newGroupForm(myName) {
    var name = el('input', { type: 'text', required: true, maxlength: 60, placeholder: 'ex. Excursia la munte 2024' });
    var me = el('input', { type: 'text', required: true, maxlength: 40, value: myName || null, placeholder: 'cum apari in grup' });
    var currency = el('select', null, options(CURRENCIES.map(function (c) { return [c, c]; }), 'RON'));
    return el('form', { class: 'form boxed', onsubmit: async function (ev) {
      ev.preventDefault();
      if (state.busy) return;
      state.busy = true; message('');
      try {
        var res = await db.rpc('create_group', { p_name: name.value, p_display_name: me.value, p_currency: currency.value });
        if (res.error) throw res.error;
        try { window.localStorage.setItem(WALLET_KEY, res.data); } catch (e) { /* fara stocare locala */ }
        state.newGroup = false;
        await load(res.data);
        message('Grupul „' + name.value.trim() + '” a fost creat. Adauga participantii din cardul „Participanti”.');
      } catch (err) { message(explain(err), true); } finally { state.busy = false; }
    } }, field('Numele grupului', name), field('Numele tau in grup', me), field('Moneda', currency),
      el('button', { type: 'submit', class: 'primary' }, 'Creeaza grupul'));
  }

  // Portofel de timp nou: norma pe zi, tariful (optional) si ora de inceput merg in prima perioada de configurare.
  function newTimeForm(myName) {
    var name = el('input', { type: 'text', required: true, maxlength: 60, placeholder: 'ex. Pontaj 2027' });
    var me = el('input', { type: 'text', required: true, maxlength: 40, value: myName || null, placeholder: 'cum apari in portofel' });
    var currency = el('select', null, options(CURRENCIES.map(function (c) { return [c, c]; }), 'RON'));
    var norm = el('input', { type: 'text', required: true, autocomplete: 'off', value: '4:00', placeholder: 'ex. 4:00' });
    var rate = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'optional' });
    var start = B.pontaj.clockInput(el, '10:00');
    return el('form', { class: 'form boxed', onsubmit: async function (ev) {
      ev.preventDefault();
      if (state.busy) return;
      var minutes = B.pontaj.parseDuration(norm.value);
      if (minutes === null || minutes < 1) return message('Norma pe zi nu este valida. Exemple: 4:00, 8:00, 6:30.', true);
      var r = rate.value.trim() ? parseAmount(rate.value) : null;
      if (rate.value.trim() && (r === null || r < 0)) return message('Tariful pe ora nu este valid. Exemplu: 50,00', true);
      var startMin = B.pontaj.parseClock(start.value);
      if (start.value.trim() && startMin === null) return message('Ora de inceput nu este valida. Exemple: 10:00, 9:30.', true);
      state.busy = true; message('');
      try {
        var res = await db.rpc('create_time_wallet', { p_name: name.value, p_display_name: me.value, p_currency: currency.value,
          p_day_minutes: minutes, p_hourly_rate: r, p_start_time: startMin === null ? null : B.pontaj.minToTime(startMin) });
        if (res.error) throw res.error;
        try { window.localStorage.setItem(WALLET_KEY, res.data); } catch (e) { /* fara stocare locala */ }
        state.newTime = false;
        await load(res.data);
        message('Portofelul de timp „' + name.value.trim() + '” a fost creat. Norma si tariful se schimba din cardul „Configurare”.');
      } catch (err) { message(explain(err), true); } finally { state.busy = false; }
    } }, field('Numele portofelului', name), field('Numele tau', me), B.pontaj.stepper(el, 'Norma pe zi (ore:minute)', norm, false),
      field('Tarif pe ora (optional)', rate), field('Moneda tarifului', currency), B.pontaj.stepper(el, 'Ziua incepe de obicei la', start, true),
      el('button', { type: 'submit', class: 'primary' }, 'Creeaza pontajul'));
  }

  // Numele portofelului deschis (personal, grup sau pontaj), schimbat de un administrator; se vede in jurnal.
  function renameForm() {
    var w = state.wallet, kind = w.kind === 'group' ? 'grupului' : w.kind === 'time' ? 'portofelului de timp' : 'portofelului';
    var name = el('input', { type: 'text', required: true, maxlength: 60, value: w.name });
    return el('form', { class: 'form boxed', onsubmit: async function (ev) {
      ev.preventDefault();
      if (state.busy) return;
      var v = name.value.trim();
      if (!v) return message('Numele nu poate fi gol.', true);
      if (v === w.name) { state.renaming = false; render(); return; }
      state.busy = true; message('');
      try {
        var res = await db.from('wallets').update({ name: v }).eq('id', w.id).select('id, name');
        if (res.error) throw res.error;
        if (!res.data || !res.data.length) throw new Error('Baza nu a primit noul nume.');
        w.name = v;
        (state.memberships || []).forEach(function (m) { if (m.wallet_id === w.id && m.wallets) m.wallets.name = v; });
        state.renaming = false;
        render();
        message('Numele ' + kind + ' este acum „' + v + '”.');
      } catch (err) { message(explain(err), true); } finally { state.busy = false; }
    } }, field('Numele nou al ' + kind, name),
      el('button', { type: 'submit', class: 'primary' }, 'Salveaza numele'));
  }

  function walletBar() {
    var list = state.memberships || [];
    var label = function (w) { return w.name + (w.kind === 'group' ? ' (grup)' : w.kind === 'time' ? ' (pontaj)' : ''); };
    return el('section', { class: 'card', id: 'portofele' },
      el('div', { class: 'row' },
        list.length > 1
          ? el('label', { class: 'row' }, el('span', null, 'Portofel'), el('select', { 'aria-label': 'Portofelul deschis', onchange: function (ev) {
            state.renaming = false;
            try { window.localStorage.setItem(WALLET_KEY, ev.target.value); } catch (e) { /* fara stocare locala */ }
            load(ev.target.value);
          } }, list.map(function (m) { return el('option', { value: m.wallet_id, selected: m.wallet_id === state.wallet.id }, label(m.wallets)); })))
          : el('strong', null, label(state.wallet)),
        el('button', { type: 'button', 'aria-expanded': state.newGroup ? 'true' : 'false', onclick: function () { state.newGroup = !state.newGroup; state.newTime = false; state.renaming = false; message(''); render(); } },
          state.newGroup ? 'Renunta la grupul nou' : '+ Grup nou'),
        el('button', { type: 'button', 'aria-expanded': state.newTime ? 'true' : 'false', onclick: function () { state.newTime = !state.newTime; state.newGroup = false; state.renaming = false; message(''); render(); } },
          state.newTime ? 'Renunta la pontajul nou' : '+ Pontaj nou'),
        state.member && state.member.role === 'admin' ? el('button', { type: 'button', 'aria-expanded': state.renaming ? 'true' : 'false', onclick: function () {
          state.renaming = !state.renaming; state.newGroup = false; state.newTime = false; message(''); render();
        } }, state.renaming ? 'Renunta la redenumire' : 'Redenumeste') : null),
      state.renaming ? renameForm() : null,
      state.newGroup ? newGroupForm(state.member ? state.member.display_name : '') : null,
      state.newTime ? newTimeForm(state.member ? state.member.display_name : '') : null);
  }
  // ---------------------------------------------------------------- miscare noua (cheltuiala / venit / transfer)
  // Acelasi formular serveste la adaugare si la corectarea unei miscari existente (state.editingTx).
  var KINDS = [['expense', 'Cheltuiala'], ['income', 'Venit'], ['transfer', 'Transfer']];
  function kindName(kind) { return KINDS.filter(function (k) { return k[0] === kind; })[0][1].toLowerCase(); }
  function accountById(id) { return state.accounts.filter(function (a) { return a.id === id; })[0] || null; }

  function entryCard() {
    var tx = state.editingTx ? txPool().filter(function (t) { return t.id === state.editingTx; })[0] : null;
    var kind = tx ? tx.kind : state.formKind;
    var isTransfer = kind === 'transfer', isExpense = kind === 'expense';
    var usable = function (id) { return function (a) { return a.active || (tx && id && tx[id] === a.id); }; };
    var accountOptions = function (id) {
      return state.accounts.filter(usable(id)).map(function (a) {
        return el('option', { value: a.id, selected: !!tx && tx[id] === a.id }, a.name + ' (' + a.currency + ')');
      });
    };
    var active = state.accounts.filter(function (a) { return a.active; });
    var cats = state.categories.filter(function (c) { return c.kind === kind && (c.active || (tx && tx.category_id === c.id)); });
    var text = function (n) { return String(n).replace('.', ','); };

    var amount = el('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '0,00', autocomplete: 'off', value: tx ? text(tx.amount) : null });
    var date = el('input', { type: 'date', required: true, value: tx ? tx.date : today() });
    var category = el('select', { required: true }, cats.map(function (c) { return el('option', { value: c.id, selected: !!tx && tx.category_id === c.id }, c.name); }));
    var account = el('select', { required: true }, accountOptions('account_id'));
    var toAccount = el('select', { required: true }, accountOptions('to_account_id'));
    if (isTransfer && !tx && toAccount.options.length > 1) toAccount.selectedIndex = 1;
    var toAmount = el('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', value: tx && tx.to_amount !== null && tx.to_amount !== undefined ? text(tx.to_amount) : null });
    var toAmountLabel = el('span', null, 'Suma primita');
    var toAmountField = el('label', { class: 'field' }, toAmountLabel, toAmount);
    var merchant = el('input', { type: 'text', maxlength: 80, placeholder: isExpense ? 'unde (optional)' : 'de la cine (optional)', value: tx ? tx.merchant : null });
    var tip = el('input', { type: 'text', inputmode: 'decimal', placeholder: '0,00', autocomplete: 'off', value: tx && Number(tx.tip) ? text(tx.tip) : null });
    var note = el('input', { type: 'text', maxlength: 200, placeholder: 'nota (optional)', value: tx ? tx.note : null });
    var newTag = el('input', { type: 'text', maxlength: 40, placeholder: 'eticheta noua (optional)', autocomplete: 'off' });
    var save = el('button', { type: 'submit', class: 'primary' }, tx ? 'Salveaza corectura' : 'Salveaza');
    var cancel = tx ? el('button', { type: 'button', onclick: function () { state.editingTx = null; state.draftTags = {}; render(); } }, 'Renunta') : null;

    // „Suma primita” apare doar la transfer intre conturi cu monede diferite.
    function differentCurrencies() {
      var from = accountById(account.value), to = accountById(toAccount.value);
      return !!from && !!to && from.currency !== to.currency;
    }
    function syncToAmount() {
      var to = accountById(toAccount.value);
      toAmountField.hidden = !(isTransfer && differentCurrencies());
      toAmountLabel.textContent = 'Suma primita' + (to ? ' (' + to.currency + ')' : '');
    }
    account.addEventListener('change', syncToAmount); toAccount.addEventListener('change', syncToAmount);
    syncToAmount();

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
      var value = parseAmount(amount.value), tipValue = isExpense && tip.value.trim() ? parseAmount(tip.value) : 0;
      if (value === null || value === 0) return message('Suma nu este valida. Exemplu: 45,90', true);
      if (tipValue === null || tipValue < 0) return message('Bacsisul nu este valid. Exemplu: 5', true);
      var received = null;
      if (isTransfer) {
        if (value < 0) return message('La transfer suma trebuie sa fie pozitiva.', true);
        if (account.value === toAccount.value) return message('Alege doua conturi diferite pentru transfer.', true);
        if (differentCurrencies()) {
          received = parseAmount(toAmount.value);
          if (received === null || received <= 0) return message('Conturile au monede diferite: completeaza suma primita in contul de destinatie.', true);
        }
      }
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
          date: date.value, account_id: account.value, amount: value, tip: tipValue,
          category_id: isTransfer ? null : category.value,
          to_account_id: isTransfer ? toAccount.value : null, to_amount: received,
          merchant: isTransfer ? null : (merchant.value.trim() || null), note: note.value.trim() || null
        };
        var id = tx ? tx.id : uuid(), had = tx ? (tx.transaction_tags || []).map(function (x) { return x.tag_id; }) : [];
        var res = tx
          ? await db.from('transactions').update(row).eq('id', id)
          : await db.from('transactions').insert(Object.assign({ id: id, wallet_id: state.wallet.id, kind: kind }, row));
        if (res.error) throw res.error;
        // Etichetele: se sterg legaturile debifate si se adauga cele noi.
        var toRemove = had.filter(function (t) { return tagIds.indexOf(t) < 0; });
        var toAdd = tagIds.filter(function (t) { return had.indexOf(t) < 0; });
        if (toRemove.length) {
          var gone = await db.from('transaction_tags').delete().eq('transaction_id', id).in('tag_id', toRemove);
          if (gone.error) throw new Error('Miscarea a fost salvata, dar etichetele nu: ' + explain(gone.error));
        }
        if (toAdd.length) {
          var links = await db.from('transaction_tags').insert(toAdd.map(function (t) { return { wallet_id: state.wallet.id, transaction_id: id, tag_id: t }; }));
          if (links.error) throw new Error('Miscarea a fost salvata, dar etichetele nu: ' + explain(links.error));
        }
        state.draftTags = {}; state.editingTx = null;
        await refresh((tx ? 'Corectat: ' : 'Salvat: ') + kindName(kind) + ' ' + nf2.format(value) + '.');
      } catch (err) {
        message(explain(err), true);
        try { await loadData(); } catch (ignore) { /* mesajul de eroare ramane cel de sus */ }
      } finally {
        state.busy = false; save.disabled = false;
      }
    } },
      field('Suma', amount), field('Data', date),
      isTransfer ? null : field('Categorie', category),
      field(isTransfer ? 'Din contul' : isExpense ? 'Cont' : 'In contul', account),
      isTransfer ? field('In contul', toAccount) : null,
      isTransfer ? toAmountField : null,
      isTransfer ? null : field(isExpense ? 'Comerciant' : 'Sursa', merchant),
      isExpense ? field('Bacsis', tip) : null,
      field('Nota', note),
      el('div', { class: 'field wide' }, el('span', null, 'Etichete (oricate; atinge pentru a bifa)'), tagBox, newTag),
      save, cancel);

    // La corectare felul miscarii nu se schimba; la adaugare se alege de aici.
    var switcher = tx ? null : el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Felul miscarii' }, KINDS.map(function (k) {
      return el('button', { type: 'button', role: 'tab', 'aria-selected': k[0] === kind ? 'true' : 'false', onclick: function () {
        state.formKind = k[0]; show(viewMain());
      } }, k[1]);
    }));
    var blocked = !active.length ? 'Nu exista niciun cont activ. Adauga unul mai jos.'
      : isTransfer && !tx && active.length < 2 ? 'Pentru un transfer e nevoie de cel putin doua conturi active. Adauga inca unul mai jos.'
      : !isTransfer && !cats.length ? 'Nu exista categorii pentru acest fel de miscare.' : null;

    return el('section', { class: 'card', id: 'cheltuiala' },
      el('h2', null, tx ? 'Corecteaza: ' + kindName(kind) : 'Miscare noua'),
      el('p', { class: 'muted' }, 'Portofel: ' + state.wallet.name + ' · ' + state.member.display_name),
      switcher,
      blocked ? el('p', { class: 'note' }, blocked) : form);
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
      el('p', { class: 'muted' }, 'Sold = soldul de pornire, plus veniturile si transferurile primite, minus cheltuielile si transferurile plecate, din ziua soldului de pornire incoace.'),
      el('div', { class: 'scroll' }, el('table', null,
        el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Cont'), el('th', { scope: 'col', class: 'n' }, 'Sold'), el('th', { scope: 'col' }, ''))),
        el('tbody', null, rows))),
      editing || el('p', null, el('button', { type: 'button', onclick: function () { state.editingAccount = 'new'; show(viewMain()); } }, '+ Adauga un cont')));
  }

  // ---------------------------------------------------------------- lista
  var TX_FIRST = 8, TX_MORE = 15;
  var TX_COLS = 'id, kind, date, amount, tip, merchant, note, account_id, to_account_id, to_amount, category_id, created_at, transaction_tags (tag_id)';
  var MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
  // miscarile cunoscute paginii: cele mai noi 50 si, cand e deschis ecranul „Toate miscarile”, luna aleasa acolo
  function txPool() { return state.all ? state.all.rows.concat(state.all.found || [], state.transactions) : state.transactions; }
  function txNames() {
    var names = {}, tagNames = {}, currency = {};
    state.categories.forEach(function (c) { names[c.id] = c.name; });
    state.accounts.forEach(function (a) { names[a.id] = a.name; currency[a.id] = a.currency; });
    state.tags.forEach(function (t) { tagNames[t.id] = t.name; });
    return { names: names, tagNames: tagNames, currency: currency };
  }
  function txTags(t, L) { return (t.transaction_tags || []).map(function (x) { return L.tagNames[x.tag_id]; }).filter(Boolean); }
  function txSums(list) {
    var spent = 0, earned = 0;
    list.forEach(function (t) {
      if (t.kind === 'expense') spent += Number(t.amount) + Number(t.tip);
      else if (t.kind === 'income') earned += Number(t.amount);
    });
    return { spent: spent, earned: earned };
  }
  // Cautarea: fara majuscule si fara diacritice; fiecare cuvant scris trebuie sa apara undeva in textele miscarii.
  function plain(text) { return String(text === null || text === undefined ? '' : text).toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }
  function matches(texts, query) {
    var hay = plain(texts.join(' '));
    return plain(query).split(/\s+/).filter(Boolean).every(function (w) { return hay.indexOf(w) >= 0; });
  }
  function shiftMonth(month, by) {
    var n = Number(month.slice(0, 4)) * 12 + Number(month.slice(5, 7)) - 1 + by;
    return Math.floor(n / 12) + '-' + ('0' + (n % 12 + 1)).slice(-2);
  }

  function txRow(t, L) {
    var names = L.names, tags = txTags(t, L);
    var isTransfer = t.kind === 'transfer', isIncome = t.kind === 'income';
    var what = isTransfer ? 'Transfer' : (names[t.category_id] || '-');
    var where = isTransfer ? (names[t.account_id] || '-') + ' → ' + (names[t.to_account_id] || '-') : (names[t.account_id] || '-');
    var sign = isIncome ? '+' : isTransfer ? '' : '−';
    var label = kindName(t.kind) + ' de ' + nf2.format(Number(t.amount));
    return el('tr', null,
      el('td', null, t.date.slice(8) + '.' + t.date.slice(5, 7) + (L.year ? '.' + t.date.slice(0, 4) : '')),
      el('td', null, what, isIncome ? el('div', { class: 'muted' }, 'venit') : null,
        t.merchant ? el('div', { class: 'muted' }, t.merchant) : null, t.note ? el('div', { class: 'muted' }, t.note) : null,
        tags.length ? el('div', { class: 'chips' }, tags.map(function (n) { return el('span', { class: 'chip' }, n); })) : null),
      el('td', null, where),
      el('td', { class: 'n' }, sign + nf2.format(Number(t.amount)),
        Number(t.tip) ? el('div', { class: 'muted' }, '+ ' + nf2.format(Number(t.tip)) + ' bacsis') : null,
        isTransfer && t.to_amount !== null ? el('div', { class: 'muted' }, 'primit ' + nf2.format(Number(t.to_amount)) + ' ' + (L.currency[t.to_account_id] || '')) : null),
      el('td', { class: 'actions' }, el('button', { type: 'button', 'aria-label': 'Corecteaza: ' + label, onclick: function () {
        state.editingTx = t.id; state.draftTags = {};
        (t.transaction_tags || []).forEach(function (x) { state.draftTags[x.tag_id] = true; });
        message(''); render();
        var card = $('cheltuiala'); if (card) card.scrollIntoView({ block: 'start' });
      } }, 'Modifica'), el('button', { type: 'button', 'aria-label': 'Istoric: ' + label, onclick: function () {
        showHistory({ id: t.id, key: 'transaction_id', label: '„' + what + (t.merchant ? ', ' + t.merchant : '') + '” din ' + t.date.slice(8) + '.' + t.date.slice(5, 7) + '.' + t.date.slice(0, 4) });
      } }, 'Istoric'), el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge: ' + label, onclick: async function () {
        if (!window.confirm('Stergi: ' + label + '?')) return;
        var res = await db.from('transactions').update({ deleted_at: new Date().toISOString() }).eq('id', t.id);
        if (res.error) return message(explain(res.error), true);
        if (state.editingTx === t.id) state.editingTx = null;
        await refresh('Sters: ' + label + '.');
      } }, 'Sterge')));
  }
  function txTable(rows) {
    return el('div', { class: 'scroll' }, el('table', null,
      el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col' }, 'Ce'), el('th', { scope: 'col' }, 'Cont'),
        el('th', { scope: 'col', class: 'n' }, 'Suma'), el('th', { scope: 'col' }, ''))),
      el('tbody', null, rows)));
  }

  function listCard() {
    var month = today().slice(0, 7), L = txNames();
    var sums = txSums(state.transactions.filter(function (t) { return t.date.slice(0, 7) === month; }));

    // se arata cele mai noi TX_FIRST; „Mai multe” adauga cate TX_MORE, pana la cele incarcate (50); restul sunt in „Toate miscarile”
    var shown = Math.min(state.transactions.length, state.txShown || TX_FIRST), left = state.transactions.length - shown;
    var again = function (n) { state.txShown = n; show(viewMain()); };
    var rows = state.transactions.slice(0, shown).map(function (t) { return txRow(t, L); });

    return el('section', { class: 'card', id: 'miscari' },
      el('h2', null, 'Ultimele miscari'),
      el('p', { class: 'muted' }, 'Luna aceasta, din cele mai noi ' + state.transactions.length + ' miscari: cheltuit ' + nf2.format(sums.spent) + ' (cu bacsis), incasat ' + nf2.format(sums.earned) + '. Transferurile nu sunt nici cheltuieli, nici venituri.'),
      rows.length ? txTable(rows) : el('p', { class: 'muted' }, 'Nicio miscare inca. Adauga prima mai sus.'),
      rows.length ? el('div', { class: 'row', id: 'mai-multe' },
        left > 0 ? el('button', { type: 'button', onclick: function () { again(shown + TX_MORE); } }, 'Mai multe (inca ' + Math.min(TX_MORE, left) + ')') : null,
        shown > TX_FIRST ? el('button', { type: 'button', onclick: function () { again(TX_FIRST); } }, 'Mai putine') : null,
        el('button', { type: 'button', id: 'btn-toate', onclick: openAll }, 'Toate miscarile'),
        el('span', { class: 'muted' }, shown + ' din ' + state.transactions.length + (left > 0 || state.transactions.length < 50 ? '' : ' (cele mai noi 50)'))) : null);
  }

  // ---------------------------------------------------------------- ecranul „Toate miscarile”
  // Doar lista, pe luni, cu cautare; se cere bazei numai luna aleasa, deci pagina principala nu se lungeste.
  // state.all = { month: 'AAAA-LL', q: textul cautat, rows: miscarile lunii, first: data celei mai vechi miscari, history }
  async function loadAll() {
    var a = state.all, w = state.wallet.id, month = a.month;
    var jobs = [db.from('transactions').select(TX_COLS).eq('wallet_id', w).is('deleted_at', null)
      .gte('date', month + '-01').lt('date', shiftMonth(month, 1) + '-01')
      .order('date', { ascending: false }).order('created_at', { ascending: false }).limit(2000)];
    if (!a.first) jobs.push(db.from('transactions').select('date').eq('wallet_id', w).is('deleted_at', null).order('date').limit(1));
    var res = await Promise.all(jobs);
    if (res[0].error) throw res[0].error;
    if (state.all !== a || a.month !== month) return; // intre timp s-a ales alta luna sau s-a inchis ecranul
    a.rows = res[0].data;
    if (res[1] && !res[1].error) a.first = res[1].data.length ? res[1].data[0].date : today();
    if (a.everywhere) await loadFound();
  }
  // Cautarea peste toate lunile se face in baza: fiecare cuvant trebuie sa apara in comerciant sau in nota, ori sa fie
  // parte din numele categoriei sau al contului (acestea se potrivesc aici, dupa nume, si se trimit ca id-uri).
  // Etichetele nu intra in aceasta cautare. Se aduc cele mai noi FOUND_MAX potriviri.
  var FOUND_MAX = 200;
  async function loadFound() {
    var a = state.all, q = a.q;
    var words = q.toLowerCase().split(/\s+/).filter(Boolean);
    if (!a.everywhere || q.replace(/\s/g, '').length < 2) { a.found = null; return; }
    var req = db.from('transactions').select(TX_COLS).eq('wallet_id', state.wallet.id).is('deleted_at', null);
    words.forEach(function (w) {
      var ids = function (list) { return list.filter(function (x) { return plain(x.name).indexOf(plain(w)) >= 0; }).map(function (x) { return x.id; }); };
      // % si _ scrise de utilizator sunt litere, nu semne de cautare; apoi ghilimelele cerute de filtrul or=
      var pattern = '"%' + w.replace(/[\\%_]/g, '\\$&').replace(/[\\"]/g, '\\$&') + '%"';
      var parts = ['merchant.ilike.' + pattern, 'note.ilike.' + pattern];
      var cats = ids(state.categories), accounts = ids(state.accounts);
      if (cats.length) parts.push('category_id.in.(' + cats.join(',') + ')');
      if (accounts.length) parts.push('account_id.in.(' + accounts.join(',') + ')', 'to_account_id.in.(' + accounts.join(',') + ')');
      if ('transfer'.indexOf(plain(w)) === 0) parts.push('kind.eq.transfer');
      req = req.or(parts.join(','));
    });
    var res = await req.order('date', { ascending: false }).order('created_at', { ascending: false }).limit(FOUND_MAX);
    if (res.error) throw res.error;
    if (state.all !== a || a.q !== q || !a.everywhere) return; // intre timp s-a scris altceva
    a.found = res.data;
  }
  async function openAll() {
    state.all = { month: today().slice(0, 7), q: '', rows: [], first: null, history: false, everywhere: false, found: null };
    state.editingTx = null; state.draftTags = {};
    await goMonth(state.all.month);
    window.scrollTo(0, 0);
  }
  function closeAll() {
    state.all = null; state.editingTx = null; state.draftTags = {};
    message(''); render();
    var card = $('miscari'); if (card) card.scrollIntoView({ block: 'start' });
  }
  async function goMonth(month) {
    var a = state.all;
    a.month = month; message('');
    try { await loadAll(); } catch (err) { a.rows = []; message(explain(err), true); }
    if (state.all === a && a.month === month) render();
  }
  function allCard() {
    var a = state.all, L = txNames(), now = today().slice(0, 7);
    var title = MONTHS[Number(a.month.slice(5, 7)) - 1] + ' ' + a.month.slice(0, 4);
    var firstYear = Math.min(Number((a.first || today()).slice(0, 4)), Number(a.month.slice(0, 4)));
    var lastYear = Math.max(Number(now.slice(0, 4)), Number(a.month.slice(0, 4)));
    var years = [];
    for (var y = lastYear; y >= firstYear; y--) years.push([String(y), String(y)]);
    var pickMonth = function () { goMonth(yearSel.value + '-' + monthSel.value); };
    var monthSel = el('select', { 'aria-label': 'Luna', onchange: pickMonth },
      options(MONTHS.map(function (m, i) { return [('0' + (i + 1)).slice(-2), m]; }), a.month.slice(5, 7)));
    var yearSel = el('select', { 'aria-label': 'Anul', onchange: pickMonth }, options(years, a.month.slice(0, 4)));

    // lista se reface pe loc la fiecare litera tastata, fara sa se redeseneze campul de cautare
    var body = el('div', { id: 'toate-lista' });
    function fill() {
      var global = a.everywhere && !!a.found; // rezultatele din toate lunile, deja filtrate de baza
      var list = global ? a.found : a.rows.filter(function (t) {
        return matches([L.names[t.category_id], t.kind === 'transfer' ? 'transfer' : '', t.merchant, t.note, L.names[t.account_id], L.names[t.to_account_id]].concat(txTags(t, L)), a.q);
      });
      var sums = txSums(list), filtered = list.length !== a.rows.length;
      var head = global
        ? (list.length === 1 ? '1 miscare gasita' : list.length + ' miscari gasite') + ' in toate lunile' + (list.length >= FOUND_MAX ? ' (cele mai noi ' + FOUND_MAX + '; scrie mai mult ca sa restrangi)' : '')
        : filtered ? list.length + ' din ' + a.rows.length + ' miscari se potrivesc cautarii' : title + ': ' + a.rows.length + (a.rows.length === 1 ? ' miscare' : ' miscari');
      L.year = global;
      body.textContent = '';
      add(body, [
        a.everywhere && !a.found ? el('p', { class: 'muted' }, 'Scrie cel putin doua litere ca sa cauti in toate lunile; pana atunci vezi ' + title + '.') : null,
        el('p', { class: 'muted', id: 'toate-suma' }, head + (list.length ? '; cheltuit ' + nf2.format(sums.spent) + ' (cu bacsis), incasat ' + nf2.format(sums.earned) + '.' : '.')),
        list.length ? txTable(list.map(function (t) { return txRow(t, L); }))
          : el('p', { class: 'muted' }, global ? 'Nicio miscare nu se potriveste cautarii, in nicio luna.'
            : a.rows.length ? 'Nicio miscare din ' + title + ' nu se potriveste cautarii.' : 'Nicio miscare in ' + title + '.'),
        !global && a.rows.length >= 2000 ? el('p', { class: 'note' }, 'Luna are peste 2000 de miscari; se arata cele mai noi 2000.') : null]);
    }
    // cautarea in baza porneste la o clipa dupa ultima litera, nu la fiecare
    var timer = null;
    async function find() {
      try { await loadFound(); } catch (err) { a.found = null; message(explain(err), true); }
      if (state.all === a) fill();
    }
    var search = el('input', { type: 'search', id: 'toate-cauta', placeholder: 'comerciant, nota, categorie, cont', autocomplete: 'off', value: a.q || null,
      oninput: function () {
        a.q = search.value; fill();
        if (a.everywhere) { clearTimeout(timer); timer = setTimeout(find, 350); }
      } });
    var everywhere = el('input', { type: 'checkbox', id: 'toate-peste', checked: a.everywhere, onchange: function () {
      a.everywhere = everywhere.checked; a.found = null; message('');
      monthRow.hidden = a.everywhere;
      if (a.everywhere) find(); else fill();
    } });
    var monthRow = el('div', { class: 'row', id: 'toate-luna', hidden: a.everywhere },
      el('button', { type: 'button', 'aria-label': 'Luna anterioara', onclick: function () { goMonth(shiftMonth(a.month, -1)); } }, '‹ Inapoi'),
      monthSel, yearSel,
      el('button', { type: 'button', 'aria-label': 'Luna urmatoare', onclick: function () { goMonth(shiftMonth(a.month, 1)); } }, 'Inainte ›'),
      a.month !== now ? el('button', { type: 'button', onclick: function () { goMonth(now); } }, 'Luna curenta') : null);
    fill();

    return el('section', { class: 'card', id: 'toate' },
      el('p', null, el('button', { type: 'button', onclick: closeAll }, '‹ Inapoi la portofel')),
      el('h2', null, 'Toate miscarile'),
      el('p', { class: 'muted' }, 'Portofel: ' + state.wallet.name + '. Cate o luna pe rand; cautarea priveste luna aleasa sau, daca bifezi, toate lunile.'),
      monthRow,
      el('label', { class: 'field wide' }, el('span', null, 'Cauta'), search),
      el('label', { class: 'check', id: 'toate-unde' }, everywhere, ' cauta in toate lunile, nu doar in cea aleasa'),
      body);
  }
  function viewAll() {
    return [state.showPassword ? passwordCard() : null, state.editingTx ? entryCard() : null, allCard(), state.all.history ? journalCard() : null];
  }

  // ---------------------------------------------------------------- grafice
  // Cum se impart banii pe conturi (cate un inel pe moneda) si cheltuielile lunii curente pe categorii si pe etichete.
  function chartsCard() {
    var C = B.charts;
    if (!C) return null;
    var parts = [], currencyOf = {};
    state.accounts.forEach(function (a) { currencyOf[a.id] = a.currency; });

    var byCurrency = {};
    state.accounts.forEach(function (a, i) {
      var bal = state.balances[a.id] || 0;
      if (bal > 0) (byCurrency[a.currency] || (byCurrency[a.currency] = [])).push({ name: a.name, value: bal, i: i });
    });
    Object.keys(byCurrency).sort().forEach(function (cur) {
      var list = byCurrency[cur];
      if (list.length < 2) return; // un singur cont: numarul din tabel spune deja tot
      list.sort(function (a, b) { return b.value - a.value; });
      var items = list.slice(0, 7).map(function (x) { return { name: x.name, value: x.value, color: C.COLORS[x.i % 8] }; });
      var rest = list.slice(7).reduce(function (t, x) { return t + x.value; }, 0);
      if (list.length <= 8 && list.length > 7) { items.push({ name: list[7].name, value: list[7].value, color: C.COLORS[list[7].i % 8] }); rest = 0; }
      if (rest > 0) items.push({ name: 'Alte conturi', value: rest, color: C.OTHER });
      parts.push(el('div', null, el('h3', null, 'Unde sunt banii, ' + cur),
        C.donut({ title: 'Solduri pe conturi, ' + cur, items: items, unit: cur, centerLabel: 'total' })));
    });

    // Cheltuielile lunii, in moneda in care s-a cheltuit cel mai des.
    var month = today().slice(0, 7), counts = {};
    var expenses = state.monthTx.filter(function (t) { return t.kind === 'expense' && t.date.slice(0, 7) === month; });
    expenses.forEach(function (t) { var c = currencyOf[t.account_id] || 'RON'; counts[c] = (counts[c] || 0) + 1; });
    var cur = Object.keys(counts).sort(function (a, b) { return counts[b] - counts[a]; })[0];
    if (cur) {
      var perCat = {}, perTag = {}, expenseCats = state.categories.filter(function (c) { return c.kind === 'expense'; });
      expenses.forEach(function (t) {
        if ((currencyOf[t.account_id] || 'RON') !== cur) return;
        var v = Number(t.amount) + Number(t.tip);
        perCat[t.category_id] = (perCat[t.category_id] || 0) + v;
        (t.transaction_tags || []).forEach(function (x) { perTag[x.tag_id] = (perTag[x.tag_id] || 0) + v; });
      });
      var catItems = [], other = 0;
      expenseCats.forEach(function (c, i) {
        if (!(perCat[c.id] > 0)) return;
        if (i < 7) catItems.push({ name: c.name, value: perCat[c.id], color: C.COLORS[i] }); else other += perCat[c.id];
      });
      if (other > 0) catItems.push({ name: 'Altele', value: other, color: C.OTHER });
      if (catItems.length) {
        parts.push(el('div', null, el('h3', null, 'Cheltuieli luna aceasta, pe categorii'),
          C.donut({ title: 'Cheltuieli luna aceasta pe categorii, ' + cur, items: catItems, unit: cur, centerLabel: 'cheltuit' })));
      }
      var tagItems = state.tags.filter(function (t) { return perTag[t.id] > 0; })
        .map(function (t) { return { name: t.name, value: perTag[t.id] }; }).sort(function (a, b) { return b.value - a.value; });
      if (tagItems.length) {
        parts.push(el('div', null, el('h3', null, 'Cheltuieli luna aceasta, pe etichete'),
          el('p', { class: 'muted' }, 'O cheltuiala cu doua etichete apare la amandoua, deci barele nu se aduna la total.'),
          C.hbars({ items: tagItems, unit: cur })));
      }
    }
    // Cardul ramane mereu vizibil: cand nu are ce desena spune de ce, in loc sa dispara.
    var missing = [];
    if (!cur) missing.push('nicio cheltuiala introdusa luna aceasta');
    if (!Object.keys(byCurrency).some(function (c) { return byCurrency[c].length >= 2; })) missing.push('mai putin de doua conturi cu bani in aceeasi moneda');
    return el('section', { class: 'card', id: 'grafice' }, el('h2', null, 'Grafice'),
      el('p', null, el('a', { href: 'index.html?sursa=portofel&tab=luna&excel' }, 'Luna ca in Excel (cu scriere)'), ' · ',
        el('a', { href: 'index.html?sursa=portofel&tab=grafice' }, 'Toate graficele si situatiile'), ' (pe tot istoricul, inclusiv ce a venit din import)'),
      parts.length
        ? [el('p', { class: 'muted' }, 'Aici: soldurile de azi si luna curenta. Cheltuielile includ bacsisul. Transferurile intre conturi nu sunt cheltuieli.'), el('div', { class: 'two' }, parts)]
        : null,
      missing.length ? el('p', { class: 'muted' }, (parts.length ? 'Lipsesc de aici: ' : 'Aici apar soldurile de azi si cheltuielile lunii curente, dar deocamdata nu e nimic de desenat: ') + missing.join('; ') + '.') : null);
  }

  // ---------------------------------------------------------------- import din xlsx
  function setImportPlan(d, name) {
    var p = B.importer.plan(d), keys = B.importer.accountKeys(p), choice = {}, names = {};
    keys.forEach(function (k) {
      var same = state.accounts.filter(function (a) { return a.name.toLowerCase() === k.suggest.toLowerCase(); })[0];
      choice[k.key] = same ? same.id : 'new';
      names[k.key] = k.suggest;
    });
    state.importPlan = { p: p, name: name, keys: keys, choice: choice, names: names };
  }

  function importCard() {
    var I = B.importer;
    if (!I || !B.chelt) return null;
    var ip = state.importPlan, nf0 = new Intl.NumberFormat('ro-RO');
    function newName(k) { return (ip.names[k.key] || '').trim(); }
    var progress = el('p', { class: 'muted', role: 'status' });

    async function readFile(file) {
      if (!file) return;
      message('');
      try {
        var wb = await B.xlsx.readWorkbook(await file.arrayBuffer(), 'chelt');
        setImportPlan(B.chelt.analyze(wb), file.name);
        if (state.importCount > 0) {
          // importul exista deja: din foaie se pot adauga doar veniturile care lipsesc (contul propus = cel folosit pana acum)
          var np = state.importPlan, miss = await I.findMissingIncomes(db, state.wallet.id, np.p);
          np.missing = miss;
          Object.keys(miss.guess).forEach(function (k) {
            if (state.accounts.some(function (a) { return a.id === miss.guess[k]; })) np.choice[k] = miss.guess[k];
          });
        }
        show(viewMain());
        $('import').scrollIntoView({ block: 'start' });
      } catch (err) { message('Fisierul nu a putut fi citit: ' + (err && err.message ? err.message : err), true); }
    }
    async function doImport() {
      if (state.busy) return;
      var mapping = {};
      ip.keys.forEach(function (k) {
        var v = ip.choice[k.key];
        mapping[k.key] = v === '' ? null : v === 'new' ? { create: newName(k), type: k.type } : { id: v };
      });
      var empty = ip.keys.filter(function (k) { return ip.choice[k.key] === 'new' && !newName(k); });
      if (empty.length) return message('Scrie numele contului nou pentru: ' + empty.map(function (k) { return k.label; }).join('; ') + '.', true);
      state.busy = true; message('');
      try {
        var res = await I.run(db, state.wallet.id, ip.p, mapping, function (done, total) {
          progress.textContent = 'Scriu miscarile: ' + nf0.format(done) + ' din ' + nf0.format(total) + '...';
        }, { file: ip.name });
        state.importPlan = null;
        await refresh('Import terminat: ' + nf0.format(res.count) + ' miscari si ' + nf0.format(res.snapshots) + ' constatari lunare.');
      } catch (err) {
        await refresh();
        message(explain(err) + ' Importul s-a oprit inainte de sfarsit: apasa „Sterge tot ce a venit din import” si reia-l.', true);
      } finally { state.busy = false; }
    }
    async function doAdd() {
      if (state.busy) return;
      var miss = ip.missing, mapping = {};
      var keys = ip.keys.filter(function (k) { return miss.counts[k.key]; });
      keys.forEach(function (k) {
        var v = ip.choice[k.key];
        mapping[k.key] = v === '' ? null : v === 'new' ? { create: newName(k), type: k.type } : { id: v };
      });
      var empty = keys.filter(function (k) { return ip.choice[k.key] === 'new' && !newName(k); });
      if (empty.length) return message('Scrie numele contului nou pentru: ' + empty.map(function (k) { return k.label; }).join('; ') + '.', true);
      state.busy = true; message('');
      try {
        var res = await I.addIncomes(db, state.wallet.id, miss, mapping, { file: ip.name });
        state.importPlan = null;
        await refresh('Adaugate ' + nf0.format(res.count) + ' venituri din foaie. Restul miscarilor importate nu s-a schimbat.');
      } catch (err) {
        await refresh();
        message(explain(err) + ' Incarca din nou fisierul: iti arat ce venituri mai lipsesc.', true);
      } finally { state.busy = false; }
    }
    async function doRemove() {
      if (state.busy) return;
      if (!window.confirm('Stergi definitiv cele ' + nf0.format(state.importCount) + ' miscari venite din import, impreuna cu soldurile lunare aduse din foaie? Cele introduse de mana raman. Conturile ramase goale ti le arat apoi, ca sa le poti sterge.')) return;
      state.busy = true; message('');
      try {
        var n = await I.remove(db, state.wallet.id);
        await refresh('Sterse ' + nf0.format(n) + ' miscari venite din import.');
      } catch (err) { message(explain(err), true); } finally { state.busy = false; }
    }

    // Dupa stergerea importului raman conturile pe care le crease; aici pot fi sterse odata, ca importul nou sa nu le dubleze.
    function emptyAccountsBox() {
      var list = state.emptyAccounts || [];
      if (state.importCount > 0 || !list.length) return null;
      var boxes = list.map(function (a) { return el('input', { type: 'checkbox', checked: true, value: a.id }); });
      async function doClean() {
        if (state.busy) return;
        var ids = boxes.filter(function (b) { return b.checked; }).map(function (b) { return b.value; });
        if (!ids.length) return message('Bifeaza conturile de sters.', true);
        if (!window.confirm('Stergi ' + ids.length + ' conturi fara nicio miscare?')) return;
        state.busy = true; message('');
        try {
          var res = await db.from('accounts').update({ deleted_at: new Date().toISOString() }).in('id', ids);
          if (res.error) throw res.error;
          await refresh('Sterse ' + ids.length + ' conturi goale.');
        } catch (err) { message(explain(err), true); } finally { state.busy = false; }
      }
      return el('div', { class: 'note' },
        el('p', null, el('strong', null, list.length + (list.length === 1 ? ' cont nu are' : ' conturi nu au') + ' nicio miscare si sold de pornire 0'),
          ' (de obicei raman de la un import sters). Sterge-le inainte de importul nou, ca sa nu ai conturi dublate; ' +
          'debifeaza-le pe cele pe care vrei sa le pastrezi.'),
        el('ul', { style: 'list-style:none;padding-left:0' }, list.map(function (a, i) {
          return el('li', null, el('label', null, boxes[i], ' ' + a.name + ' (' + a.currency + (a.active ? '' : ', inactiv') + ')'));
        })),
        el('p', null, el('button', { type: 'button', class: 'danger', onclick: doClean }, 'Sterge conturile bifate')));
    }

    var body = [
      el('p', { class: 'muted' }, 'Aduce in portofel istoricul din foaia de buget: cheltuielile (fiecare plata din formula devine o miscare), ' +
        'veniturile si transferurile. Miscarile importate raman marcate si pot fi sterse toate odata, ca importul sa poata fi reluat.'),
      state.importCount > 0 ? el('p', null, 'In portofel sunt ', el('strong', null, nf0.format(state.importCount)), ' miscari venite din import. ',
        el('button', { type: 'button', class: 'danger', onclick: doRemove }, 'Sterge tot ce a venit din import')) : null,
      state.importCount > 0 && !ip ? el('p', { class: 'muted' }, 'Daca incarci din nou foaia, iti arat veniturile din ea care lipsesc din portofel si le poti adauga doar pe ele, fara sa reiei importul.') : null,
      emptyAccountsBox(),
      el('label', { class: 'field', style: 'max-width:420px' }, 'Fisierul xlsx (este citit in browser; in baza ajung doar miscarile)',
        el('input', { type: 'file', accept: '.xlsx', onchange: function (ev) { readFile(ev.target.files[0]); } }))
    ];

    if (ip) {
      var s = ip.p.stats, total = ip.p.movements.length;
      var adding = !!ip.missing, missN = adding ? ip.missing.movements.length : 0;
      var keysShown = !adding ? ip.keys : ip.keys.filter(function (k) { return ip.missing.counts[k.key]; }).map(function (k) {
        var c = {}; Object.keys(k).forEach(function (x) { c[x] = k[x]; }); c.count = ip.missing.counts[k.key]; return c;
      });
      var options = function (k) {
        return [el('option', { value: 'new', selected: ip.choice[k.key] === 'new' }, 'cont nou, cu numele de alaturi'),
          el('option', { value: '', selected: ip.choice[k.key] === '' }, ip.p.names.unassigned)].concat(
          state.accounts.map(function (a) { return el('option', { value: a.id, selected: ip.choice[k.key] === a.id }, a.name + ' (' + a.currency + ')'); }));
      };
      if (adding) {
        var mk = Object.keys(ip.missing.months).sort();
        body.push(
          el('h3', null, 'Venituri din „' + ip.name + '” care lipsesc din portofel'),
          missN
            ? el('p', null, el('strong', null, nf0.format(missN) + (missN === 1 ? ' venit' : ' venituri')), ' din foaie nu ' + (missN === 1 ? 'este' : 'sunt') + ' in portofel, in ' +
                nf0.format(mk.length) + (mk.length === 1 ? ' luna' : ' luni') + ' (' + mk[0] + (mk.length > 1 ? ' … ' + mk[mk.length - 1] : '') + '). ' +
                'Se adauga doar ele: miscarile importate deja, cu modificarile tale si legaturile cu extrasele, raman neatinse.')
            : el('p', null, el('span', { class: 'status ok' }, '✓ Toate veniturile din foaie sunt deja in portofel.')),
          missN ? el('p', { class: 'muted' }, 'Pe luni: ' + mk.map(function (k) { return k + ' (' + ip.missing.months[k] + ')'; }).join(', ') + '.') : null);
      } else body.push(
        el('h3', null, 'Ce am gasit in „' + ip.name + '”'),
        el('ul', null,
          el('li', null, nf0.format(s.months) + ' luni, ' + nf0.format(total) + ' miscari: ' + nf0.format(s.expense) + ' cheltuieli (' + nf0.format(s.tips) + ' cu bacsis), ' +
            nf0.format(s.income) + ' venituri, ' + nf0.format(s.transfer) + ' transferuri.'),
          el('li', null, 'Ziua: ' + nf0.format(s.realDay) + ' citite din eticheta, ' + nf0.format(s.defaultDay) + ' puse pe ' + I.DEFAULT_DAY + ' ale lunii (nu se poate afla ziua).'),
          el('li', null, 'Contul: ' + nf0.format(s.expense + s.transfer - s.unassigned) + ' recunoscute dupa prescurtare, ' + nf0.format(s.unassigned) + ' merg pe „' + ip.p.names.unassigned + '”.'),
          el('li', null, s.badMonths.length
            ? el('span', { class: 'status bad' }, '✗ ' + s.badMonths.length + ' luni au alt total decat in foaie: ' + s.badMonths.join(', '))
            : el('span', { class: 'status ok' }, '✓ In fiecare luna, suma miscarilor este egala cu totalul cheltuit din foaie.')),
          s.adjustments ? el('li', null, nf0.format(s.adjustments) + ' scaderi din formulele soldurilor intra ca venituri negative, in categoria „Ajustari (import)”, ca sa le poti lamuri mai tarziu.') : null,
          el('li', null, 'Solduri scrise in foaie: ' + nf0.format(ip.p.snapshots.length) + ' constatari din ' + nf0.format(s.snapshotMonths) + ' luni (soldul fiecarui rand de cont, cursul, banii in conturi); ' +
            'averea totala exista in ' + nf0.format(s.netWorthMonths) + ' luni. Nu sunt miscari si nu schimba soldurile.')),
        el('p', { class: 'muted' }, 'Soldurile de azi nu se schimba: conturile noi pornesc cu sold 0 la data de azi, iar miscarile vechi nu intra in sold.'));
      if (keysShown.length) {
        // Rezumatul conturilor care se vor crea; se actualizeaza la fiecare tasta, fara redesenare (ca sa nu se piarda focusul).
        var summary = el('div', { class: 'note', role: 'status' });
        var updateSummary = function () {
          var groups = {}, order = [], existing = {}, unassigned = 0;
          keysShown.forEach(function (k) {
            var v = ip.choice[k.key];
            if (v === '') { unassigned += k.count; return; }
            if (v !== 'new') { existing[v] = (existing[v] || 0) + k.count; return; }
            var n = newName(k), key = n.toLowerCase();
            if (!n) return;
            var same = state.accounts.filter(function (a) { return a.name.toLowerCase() === key; })[0];
            if (same) { existing[same.id] = (existing[same.id] || 0) + k.count; return; }
            if (!groups[key]) { groups[key] = { name: n, rows: 0, count: 0 }; order.push(key); }
            groups[key].rows++; groups[key].count += k.count;
          });
          summary.textContent = '';
          add(summary, [
            el('strong', null, order.length ? 'Se vor crea ' + order.length + ' conturi noi: ' : 'Nu se creeaza conturi noi din tabel.'),
            order.map(function (key, i) { var g = groups[key]; return (i ? '; ' : '') + g.name + (g.rows > 1 ? ' (' + g.rows + ' randuri unite)' : ''); }).join(''),
            Object.keys(existing).length ? el('div', null, 'In conturi existente: ' + Object.keys(existing).map(function (id) {
              var a = state.accounts.filter(function (x) { return x.id === id; })[0];
              return (a ? a.name : '?') + ' (' + nf0.format(existing[id]) + ' miscari)';
            }).join('; ') + '.') : null,
            unassigned ? el('div', null, nf0.format(unassigned) + ' miscari din tabel merg pe „' + ip.p.names.unassigned + '”.') : null]);
        };
        body.push(el('h3', null, 'Pe ce cont merge fiecare'),
          el('p', { class: 'muted' }, 'Doua randuri cu acelasi nume de cont nou ajung in acelasi cont (literele mari nu conteaza). ' +
            'Asa poti uni, de exemplu, doua prescurtari ale aceluiasi card. Numele randului din foaie ramane in nota fiecarei miscari.'),
          el('div', { class: 'scroll' }, el('table', null,
            el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'In foaie'), el('th', { scope: 'col', class: 'n' }, 'Miscari'), el('th', { scope: 'col' }, 'Cont in portofel'))),
            el('tbody', null, keysShown.map(function (k) {
              var nameInput = el('input', { type: 'text', 'aria-label': 'Numele contului nou pentru ' + k.label, value: ip.names[k.key], maxlength: 60,
                list: 'import-names', style: 'min-width:180px', hidden: ip.choice[k.key] !== 'new' || null,
                oninput: function (ev) { ip.names[k.key] = ev.target.value; updateSummary(); } });
              return el('tr', null, el('td', null, k.label), el('td', { class: 'n' }, nf0.format(k.count)),
                el('td', null, el('div', { class: 'row' },
                  el('select', { 'aria-label': 'Cont pentru ' + k.label, onchange: function (ev) {
                    ip.choice[k.key] = ev.target.value; nameInput.hidden = ev.target.value !== 'new'; updateSummary();
                  } }, options(k)), nameInput)));
            })))),
          // propunerile de nume, ca acelasi nume sa poata fi ales usor pe mai multe randuri
          el('datalist', { id: 'import-names' }, ip.keys.map(function (k) { return el('option', { value: k.suggest }); })),
          summary);
        updateSummary();
      }
      body.push(
        adding ? el('p', { class: 'note' }, 'Pentru un import complet de la zero, sterge intai tot ce a venit din import (butonul de mai sus); atunci se pierd si legaturile cu extrasele.') : null,
        el('p', null,
          adding
            ? el('button', { type: 'button', class: 'primary', disabled: !missN, onclick: doAdd }, 'Adauga ' + nf0.format(missN) + (missN === 1 ? ' venit' : ' venituri'))
            : el('button', { type: 'button', class: 'primary', disabled: state.importCount > 0 || !total, onclick: doImport }, 'Importa ' + nf0.format(total) + ' miscari'), ' ',
          el('button', { type: 'button', onclick: function () { state.importPlan = null; show(viewMain()); } }, 'Renunta')),
        progress);
    }
    return el('section', { class: 'card', id: 'import' }, el('details', { open: !!ip || null },
      el('summary', null, el('strong', null, 'Import din fisierul xlsx'), state.importCount > 0 ? ' (' + nf0.format(state.importCount) + ' miscari importate)' : ''), body));
  }

  // ---------------------------------------------------------------- membri si invitatii
  function membersCard() {
    var isAdmin = state.member && state.member.role === 'admin';
    async function call(fn, args, done) {
      if (state.busy) return;
      state.busy = true; message('');
      try {
        var res = await db.rpc(fn, args);
        if (res.error) throw res.error;
        await refresh(done);
      } catch (err) { message(explain(err), true); } finally { state.busy = false; }
    }
    var email = el('input', { type: 'email', required: true, autocomplete: 'off', placeholder: 'adresa@exemplu.ro' });
    var name = el('input', { type: 'text', required: true, maxlength: 40, placeholder: 'cum apare in portofel' });
    var switcher = null; // alegerea portofelului este acum sus, in walletBar()
    return el('section', { class: 'card', id: 'membri' },
      el('details', { open: state.openMembers || null, ontoggle: function (ev) { state.openMembers = ev.target.open; } },
        el('summary', null, el('strong', null, 'Membri'), ' (' + state.members.length + ')'),
        switcher,
        el('ul', null, state.members.map(function (m) {
          var me = state.user && m.user_id === state.user.id;
          return el('li', null, m.display_name + (me ? ' (tu)' : '') + (m.role === 'admin' ? ' · administrator' : ''),
            isAdmin && !me ? [' ', el('button', { type: 'button', class: 'danger', onclick: function () {
              if (window.confirm('Il scoti pe ' + m.display_name + ' din portofel? Miscarile introduse de el raman; doar nu le mai vede.')) {
                call('remove_member', { p_wallet: state.wallet.id, p_user: m.user_id }, m.display_name + ' nu mai este membru.');
              }
            } }, 'Scoate')] : null);
        })),
        isAdmin && state.invites === null ? el('p', { class: 'note' }, 'Invitatiile au nevoie de fisierul supabase/migrations/0006_invitatii.sql, rulat in SQL Editor.') : null,
        isAdmin && state.invites && state.invites.length ? [el('h3', null, 'Invitatii in asteptare'), el('ul', null, state.invites.map(function (i) {
          return el('li', null, i.display_name + ' · ' + i.email + ' ',
            el('button', { type: 'button', onclick: function () { call('cancel_invite', { p_invite: i.id }, 'Invitatia pentru ' + i.email + ' a fost anulata.'); } }, 'Anuleaza'));
        }))] : null,
        isAdmin && state.invites ? [
          el('h3', null, 'Invita pe cineva'),
          el('form', { class: 'form', onsubmit: function (ev) {
            ev.preventDefault();
            call('invite_member', { p_wallet: state.wallet.id, p_email: email.value, p_display_name: name.value },
              'Invitatie salvata pentru ' + email.value.trim().toLowerCase() + '. Persoana devine membru cand intra prima data in aplicatie cu aceasta adresa.');
          } }, field('E-mail', email), field('Nume', name), el('button', { type: 'submit', class: 'primary' }, 'Invita')),
          el('p', { class: 'muted' }, 'Aplicatia nu trimite e-mailuri de invitatie. Persoana trebuie doar sa intre in aplicatie cu adresa de mai sus: ',
            'cel mai simplu, ii creezi contul tu in Supabase (Authentication → Users → Add user → Create new user, cu „Auto Confirm User” bifat si o parola temporara), ',
            'ii dai parola, iar ea intra si si-o schimba din „Parola”. La prima intrare vede direct acest portofel.')
        ] : null,
        !isAdmin ? el('p', { class: 'muted' }, 'Doar administratorul portofelului poate invita sau scoate membri.') : null));
  }

  // ---------------------------------------------------------------- export (backup)
  function exportCard() {
    if (!B.exporter) return null;
    var status = el('p', { class: 'muted', role: 'status' });
    async function doExport(ev) {
      if (state.busy) return;
      var button = ev.target;
      state.busy = true; button.disabled = true; message('');
      try {
        var v = B.version;
        var res = await B.exporter.run(db, state.wallet, {
          exportedBy: state.member ? state.member.display_name : '',
          version: v ? v.short + ' (' + v.message + ')' : null
        }, function (text) { status.textContent = text; });
        var url = URL.createObjectURL(res.blob);
        var a = el('a', { href: url, download: res.fileName });
        document.body.appendChild(a); a.click(); a.remove();
        setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
        var d = res.data;
        status.textContent = 'Am descarcat „' + res.fileName + '”: ' + d.transactions.length + ' miscari, ' + d.accounts.length + ' conturi, ' +
          d.snapshots.length + ' constatari lunare, ' + d.audit.length + ' linii de jurnal.';
      } catch (err) {
        status.textContent = '';
        message('Exportul nu a reusit: ' + explain(err), true);
      } finally { state.busy = false; button.disabled = false; }
    }
    return el('section', { class: 'card', id: 'export' }, el('details', null,
      el('summary', null, el('strong', null, 'Export (backup) in xlsx')),
      el('p', { class: 'muted' }, 'Descarca tot portofelul intr-un fisier Excel, cate o foaie pentru miscari, conturi, categorii, etichete, ' +
        'constatari lunare, membri si jurnal. Intra si randurile sterse (marcate „Sters la”), iar id-urile din baza raman, ' +
        'ca datele sa poata fi refacute oriunde. Fisierul se face in browser; pastreaza-l intr-un loc sigur, contine toate sumele.'),
      el('p', null, el('button', { type: 'button', class: 'primary', onclick: doExport }, 'Descarca tot portofelul (.xlsx)')),
      status));
  }

  // ---------------------------------------------------------------- jurnal (js/jurnal.js), acelasi in orice fel de portofel
  function journalCard() {
    if (!B.jurnal) return null;
    return B.jurnal.card({ db: db, el: el, walletId: state.wallet.id, place: 'portofel', lookup: function () {
      var m = function (list, f) { var o = {}; list.forEach(function (x) { o[x.id] = f(x); }); return o; };
      var users = {};
      state.members.forEach(function (x) { users[x.user_id] = x.display_name; });
      return { users: users, accounts: m(state.accounts, function (a) { return { name: a.name, currency: a.currency }; }),
        categories: m(state.categories, function (c) { return c.name; }), tags: m(state.tags, function (t) { return t.name; }),
        transactions: m(txPool(), function (t) { return t; }) };
    } });
  }
  // „Istoric” pe un rand: jurnalul doar pentru acea miscare, deschis si adus in ecran
  function showHistory(subject) {
    B.jurnal.focus(state.wallet.id, subject);
    if (state.all) state.all.history = true;
    message(''); render();
    var card = $('jurnal'); if (card) card.scrollIntoView({ block: 'start' });
  }

  // Extras bancar (js/extrasview.js): deocamdata doar previzualizare, fara salvare.
  function statementCard() {
    if (!B.extrasView || !B.extras) return null;
    return B.extrasView.card({ db: db, state: state, el: el, add: add, nf2: nf2, message: message, explain: explain, render: render, refresh: refresh });
  }
  function viewMain() { return [walletBar(), state.showPassword ? passwordCard() : null, entryCard(), accountsCard(), chartsCard(), listCard(), membersCard(), journalCard(), exportCard(), statementCard(), importCard()]; }

  // ---------------------------------------------------------------- date
  async function loadData() {
    var w = state.wallet.id;
    var results = await Promise.all([
      db.from('wallet_members').select('user_id, display_name, role').eq('wallet_id', w).order('created_at'),
      db.from('accounts').select('id, name, type, currency, owner_user_id, initial_balance, initial_balance_date, active, iban')
        .eq('wallet_id', w).is('deleted_at', null).order('active', { ascending: false }).order('sort_order').order('name'),
      db.from('account_balances').select('account_id, balance').eq('wallet_id', w),
      db.from('categories').select('id, name, kind, active').eq('wallet_id', w).order('sort_order'),
      db.from('tags').select('id, name, active').eq('wallet_id', w).order('name'),
      db.from('transactions').select(TX_COLS)
        .eq('wallet_id', w).is('deleted_at', null).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(50),
      // cheltuielile lunii curente, pentru grafice (lista de mai sus se opreste la 50 de miscari)
      db.from('transactions').select('kind, date, amount, tip, account_id, category_id, transaction_tags (tag_id)')
        .eq('wallet_id', w).is('deleted_at', null).eq('kind', 'expense').gte('date', today().slice(0, 7) + '-01').limit(5000),
      db.from('transactions').select('id', { count: 'exact', head: true }).eq('wallet_id', w).eq('source', 'import'),
      // invitatiile in asteptare (le vede doar administratorul); lipsesc daca 0006 nu a fost rulat, fara sa opreasca pagina
      db.from('wallet_invites').select('id, email, display_name, created_at').eq('wallet_id', w).is('accepted_at', null).order('created_at')
    ]);
    results.slice(0, 8).forEach(function (r) { if (r.error) throw r.error; });
    state.invites = results[8].error ? null : results[8].data;
    state.members = results[0].data;
    state.accounts = results[1].data;
    state.balances = {};
    results[2].data.forEach(function (b) { state.balances[b.account_id] = Number(b.balance); });
    state.categories = results[3].data;
    state.tags = results[4].data;
    state.transactions = results[5].data;
    state.monthTx = results[6].data;
    state.importCount = results[7].count || 0;
    state.emptyAccounts = state.importCount ? [] : await emptyAccounts(w);
    if (state.all) await loadAll();
  }

  // Conturile fara nicio miscare (nici stearsa), fara constatari lunare si cu sold de pornire 0: de obicei ramase dupa
  // stergerea unui import. Se cauta doar cand nu exista import, ca interogarea sa ramana mica. O eroare nu opreste pagina.
  async function emptyAccounts(w) {
    try {
      var res = await Promise.all([
        db.from('transactions').select('account_id, to_account_id').eq('wallet_id', w).limit(20000),
        db.from('balance_snapshots').select('account_id').eq('wallet_id', w).not('account_id', 'is', null).limit(20000)
      ]);
      if (res[0].error || res[1].error) return [];
      var used = {};
      res[0].data.forEach(function (t) { used[t.account_id] = true; if (t.to_account_id) used[t.to_account_id] = true; });
      res[1].data.forEach(function (s) { used[s.account_id] = true; });
      return state.accounts.filter(function (a) { return !used[a.id] && Number(a.initial_balance) === 0; });
    } catch (e) { return []; }
  }

  // `want` = portofelul de deschis (dupa o alegere sau dupa crearea unui grup); altfel cel ales ultima data.
  async function load(want) {
    message('');
    try {
      // Invitatiile pe adresa utilizatorului se primesc la fiecare intrare (fara efect daca nu are niciuna).
      var accepted = await db.rpc('accept_invites');
      var joined = !accepted.error && accepted.data > 0;
      var members = await db.from('wallet_members').select('wallet_id, display_name, role, created_at, wallets (id, name, kind, base_currency)')
        .eq('user_id', state.user.id).order('created_at', { ascending: false });
      if (members.error) throw members.error;
      if (!members.data.length) { state.wallet = null; show(viewNewWallet()); return; }
      state.memberships = members.data;
      // Portofelul ales ultima data pe acest dispozitiv; altfel cel in care a intrat cel mai recent (de exemplu prin invitatie).
      var saved = typeof want === 'string' ? want : null;
      if (!saved) try { saved = window.localStorage.getItem(WALLET_KEY); } catch (e) { /* fara stocare locala */ }
      var pick = ((!joined || want) && members.data.filter(function (m) { return m.wallet_id === saved; })[0]) || members.data[0];
      var changed = !state.wallet || state.wallet.id !== pick.wallet_id;
      if (changed) state.all = null;
      state.member = pick;
      setWho();
      state.wallet = pick.wallets;
      try { window.localStorage.setItem(WALLET_KEY, pick.wallet_id); } catch (e) { /* fara stocare locala */ }
      // legatura spre situatii priveste doar portofelul personal
      var link = document.querySelector('.top a[href^="index.html?sursa=portofel"]');
      if (link) link.hidden = isGroup() || isTime();
      if (isGroup()) {
        if (changed) grp().reset();
        await grp().load();
      } else if (isTime()) {
        if (changed) tm().reset();
        await tm().load();
      } else {
        if (changed) { state.editingTx = null; state.editingAccount = null; state.importPlan = null; state.draftTags = {}; }
        await loadData();
      }
      render();
      if (joined) message('Ai fost adaugat in portofelul „' + state.wallet.name + '”.');
    } catch (err) {
      show(el('p', { class: 'muted' }, 'Datele nu au putut fi incarcate.'));
      message(explain(err), true);
    }
  }

  // In antet: numele din portofelul deschis (adresa de e-mail apare la trecerea cu mouse-ul); fara portofel, adresa.
  function setWho() {
    var who = $('who'), email = state.user ? state.user.email : '';
    who.textContent = state.member && state.member.display_name ? state.member.display_name : email;
    who.title = email;
  }

  function setUser(user) {
    var changed = (user ? user.id : null) !== (state.user ? state.user.id : null);
    state.user = user;
    if (!user) state.member = null;
    setWho();
    $('btn-logout').hidden = !user;
    $('btn-password').hidden = !user;
    if (!user) { state.wallet = null; show(viewLogin()); return; }
    if (changed) load();
  }

  $('btn-logout').addEventListener('click', async function () { await db.auth.signOut(); });
  $('btn-password').addEventListener('click', function () {
    if (!state.wallet) return;
    state.showPassword = !state.showPassword; message('');
    render();
    if (state.showPassword) window.scrollTo(0, 0);
  });

  // Linkul din e-mail aduce utilizatorul inapoi aici; biblioteca citeste sesiunea din adresa.
  var linkError = new URLSearchParams(location.hash.replace(/^#/, '')).get('error_description');
  db.auth.onAuthStateChange(function (event, session) {
    // Lucrul cu baza se amana cu un pas, ca sa nu ruleze in interiorul notificarii de login.
    setTimeout(function () { setUser(session ? session.user : null); }, 0);
  });
  if (linkError) message('Linkul de intrare nu mai este valabil (' + linkError + '). Cere unul nou.', true);

  B.portofel = { parseAmount: parseAmount, matches: matches, shiftMonth: shiftMonth, previewImport: function (d, name, existing) {
      setImportPlan(d, name);
      if (existing) { // previzualizare: importul exista deja, lipsesc cateva venituri
        var np = state.importPlan;
        state.importCount = existing.length;
        np.missing = B.importer.missingIncomes(np.p, existing);
        Object.keys(np.missing.guess).forEach(function (k) { if (state.accounts.some(function (a) { return a.id === np.missing.guess[k]; })) np.choice[k] = np.missing.guess[k]; });
      }
      show(viewMain());
    },
    previewStatement: function (st, name) { B.extrasView.preview(st, name); show(viewMain()); } };
})(window.Buget = window.Buget || {});
