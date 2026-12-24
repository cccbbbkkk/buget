// Cardul „Extrase bancare” din portofelul personal (tabelele din migrarea 0012).
//   1. Alegi un extras de cont xlsx (deocamdata Raiffeisen): se citeste in browser (js/extras.js) si se arata ce contine.
//   2. Il incarci pe contul lui din portofel (recunoscut dupa IBAN, sau ales o data): liniile intra in baza ca „de rezolvat”,
//      fara sa devina inca miscari. Reincarcarea aceluiasi extras nu dubleaza nimic.
//   3. Contrapartidele (cu cine faci plati, fiecare o singura data) primesc ce inseamna: cheltuiala, venit, transfer catre
//      un cont din portofel, de ignorat; gol = de lamurit.
//   4. Liniile se rezolva dupa propunerile din B.extras.plan: legare de o miscare existenta (de ex. din foaie), altfel ce
//      spune contrapartida; „Altfel…” alege pentru o singura linie altceva (B.extras.custom). Se aplica doar ce e bifat;
//      orice rezolvare se poate anula.
// Extrasele incarcate se pot sterge; stergerea anuleaza tot ce s-a facut din liniile lor.
(function (B) {
  'use strict';

  var current = null; // fisierul citit, neincarcat: { name, st (extrasul), an (analiza), month, accountId }
  var cache = {};     // pe portofel: { statements, parties, lines } citite din baza; lipsa pana la prima deschidere
  var ui = {};        // pe portofel: { open, filter }
  var PAGE = 1000;    // randuri pe cerere (limita serverului)

  function dateText(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '-'; }
  var MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
  function monthText(m) { return MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }
  function ibanText(iban) { return iban ? iban.replace(/(.{4})/g, '$1 ').trim() : ''; }
  function cents(v) { return Math.round(Number(v) * 100); }

  function preview(st, name) { current = { name: name, st: st, an: B.extras.analyze(st), month: '', accountId: '' }; }

  // Toate randurile unei cereri, in pagini (serverul da cel mult 1000 odata).
  async function all(make) {
    var out = [];
    for (var from = 0; ; from += PAGE) {
      var res = await make().range(from, from + PAGE - 1);
      if (res.error) throw res.error;
      out = out.concat(res.data);
      if (res.data.length < PAGE) return out;
    }
  }
  async function load(db, w) {
    var res = await Promise.all([
      all(function () { return db.from('bank_statements').select('id, account_id, bank, period_from, period_to, file_name, line_count, inserted, opening, closing, created_at').eq('wallet_id', w).order('period_from', { ascending: false }).order('id'); }),
      all(function () { return db.from('bank_parties').select('id, key, iban, card, name, bank, account_id, action, category_id, merchant, note').eq('wallet_id', w).order('id'); }),
      all(function () { return db.from('bank_lines').select('id, statement_id, account_id, party_id, party_name, date, amount, kind, details, status, transaction_id, link_prev').eq('wallet_id', w).order('date').order('id'); })
    ]);
    // miscarile din jurul liniilor de rezolvat (lunile lor, cu cateva zile in plus), pentru legarea de cele existente
    var open = res[2].filter(function (l) { return l.status === 'new'; }), txs = [];
    if (open.length) {
      var from = addDays(open[0].date.slice(0, 8) + '01', -(DAYS + 2)), last = open[open.length - 1].date;
      var to = addDays(addDays(last.slice(0, 8) + '01', 40).slice(0, 8) + '01', DAYS + 2);
      txs = await all(function () {
        return db.from('transactions').select('id, kind, date, amount, tip, account_id, to_account_id, to_amount, merchant, note, category_id, source')
          .eq('wallet_id', w).is('deleted_at', null).gte('date', from).lt('date', to).order('date').order('id');
      });
    }
    cache[w] = { statements: res[0], parties: res[1], lines: res[2], txs: txs };
    return cache[w];
  }
  function addDays(iso, n) {
    var d = new Date(Date.UTC(+iso.slice(0, 4), +iso.slice(5, 7) - 1, +iso.slice(8, 10)) + n * 86400000);
    return d.getUTCFullYear() + '-' + ('0' + (d.getUTCMonth() + 1)).slice(-2) + '-' + ('0' + d.getUTCDate()).slice(-2);
  }

  // Propunerile pentru liniile de rezolvat (B.extras.plan), din ce e in cache.
  var DAYS = 3; // cate zile pot fi intre linia din extras si miscarea existenta de care se leaga (se poate mari, de ex. la 5)
  function proposals(data, ctx) {
    var parties = {}, taken = {};
    data.parties.forEach(function (p) { parties[p.id] = p; });
    data.lines.forEach(function (l) { if (l.transaction_id) (taken[l.account_id] = taken[l.account_id] || {})[l.transaction_id] = true; });
    return B.extras.plan({ lines: data.lines.filter(function (l) { return l.status === 'new'; }), parties: parties, accounts: ctx.state.accounts,
      categories: ctx.state.categories, txs: data.txs || [], taken: taken, days: DAYS });
  }

  // Contrapartidele din baza, cu ce au liniile lor: cate, cate nerezolvate, plati, incasari, felurile si „ce pare”.
  // Doar cele care au linii; cele cu linii de rezolvat intai.
  function partyStats(data) {
    var byId = {};
    data.parties.forEach(function (p) { byId[p.id] = { p: p, count: 0, open: 0, outCents: 0, inCents: 0, kinds: {}, names: [] }; });
    data.lines.forEach(function (l) {
      var s = byId[l.party_id];
      if (!s) return;
      var c = cents(l.amount);
      s.count++;
      if (l.status === 'new') s.open++;
      if (c < 0) s.outCents -= c; else s.inCents += c;
      s.kinds[l.kind] = (s.kinds[l.kind] || 0) + 1;
      if (l.party_name && s.names.indexOf(l.party_name) < 0) s.names.push(l.party_name);
    });
    return Object.keys(byId).map(function (id) {
      var s = byId[id], p = s.p;
      s.role = B.extras.partyRole({ key: p.key, card: p.card, name: p.name, names: s.names.length ? s.names : [p.name], bank: p.bank,
        kinds: s.kinds, inCents: s.inCents, outCents: s.outCents }, null);
      return s;
    }).filter(function (s) { return s.count > 0; })
      .sort(function (a, b) { return b.open - a.open || b.count - a.count || (a.p.name < b.p.name ? -1 : a.p.name > b.p.name ? 1 : 0); });
  }

  var ACTIONS = [['', 'De lamurit'], ['expense', 'Cheltuiala'], ['income', 'Venit'], ['transfer', 'Transfer (cont din portofel)'], ['ignore', 'De ignorat']];
  var FILTERS = [['open', 'cu linii de rezolvat'], ['unclear', 'de lamurit'], ['set', 'lamurite'], ['all', 'toate']];
  function inFilter(s, f) { return f === 'all' || (f === 'open' ? s.open > 0 : f === 'unclear' ? !s.p.action : !!s.p.action); }

  // ctx: { db, state (wallet, accounts, categories), el, add, nf2, message, explain, render, refresh }
  function card(ctx) {
    var X = B.extras, el = ctx.el, nf2 = ctx.nf2, nf0 = new Intl.NumberFormat('ro-RO');
    var lei = function (c) { return nf2.format(c / 100); };
    var w = ctx.state.wallet.id, data = cache[w] || null, my = ui[w] || (ui[w] = { open: false, filter: 'open' });
    var accounts = ctx.state.accounts;
    var accountName = function (id) { var a = accounts.filter(function (x) { return x.id === id; })[0]; return a ? a.name : 'un cont sters'; };
    var status = el('p', { class: 'muted', role: 'status' });

    // Reciteste extrasele; cu `text`, reciteste si portofelul (soldurile si IBAN-urile conturilor se pot fi schimbat).
    // La prima deschidere, o singura citire chiar daca o cer si cardul deschis, si evenimentul de deschidere.
    async function reload(text) {
      if (text === undefined && my.loading) return;
      status.textContent = 'Citesc extrasele...';
      my.loading = true;
      try {
        await load(ctx.db, w);
        my.loading = false;
        if (text === undefined) ctx.render(); else await ctx.refresh(text);
      } catch (err) { my.loading = false; status.textContent = 'Extrasele nu au putut fi citite: ' + ctx.explain(err); }
    }

    async function readFile(file) {
      if (!file) return;
      ctx.message('');
      try {
        preview(await X.read(await file.arrayBuffer()), file.name);
        my.open = true;
        if (!cache[w]) await load(ctx.db, w).catch(function () { /* se arata la deschidere */ });
        ctx.render();
        document.getElementById('extras').scrollIntoView({ block: 'start' });
      } catch (err) { ctx.message('Extrasul nu a putut fi citit: ' + (err && err.message ? err.message : err), true); }
    }

    // ---------------------------------------------------------------- fisierul citit: ce contine si pe ce cont intra
    function fileSection() {
      var st = current.st, an = current.an, c = st.check;
      var outs = st.lines.filter(function (l) { return l.cents < 0; }), ins = st.lines.length - outs.length;
      var matched = accounts.filter(function (a) { return a.iban && a.iban === st.iban; })[0] || null;
      var fit = accounts.filter(function (a) { return a.currency === st.currency && !a.iban; });
      if (!matched && current.accountId && !fit.some(function (a) { return a.id === current.accountId; })) current.accountId = '';
      var accountId = matched ? matched.id : current.accountId;
      var busy = false;

      async function upload(ev) {
        if (busy || !accountId || !c.ok) return;
        busy = true; ev.target.disabled = true; ctx.message('');
        var p = X.payload(st, an, current.name);
        status.textContent = 'Incarc extrasul...';
        var res = await ctx.db.rpc('import_statement', { p_wallet: w, p_account: accountId, p_statement: p.statement, p_parties: p.parties, p_lines: p.lines });
        busy = false; ev.target.disabled = false;
        if (res.error) { status.textContent = ''; ctx.message('Extrasul nu s-a incarcat: ' + ctx.explain(res.error), true); return; }
        var r = res.data, name = accountName(accountId);
        current = null;
        await reload(r.inserted
          ? 'Am incarcat ' + nf0.format(r.inserted) + ' linii pe contul „' + name + '”' + (r.skipped ? ' (' + nf0.format(r.skipped) + ' erau deja, din alt extras)' : '') +
            (r.parties ? '; ' + nf0.format(r.parties) + ' contrapartide noi' : '') + '. Liniile asteapta sa fie rezolvate.'
          : 'Toate cele ' + nf0.format(r.skipped) + ' linii erau deja incarcate pe contul „' + name + '”; nu s-a adaugat nimic.');
        var sec = document.getElementById('extras');
        if (sec) sec.scrollIntoView({ block: 'start' });
      }

      // extrase deja incarcate pe acelasi cont, cu perioada suprapusa: liniile lor comune nu intra a doua oara
      var overlap = data && matched ? data.statements.filter(function (s) {
        return s.account_id === matched.id && s.period_from <= st.periodTo && s.period_to >= st.periodFrom;
      }) : [];
      var where;
      if (matched) where = el('p', null, 'Intra pe contul ', el('strong', null, matched.name), ', care are deja acest IBAN.',
        overlap.length ? ' Pe acest cont este deja incarcat ' + overlap.map(function (s) { return 'extrasul ' + dateText(s.period_from) + ' – ' + dateText(s.period_to); }).join(', ') +
          '; liniile care sunt in ambele nu intra a doua oara.' : '');
      else if (!fit.length) where = el('p', { class: 'note' }, 'In portofel nu este niciun cont in ' + (st.currency || '?') + ' fara IBAN. Adauga contul in „Ce bani am si unde”, apoi incarca extrasul.');
      else where = el('div', null,
        el('label', { class: 'field', style: 'max-width:420px' }, 'Pe ce cont din portofel intra',
          el('select', { onchange: function (ev) { current.accountId = ev.target.value; ctx.render(); } },
            [el('option', { value: '' }, '— alege contul —')].concat(fit.map(function (a) {
              return el('option', { value: a.id, selected: a.id === current.accountId }, a.name + (a.active ? '' : ' (inactiv)'));
            })))),
        el('p', { class: 'muted' }, 'Contul ales primeste IBAN-ul extrasului; data viitoare extrasele lui se pun singure pe el.'));

      return [
        el('h3', null, 'Fisierul „' + current.name + '”'),
        el('ul', null,
          el('li', null, 'Contul ', el('strong', null, ibanText(st.iban)), ' (' + [st.currency, st.accountType].filter(Boolean).join(', ') + '), perioada ' +
            dateText(st.periodFrom) + ' – ' + dateText(st.periodTo) + '; extras generat pe ' + dateText(st.generatedOn) + '.'),
          el('li', null, 'Sold initial ' + (st.opening === null ? '-' : nf2.format(st.opening)) + ', sold final ' + (st.closing === null ? '-' : nf2.format(st.closing)) + '. ' +
            nf0.format(st.lines.length) + ' linii: ' + nf0.format(outs.length) + ' plati (' + nf2.format(c.sumDebit) + '), ' + nf0.format(ins) + ' incasari (' + nf2.format(c.sumCredit) + ').'),
          el('li', null, c.ok
            ? el('span', { class: 'status ok', style: 'white-space:normal' }, '✓ Liniile dau exact totalurile din antetul extrasului (plati, incasari, sold final).')
            : el('span', { class: 'status bad', style: 'white-space:normal' }, '✗ ' + c.problems.join(' ') + ' Un extras care nu se potriveste cu el insusi nu se incarca.'))),
        where,
        el('p', { class: 'row' },
          el('button', { type: 'button', class: 'primary', disabled: !accountId || !c.ok || null, onclick: upload }, 'Incarca extrasul in portofel'),
          el('button', { type: 'button', onclick: function () { current = null; ctx.render(); } }, 'Renunta')),
        el('details', null, el('summary', null, 'Ce contine fisierul (pe luni, cu cine, liniile)'), fileDetails())
      ];
    }

    function fileDetails() {
      var an = current.an;
      var holder = el('div', { class: 'scroll' });
      var drawLines = function () {
        var list = an.lines.filter(function (x) { return !current.month || x.line.date.slice(0, 7) === current.month; });
        holder.textContent = '';
        ctx.add(holder, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col', class: 'n' }, 'Suma'),
            ['Fel', 'Cine', 'Detalii', 'Ce pare'].map(function (t) { return el('th', { scope: 'col' }, t); }))),
          el('tbody', null, list.map(function (x) {
            var l = x.line, extra = l.details.slice();
            if (l.fx) extra.push(nf2.format(l.fx.amount) + ' ' + l.fx.currency + (l.fx.rate ? ' la ' + String(l.fx.rate).replace('.', ',') : ''));
            if (l.exchangeRate) extra.push('curs ' + String(l.exchangeRate).replace('.', ','));
            if (l.depositRef) extra.push('depozit ' + l.depositRef);
            return el('tr', null,
              el('td', { style: 'white-space:nowrap' }, dateText(l.date),
                l.date !== l.bookingDate ? el('div', { class: 'muted' }, 'inreg. ' + dateText(l.bookingDate)) : null),
              el('td', { class: 'n' + (l.cents < 0 ? ' neg' : '') }, (l.cents > 0 ? '+' : '') + nf2.format(l.amount)),
              el('td', null, X.KIND_NAMES[l.kind] || l.kind),
              el('td', null, l.merchant || x.party.name || '-'),
              el('td', null, extra.join(' · ')),
              el('td', null, x.proposal.label));
          }))));
      };
      drawLines();
      return [
        el('p', { class: 'muted' }, 'Data unei plati cu cardul este ziua in care ai platit (scrisa in descriere), nu ziua in care a inregistrat-o banca; ' +
          'de aceea o plata poate cadea in luna dinaintea extrasului. „Ce pare” este ghicit din extras; hotarasti tu, la contrapartide.'),
        el('h4', null, 'Pe luni (dupa data platii)'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Luna'), el('th', { scope: 'col', class: 'n' }, 'Linii'),
            el('th', { scope: 'col', class: 'n' }, 'Plati'), el('th', { scope: 'col', class: 'n' }, 'Incasari'))),
          el('tbody', null, an.months.map(function (m) {
            return el('tr', null, el('td', null, monthText(m.month)), el('td', { class: 'n' }, nf0.format(m.count)),
              el('td', { class: 'n' }, lei(m.outCents)), el('td', { class: 'n' }, lei(m.inCents)));
          })))),
        el('h4', null, 'Cu cine (' + nf0.format(an.parties.length) + ', fiecare o singura data)'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, ['Cine', 'IBAN / card', 'Banca'].map(function (t) { return el('th', { scope: 'col' }, t); }),
            ['Linii', 'Plati', 'Incasari'].map(function (t) { return el('th', { scope: 'col', class: 'n' }, t); }), el('th', { scope: 'col' }, 'Ce pare'))),
          el('tbody', null, an.parties.map(function (p) {
            return el('tr', null,
              el('td', null, p.name || '-', p.names.length > 1 ? el('div', { class: 'muted' }, 'scris si: ' + p.names.filter(function (n) { return n !== p.name; }).join('; ')) : null),
              el('td', { style: 'white-space:nowrap' }, p.iban ? ibanText(p.iban) : p.card ? 'card' : '-'),
              el('td', null, p.bank || ''),
              el('td', { class: 'n' }, nf0.format(p.count)),
              el('td', { class: 'n' }, p.outCents ? lei(p.outCents) : ''),
              el('td', { class: 'n' }, p.inCents ? lei(p.inCents) : ''),
              el('td', null, p.label));
          })))),
        el('h4', null, 'Liniile'),
        el('label', { class: 'row' }, el('span', null, 'Luna'), el('select', { 'aria-label': 'Luna liniilor afisate', onchange: function (ev) { current.month = ev.target.value; drawLines(); } },
          [el('option', { value: '' }, 'toate (' + nf0.format(an.lines.length) + ')')].concat(an.months.map(function (m) {
            return el('option', { value: m.month, selected: m.month === current.month }, monthText(m.month) + ' (' + nf0.format(m.count) + ')');
          })))),
        holder
      ];
    }

    // ---------------------------------------------------------------- extrasele incarcate
    function statementsSection() {
      if (!data.statements.length) return el('p', { class: 'muted' }, 'Niciun extras incarcat inca.');
      var done = {}, total = {};
      data.lines.forEach(function (l) { total[l.statement_id] = (total[l.statement_id] || 0) + 1; if (l.status !== 'new') done[l.statement_id] = (done[l.statement_id] || 0) + 1; });
      async function remove(s) {
        var label = s.file_name || 'fara nume';
        if (!window.confirm('Stergi extrasul „' + label + '” (' + accountName(s.account_id) + ', ' + dateText(s.period_from) + ' – ' + dateText(s.period_to) + ')? ' +
          'Liniile lui ies din portofel; miscarile facute din ele se sterg, iar miscarile legate de ele revin pe contul si la data de dinainte.')) return;
        ctx.message('');
        var res = await ctx.db.rpc('delete_statement', { p_statement: s.id });
        if (res.error) { ctx.message('Extrasul nu s-a sters: ' + ctx.explain(res.error), true); return; }
        var r = res.data, undone = [];
        if (r.created) undone.push(nf0.format(r.created) + ' miscari facute din el au fost sterse');
        if (r.linked) undone.push(nf0.format(r.linked) + ' legaturi au fost anulate');
        await reload('Am sters extrasul „' + label + '” (' + nf0.format(r.lines) + ' linii)' + (undone.length ? '; ' + undone.join(', ') : '') + '.');
      }
      return el('div', { class: 'scroll' }, el('table', null,
        el('thead', null, el('tr', null, ['Cont', 'Perioada', 'Fisier'].map(function (t) { return el('th', { scope: 'col' }, t); }),
          el('th', { scope: 'col', class: 'n' }, 'Linii'), el('th', { scope: 'col', class: 'n' }, 'Rezolvate'), el('th', { scope: 'col' }, ''))),
        el('tbody', null, data.statements.map(function (s) {
          return el('tr', null,
            el('td', null, accountName(s.account_id)),
            el('td', { style: 'white-space:nowrap' }, dateText(s.period_from) + ' – ' + dateText(s.period_to)),
            el('td', null, s.file_name || '-', el('div', { class: 'muted' }, 'incarcat pe ' + dateText(String(s.created_at).slice(0, 10)) +
              (s.inserted < s.line_count ? '; ' + nf0.format(s.line_count - s.inserted) + ' linii erau deja din alt extras' : ''))),
            el('td', { class: 'n' }, nf0.format(total[s.id] || 0)),
            el('td', { class: 'n' }, nf0.format(done[s.id] || 0)),
            el('td', null, el('button', { type: 'button', 'aria-label': 'Sterge extrasul ' + (s.file_name || ''), onclick: function () { remove(s); } }, 'Sterge')));
        }))));
    }

    // ---------------------------------------------------------------- contrapartidele: ce inseamna fiecare
    function partiesSection() {
      var stats = partyStats(data);
      if (!stats.length) return null;
      var holder = el('div');
      var cats = function (kind) { return ctx.state.categories.filter(function (c) { return c.kind === kind && c.active; }); };

      // Alegerea pentru o contrapartida: felul, apoi contul (la transfer) sau categoria (la cheltuiala / venit).
      // Se salveaza la fiecare schimbare; daca baza refuza, alegerea revine la ce era.
      function meaning(s) {
        var p = s.p, box = el('div', { class: 'row' });
        async function save(patch) {
          var before = { action: p.action, account_id: p.account_id, category_id: p.category_id };
          Object.assign(p, patch);
          fill();
          var res = await ctx.db.from('bank_parties').update(patch).eq('id', p.id).select('id');
          if (res.error || !res.data || !res.data.length) {
            Object.assign(p, before);
            fill();
            ctx.message('Nu s-a salvat ce inseamna „' + (p.name || '-') + '”: ' + (res.error ? ctx.explain(res.error) : 'baza nu a primit modificarea.'), true);
          } else redrawLines(); // propunerile liniilor tin de ce inseamna contrapartida
        }
        function fill() {
          box.textContent = '';
          ctx.add(box, el('select', { 'aria-label': 'Ce inseamna ' + (p.name || ''), onchange: function (ev) {
            var a = ev.target.value || null;
            save({ action: a, account_id: a === 'transfer' ? p.account_id : null, category_id: null });
          } }, ACTIONS.map(function (x) { return el('option', { value: x[0], selected: (p.action || '') === x[0] }, x[1]); })));
          if (p.action === 'transfer') {
            ctx.add(box, el('select', { 'aria-label': 'Contul pentru ' + (p.name || ''), onchange: function (ev) { save({ account_id: ev.target.value || null }); } },
              [el('option', { value: '' }, '— alege contul —')].concat(accounts.map(function (a) {
                return el('option', { value: a.id, selected: a.id === p.account_id }, a.name + ' (' + a.currency + ')');
              }))));
            if (!p.account_id) ctx.add(box, el('span', { class: 'status bad' }, 'alege contul'));
          } else if (p.action === 'expense' || p.action === 'income') {
            ctx.add(box, el('select', { 'aria-label': 'Categoria pentru ' + (p.name || ''), onchange: function (ev) { save({ category_id: ev.target.value || null }); } },
              [el('option', { value: '' }, '— fara categorie —')].concat(cats(p.action).map(function (c) {
                return el('option', { value: c.id, selected: c.id === p.category_id }, c.name);
              }))));
          }
        }
        fill();
        return box;
      }

      function draw() {
        var list = stats.filter(function (s) { return inFilter(s, my.filter); });
        holder.textContent = '';
        if (!list.length) { ctx.add(holder, el('p', { class: 'muted' }, 'Nicio contrapartida in aceasta lista.')); return; }
        // o lista, nu un tabel: alegerile incap si pe telefon
        ctx.add(holder, el('ul', { class: 'parties', style: 'list-style:none;padding:0;margin:0' }, list.map(function (s) {
          var p = s.p, others = s.names.filter(function (n) { return n !== p.name; });
          var sub = [p.iban ? ibanText(p.iban) : p.card ? 'card' : '', p.bank || '', others.length ? 'scris si: ' + others.join('; ') : ''].filter(Boolean).join(' · ');
          var nums = [nf0.format(s.open) + ' din ' + nf0.format(s.count) + (s.count === 1 ? ' linie' : ' linii') + ' de rezolvat',
            s.outCents ? 'plati ' + lei(s.outCents) : '', s.inCents ? 'incasari ' + lei(s.inCents) : '', 'pare: ' + s.role.label].filter(Boolean).join(' · ');
          return el('li', { style: 'border-top:1px solid var(--line);padding:8px 0' },
            el('strong', null, p.name || '-'), sub ? el('div', { class: 'muted', style: 'overflow-wrap:anywhere' }, sub) : null,
            el('div', { class: 'muted' }, nums),
            el('div', { class: 'row', style: 'align-items:flex-start' }, meaning(s),
              el('button', { type: 'button', 'aria-label': 'Arata la „Liniile” doar liniile cu ' + (p.name || '-'), onclick: function () {
                my.party = p.id; my.view = s.open ? 'open' : 'done'; my.month = ''; my.stmt = '';
                redrawLines();
                linesBox.scrollIntoView({ block: 'start' });
              } }, (s.open ? 'Liniile de rezolvat' : 'Liniile') + ' (' + nf0.format(s.open || s.count) + ')')));
        })));
      }
      draw();
      return [
        el('h3', null, '2 · Cu cine: ce inseamna fiecare contrapartida'),
        el('p', { class: 'muted' }, 'Fiecare contrapartida (un IBAN, un comerciant la card, numerarul) apare o singura data, oricate linii ar avea. ' +
          'Spune o data ce inseamna si aplicatia tine minte: transfer catre un cont din portofel (al tau, al altui membru, cardul de credit, ' +
          'un depozit, imprumuturile), cheltuiala sau venit cu categoria lor, ori de ignorat. Se salveaza pe loc. „Ce pare” este doar ghicit din extras.'),
        el('label', { class: 'row' }, el('span', null, 'Arata'), el('select', { 'aria-label': 'Ce contrapartide se arata', onchange: function (ev) { my.filter = ev.target.value; draw(); } },
          FILTERS.map(function (f) {
            var n = stats.filter(function (s) { return inFilter(s, f[0]); }).length;
            return el('option', { value: f[0], selected: my.filter === f[0] }, f[1] + ' (' + nf0.format(n) + ')');
          }))),
        holder
      ];
    }

    // ---------------------------------------------------------------- liniile: propuneri, aplicare, anulare
    var STATUS = { created: 'a devenit o miscare noua', linked: 'legata de o miscare existenta', ignored: 'ignorata' };
    var SHOW_MAX = 300;
    function linesSection() {
      if (!data.lines.length) return null;
      var plans = proposals(data, ctx), parties = {};
      data.parties.forEach(function (p) { parties[p.id] = p; });
      my.view = my.view || 'open';
      my.choice = my.choice || {}; // linie -> bifata / debifata de mana; altfel bifate sunt propunerile fara „verifica”
      my.custom = my.custom || {}; // linie -> alegerea „Altfel…” (B.extras.custom), tinuta pana se aplica sau se inchide pagina
      var cOpts = { accounts: accounts, categories: ctx.state.categories, tags: ctx.state.tags || [] };
      var planOf = function (l) {
        var r = my.custom[l.id] ? X.custom(l, my.custom[l.id], cOpts) : null;
        return r && !r.error ? r : plans[l.id];
      };
      if (my.stmt && !data.statements.some(function (s) { return s.id === my.stmt; })) my.stmt = '';
      var stmtOk = function (l) { return !my.stmt || l.statement_id === my.stmt; };
      // legaturile facute cu regula veche, care au mutat miscarea in alta luna decat cea din foaie (se anuleaza si se leaga din nou)
      var moved = function (l) { return l.status === 'linked' && l.link_prev && l.link_prev.date && l.link_prev.date.slice(0, 7) !== l.date.slice(0, 7); };
      var movedCount = data.lines.filter(function (l) { return stmtOk(l) && moved(l); }).length;
      if (my.view === 'moved' && !movedCount) my.view = 'open';
      // legaturile facute cu regula veche in sens invers (o incasare legata de bani iesiti spre „Imprumuturi si depozite (import)”)
      var backwards = function (l) { return X.linkedBackwards(l, accounts); };
      var backCount = data.lines.filter(function (l) { return stmtOk(l) && backwards(l); }).length;
      if (my.view === 'backwards' && !backCount) my.view = 'open';
      var inView = function (l) { return my.view === 'open' ? l.status === 'new' : my.view === 'moved' ? moved(l) : my.view === 'backwards' ? backwards(l) : l.status !== 'new'; };
      var pre = data.lines.filter(function (l) { return stmtOk(l) && inView(l); }), byParty = {};
      pre.forEach(function (l) { byParty[l.party_id] = (byParty[l.party_id] || 0) + 1; });
      if (my.party && !byParty[my.party]) my.party = '';
      my.order = my.order || 'date';
      // numele contrapartidei; cand doua au acelasi nume (aceeasi persoana, alt IBAN), se adauga sfarsitul IBAN-ului
      var sameName = {};
      data.parties.forEach(function (p) { sameName[p.name] = (sameName[p.name] || 0) + 1; });
      var partyLabel = function (id) {
        var p = parties[id];
        if (!p) return '-';
        return (p.name || '-') + (sameName[p.name] > 1 ? ' (' + (p.iban ? '…' + p.iban.slice(-4) : p.card ? 'card' : p.key) + ')' : '');
      };
      var byLabel = function (a, b) { return partyLabel(a).localeCompare(partyLabel(b), 'ro', { sensitivity: 'base' }) || (a < b ? -1 : a > b ? 1 : 0); };
      var base = pre.filter(function (l) { return !my.party || l.party_id === my.party; });
      var months = {};
      base.forEach(function (l) { months[l.date.slice(0, 7)] = (months[l.date.slice(0, 7)] || 0) + 1; });
      if (my.month && !months[my.month]) my.month = '';
      var list = base.filter(function (l) { return !my.month || l.date.slice(0, 7) === my.month; });
      // „dupa cine”: liniile aceleiasi contrapartide una dupa alta (in fiecare grup, dupa data), ca sa se bifeze impreuna
      if (my.order === 'party') list = list.slice().sort(function (a, b) { return byLabel(a.party_id, b.party_id); });
      var checked = function (l) {
        var pr = planOf(l);
        if (my.view !== 'open' || !pr || !pr.action) return false;
        return l.id in my.choice ? my.choice[l.id] : !pr.careful;
      };
      var busy = false;

      async function send(items, done) {
        if (busy || !items.length) return;
        busy = true; ctx.message('');
        var total = { create: 0, link: 0, ignore: 0, reset: 0 };
        try {
          for (var i = 0; i < items.length; i += 100) {
            status.textContent = 'Rezolv liniile... ' + nf0.format(Math.min(i + 100, items.length)) + ' din ' + nf0.format(items.length);
            var res = await ctx.db.rpc('bank_lines_apply', { p_wallet: w, p_items: items.slice(i, i + 100) });
            if (res.error) throw new Error((i ? 'dupa ' + nf0.format(i) + ' linii rezolvate, ' : '') + ctx.explain(res.error));
            Object.keys(total).forEach(function (k) { total[k] += res.data[k] || 0; });
          }
        } catch (err) {
          busy = false; status.textContent = '';
          await reload();
          ctx.message('Liniile nu s-au rezolvat toate: ' + err.message, true);
          return;
        }
        busy = false;
        await reload(done(total));
      }
      function applyChecked() {
        var items = list.filter(checked).map(function (l) { return Object.assign({ line_id: l.id }, planOf(l).item); });
        send(items, function (t) {
          items.forEach(function (it) { delete my.custom[it.line_id]; delete my.choice[it.line_id]; });
          var parts = [];
          if (t.create) parts.push(t.create === 1 ? '1 miscare noua' : nf0.format(t.create) + ' miscari noi');
          if (t.link) parts.push(t.link === 1 ? '1 legata de o miscare existenta' : nf0.format(t.link) + ' legate de miscari existente');
          if (t.ignore) parts.push(t.ignore === 1 ? '1 ignorata' : nf0.format(t.ignore) + ' ignorate');
          return 'Am rezolvat ' + (items.length === 1 ? '1 linie' : nf0.format(items.length) + ' linii') + ': ' + parts.join(', ') + '.';
        });
      }
      function undo(lines) {
        send(lines.map(function (l) { return { line_id: l.id, action: 'reset' }; }), function () {
          return lines.length === 1 ? 'Linia este din nou de rezolvat.' : nf0.format(lines.length) + ' linii sunt din nou de rezolvat.';
        });
      }

      var holder = el('div');
      var applyBtn = el('button', { type: 'button', class: 'primary', onclick: applyChecked });
      function countChecked() {
        var n = list.filter(checked).length;
        applyBtn.textContent = 'Aplica propunerile bifate (' + nf0.format(n) + ')';
        applyBtn.disabled = !n;
      }
      function lineHead(l) {
        var p = parties[l.party_id], c = cents(l.amount);
        return [el('strong', null, dateText(l.date)), '\u00a0\u00a0', el('strong', { class: c < 0 ? 'neg' : null }, (c > 0 ? '+' : '') + nf2.format(Number(l.amount))),
          ' · ' + (l.party_name || (p && p.name) || '-'),
          el('span', { class: 'muted' }, ' · ' + (X.KIND_NAMES[l.kind] || l.kind) + (my.stmt ? '' : ' · ' + accountName(l.account_id)))];
      }
      // „Altfel…”: ce devine o singura linie, in locul propunerii (felul, categoria, contul, etichetele, nota).
      // Valorile de pornire vin din propunere; „Foloseste” verifica alegerea (B.extras.custom) si o bifeaza.
      function otherForm(l, pr, done) {
        var c = cents(l.amount), prev = my.custom[l.id], t0 = (pr && pr.item && pr.item.tx) || (pr && pr.tx) || {};
        var d = prev ? Object.assign({}, prev, { tags: (prev.tags || []).slice(), newTag: '' }) : {
          kind: pr && pr.action === 'ignore' ? 'ignore' : t0.kind || (c < 0 ? 'expense' : 'income'),
          category_id: t0.category_id || '', merchant: t0.merchant || l.party_name || '', note: t0.note || '',
          account_id: t0.kind === 'transfer' ? ((c < 0 ? t0.to_account_id : t0.account_id) || '') : '',
          tags: (t0.tags || []).slice(), newTag: ''
        };
        if (d.account_id === l.account_id) d.account_id = '';
        var box = el('div', { style: 'border:1px solid var(--line);border-radius:8px;padding:8px;margin-top:6px;max-width:560px' });
        var err = el('p', { class: 'status bad', role: 'alert' });
        var input = function (label, key, attrs) {
          return el('label', { class: 'field' }, label, el('input', Object.assign({ type: 'text', value: d[key] || '',
            oninput: function (ev) { d[key] = ev.target.value; } }, attrs || {})));
        };
        async function use() {
          err.textContent = '';
          var tags = d.tags.slice(), typed = String(d.newTag || '').trim();
          if ((d.kind === 'expense' || d.kind === 'income') && typed) {
            var known = (ctx.state.tags || []).filter(function (t) { return t.name.toLowerCase() === typed.toLowerCase(); })[0];
            if (known) { if (tags.indexOf(known.id) < 0) tags.push(known.id); }
            else {
              var res = await ctx.db.from('tags').insert({ wallet_id: w, name: typed }).select('id, name, active').single();
              if (res.error) { err.textContent = 'Eticheta noua nu s-a facut: ' + ctx.explain(res.error); return; }
              ctx.state.tags.push(res.data);
              tags.push(res.data.id);
            }
          }
          var ch = { kind: d.kind, category_id: d.category_id || null, account_id: d.account_id || null, merchant: d.merchant, note: d.note,
            tags: d.kind === 'expense' || d.kind === 'income' ? tags : [] };
          var r = X.custom(l, ch, cOpts);
          if (r.error) { err.textContent = r.error; return; }
          my.custom[l.id] = ch;
          my.choice[l.id] = true;
          done();
        }
        function fill() {
          box.textContent = '';
          var kinds = [['expense', 'Cheltuiala'], ['income', 'Venit'],
            ['transfer', c < 0 ? 'Transfer catre un cont din portofel' : 'Transfer dintr-un cont din portofel'], ['ignore', 'De ignorat']];
          ctx.add(box, el('label', { class: 'field' }, 'Ce este linia', el('select', { onchange: function (ev) {
            d.kind = ev.target.value;
            if (d.kind !== 'expense' && d.kind !== 'income') d.category_id = '';
            else if (d.category_id && !ctx.state.categories.some(function (x) { return x.id === d.category_id && x.kind === d.kind; })) d.category_id = '';
            fill();
          } }, kinds.map(function (k) { return el('option', { value: k[0], selected: d.kind === k[0] || null }, k[1]); }))));
          if (d.kind === 'expense' || d.kind === 'income') {
            var cats = ctx.state.categories.filter(function (x) { return x.kind === d.kind && (x.active || x.id === d.category_id); });
            ctx.add(box, el('label', { class: 'field' }, 'Categoria', el('select', { onchange: function (ev) { d.category_id = ev.target.value; } },
              [el('option', { value: '' }, '— fara categorie —')].concat(cats.map(function (x) {
                return el('option', { value: x.id, selected: x.id === d.category_id || null }, x.name);
              })))));
            ctx.add(box, input(d.kind === 'expense' ? 'Comerciant / cui' : 'De la cine', 'merchant'));
            var tags = (ctx.state.tags || []).filter(function (t) { return t.active || d.tags.indexOf(t.id) >= 0; });
            ctx.add(box, el('div', { class: 'field' }, el('span', null, 'Etichete (de ex. gospodaria pentru care s-a platit)'),
              tags.length ? el('div', { class: 'chips' }, tags.map(function (t) {
                var b = el('button', { type: 'button', class: 'chip toggle', 'aria-pressed': d.tags.indexOf(t.id) >= 0 ? 'true' : 'false', onclick: function () {
                  var i = d.tags.indexOf(t.id);
                  if (i >= 0) d.tags.splice(i, 1); else d.tags.push(t.id);
                  b.setAttribute('aria-pressed', i >= 0 ? 'false' : 'true');
                } }, t.name);
                return b;
              })) : null,
              el('input', { type: 'text', value: d.newTag, placeholder: 'eticheta noua', 'aria-label': 'Eticheta noua', oninput: function (ev) { d.newTag = ev.target.value; } })));
          } else if (d.kind === 'transfer') {
            var mine = accounts.filter(function (a) { return a.id === l.account_id; })[0];
            ctx.add(box, el('label', { class: 'field' }, c < 0 ? 'Catre contul' : 'Din contul', el('select', { onchange: function (ev) { d.account_id = ev.target.value; } },
              [el('option', { value: '' }, '— alege contul —')].concat(accounts.filter(function (a) { return a.id !== l.account_id; }).map(function (a) {
                return el('option', { value: a.id, selected: a.id === d.account_id || null }, a.name + ' (' + a.currency + ')' + (mine && a.currency !== mine.currency ? ' – alta moneda' : ''));
              })))));
            ctx.add(box, el('p', { class: 'muted' }, 'Un imprumut dat si restituirea lui primita (sau un imprumut primit si restituirea lui data) sunt ' +
              'transferuri cu acelasi cont de imprumuturi; directia o da semnul sumei. Spune in nota ce a fost.'));
          }
          if (d.kind !== 'ignore') ctx.add(box, input('Nota', 'note'));
          ctx.add(box, [err, el('div', { class: 'row' },
            el('button', { type: 'button', onclick: use }, 'Foloseste'),
            el('button', { type: 'button', onclick: function () { done(true); } }, 'Renunta'))]);
        }
        fill();
        return box;
      }

      function openItem(l) {
        var pr = planOf(l) || { action: null, text: '-' }, mine = !!pr.custom;
        var details = l.details ? el('div', { class: 'muted', style: 'overflow-wrap:anywhere' }, String(l.details).replace(/\n/g, ' · ')) : null;
        var box = pr.action ? el('input', { type: 'checkbox', checked: checked(l) || null, 'aria-label': 'Aplica propunerea pentru linia din ' + dateText(l.date),
          onchange: function (ev) { my.choice[l.id] = ev.target.checked; countChecked(); } }) : null;
        var formBox = el('div'), li;
        var again = function () { var n = openItem(l); li.replaceWith(n); countChecked(); summarize(); };
        var other = el('button', { type: 'button', 'aria-expanded': 'false', 'aria-label': (mine ? 'Schimba alegerea' : 'Altfel') + ' pentru linia din ' + dateText(l.date),
          onclick: function () {
            var open = !!formBox.firstChild;
            formBox.textContent = '';
            other.setAttribute('aria-expanded', open ? 'false' : 'true');
            if (!open) ctx.add(formBox, otherForm(l, pr, function (cancel) {
              if (cancel) { formBox.textContent = ''; other.setAttribute('aria-expanded', 'false'); other.focus(); } else again();
            }));
          } }, mine ? 'Schimba alegerea' : 'Altfel…');
        li = el('li', { style: 'border-top:1px solid var(--line);padding:8px 0', 'data-line': l.id },
          el('div', null, lineHead(l)), details,
          el('div', { class: 'row', style: 'align-items:flex-start;justify-content:space-between' },
            el('label', { class: 'row', style: 'align-items:flex-start;flex-wrap:nowrap;flex:1 1 280px;margin:0;font-size:inherit;color:inherit' }, box,
              el('span', { class: pr.action ? null : 'muted', style: pr.action === 'link' || mine ? 'font-weight:600' : null }, pr.text)),
            el('span', { class: 'row', style: 'flex:0 0 auto;margin:0' }, other,
              mine ? el('button', { type: 'button', onclick: function () { delete my.custom[l.id]; delete my.choice[l.id]; again(); } }, 'Inapoi la propunere') : null)),
          formBox);
        return li;
      }

      var shown = list.slice(0, SHOW_MAX);
      // in ordinea „dupa cine”, fiecare grup are un antet cu numele, cate linii are si bifarea / anularea lui intreaga
      function groupHead(id) {
        var group = shown.filter(function (l) { return l.party_id === id; });
        var n = group.length === 1 ? '1 linie' : nf0.format(group.length) + ' linii', who = partyLabel(id);
        var setGroup = function (on) { group.forEach(function (l) { my.choice[l.id] = on; }); redrawLines(); };
        return el('li', { class: 'group-head' }, el('strong', null, who), el('span', { class: 'muted' }, ' · ' + n),
          el('span', { class: 'row', style: 'margin-left:auto' }, my.view === 'open' ? [
            el('button', { type: 'button', 'aria-label': 'Bifeaza toate liniile pentru ' + who, onclick: function () { setGroup(true); } }, 'Bifeaza'),
            el('button', { type: 'button', 'aria-label': 'Debifeaza toate liniile pentru ' + who, onclick: function () { setGroup(false); } }, 'Debifeaza')
          ] : el('button', { type: 'button', 'aria-label': 'Anuleaza rezolvarea tuturor liniilor pentru ' + who, onclick: function () {
            if (window.confirm('Anulezi rezolvarea pentru ' + n + ' cu „' + who + '”? Liniile redevin de rezolvat.')) undo(group);
          } }, 'Anuleaza grupul')));
      }
      var items = [];
      shown.forEach(function (l, i) {
        if (my.order === 'party' && !my.party && (i === 0 || shown[i - 1].party_id !== l.party_id)) items.push(groupHead(l.party_id));
        if (my.view === 'open') { items.push(openItem(l)); return; }
        var details = l.details ? el('div', { class: 'muted', style: 'overflow-wrap:anywhere' }, String(l.details).replace(/\n/g, ' · ')) : null;
        items.push(el('li', { style: 'border-top:1px solid var(--line);padding:8px 0' }, el('div', null, lineHead(l)), details,
          el('div', { class: 'row' }, el('span', null, (STATUS[l.status] || l.status) + (moved(l) ? '; a mutat miscarea din ' + dateText(l.link_prev.date) + ', din alta luna' : '') + (backwards(l) ? '; pare legata in sens invers' : '')),
            el('button', { type: 'button', 'aria-label': 'Anuleaza rezolvarea liniei din ' + dateText(l.date), onclick: function () { undo([l]); } }, 'Anuleaza'))));
      });
      ctx.add(holder, items.length ? el('ul', { style: 'list-style:none;padding:0;margin:0' }, items)
        : el('p', { class: 'muted' }, my.view === 'open' ? 'Nicio linie de rezolvat aici.' : 'Nicio linie rezolvata aici.'));
      if (list.length > SHOW_MAX) ctx.add(holder, el('p', { class: 'note' }, 'Se arata primele ' + nf0.format(SHOW_MAX) + ' din ' + nf0.format(list.length) +
        ' linii; alege o luna ca sa le vezi pe toate. „Aplica” se refera doar la cele aratate.'));

      var whole = list, summary = el('p');
      function summarize() {
        if (my.view !== 'open') return;
        var sum = { link: 0, create: 0, ignore: 0, none: 0, careful: 0, custom: 0 };
        whole.forEach(function (l) { var pr = planOf(l) || {}; sum[pr.action || 'none']++; if (pr.careful) sum.careful++; if (pr.custom) sum.custom++; });
        summary.textContent = nf0.format(whole.length) + ' linii: ' +
          nf0.format(sum.link) + ' se leaga de miscari existente, ' + nf0.format(sum.create) + ' devin miscari noi, ' + nf0.format(sum.ignore) + ' se ignora, ' +
          nf0.format(sum.none) + ' asteapta lamurirea contrapartidei' + (sum.careful ? '; ' + nf0.format(sum.careful) + ' dintre miscarile noi sunt in luni din foaie si sunt nebifate' : '') +
          (sum.custom ? '; ' + (sum.custom === 1 ? 'una e aleasa' : nf0.format(sum.custom) + ' sunt alese') + ' de tine cu „Altfel…”' : '') + '.';
      }
      summarize();
      var refresh = redrawLines;
      var setAll = function (on) { shown.forEach(function (l) { my.choice[l.id] = on; }); refresh(); };
      list = shown; // „Aplica” lucreaza doar pe liniile aratate
      countChecked();

      return [
        el('h3', null, '3 · Liniile: ce devine fiecare'),
        el('p', { class: 'muted' }, 'Pentru fiecare linie de rezolvat, aplicatia propune: legarea de o miscare care exista deja (aceeasi suma, data la cel mult ' +
          DAYS + ' zile; o miscare din foaie fara zi scrisa, pusa pe 13, se potriveste cu orice zi din luna ei), mutata atunci pe contul din extras si, daca e in aceeasi luna, la ziua din extras (luna din foaie nu se schimba); ' +
          'altfel o miscare noua sau ignorarea, dupa ce ai ales la „Cu cine”. In lunile care exista deja in foaie, miscarile noi sunt propuse nebifate: verifica intai sa nu fie trecute acolo altfel. ' +
          'Cu „Altfel…” alegi pentru o singura linie altceva decat propunerea (de exemplu o factura platita pentru alta gospodarie, cu eticheta ei, ' +
          'sau o plata catre o persoana care e de fapt o restituire); contrapartida ramane cum era, iar alegerea se tine pana aplici sau inchizi pagina. ' +
          'Se aplica doar ce bifezi; orice rezolvare se poate anula.'),
        el('div', { class: 'filters' },
          el('label', null, 'Arata', el('select', { 'aria-label': 'Liniile aratate', onchange: function (ev) { my.view = ev.target.value; my.month = ''; refresh(); } },
            el('option', { value: 'open', selected: my.view === 'open' || null }, 'de rezolvat'), el('option', { value: 'done', selected: my.view === 'done' || null }, 'rezolvate'),
            movedCount ? el('option', { value: 'moved', selected: my.view === 'moved' || null }, 'legate care au mutat miscarea in alta luna (' + nf0.format(movedCount) + ')') : null,
            backCount ? el('option', { value: 'backwards', selected: my.view === 'backwards' || null }, 'legate in sens invers (' + nf0.format(backCount) + ')') : null)),
          data.statements.length > 1 ? el('label', null, 'Extrasul', el('select', { 'aria-label': 'Extrasul liniilor', onchange: function (ev) { my.stmt = ev.target.value; my.month = ''; refresh(); } },
            [el('option', { value: '' }, 'toate')].concat(data.statements.map(function (s) {
              return el('option', { value: s.id, selected: my.stmt === s.id || null }, accountName(s.account_id) + ', ' + dateText(s.period_from) + ' – ' + dateText(s.period_to));
            })))) : null,
          el('label', null, 'Luna', el('select', { 'aria-label': 'Luna liniilor de rezolvat', onchange: function (ev) { my.month = ev.target.value; refresh(); } },
            [el('option', { value: '' }, 'toate (' + nf0.format(base.length) + ')')].concat(Object.keys(months).sort().map(function (m) {
              return el('option', { value: m, selected: my.month === m || null }, monthText(m) + ' (' + nf0.format(months[m]) + ')');
            })))),
          el('label', null, 'Cu cine', el('select', { 'aria-label': 'Contrapartida liniilor', onchange: function (ev) { my.party = ev.target.value; my.month = ''; refresh(); } },
            [el('option', { value: '' }, 'toate (' + nf0.format(pre.length) + ')')].concat(Object.keys(byParty).sort(byLabel).map(function (id) {
              return el('option', { value: id, selected: my.party === id || null }, partyLabel(id) + ' (' + nf0.format(byParty[id]) + ')');
            })))),
          el('label', null, 'Ordinea', el('select', { 'aria-label': 'Ordinea liniilor', onchange: function (ev) { my.order = ev.target.value; refresh(); } },
            el('option', { value: 'date', selected: my.order === 'date' || null }, 'dupa data'),
            el('option', { value: 'party', selected: my.order === 'party' || null }, 'dupa cine (grupate)')))),
        movedCount && my.view !== 'moved' ? el('p', { class: 'note' }, nf0.format(movedCount) + (movedCount === 1 ? ' legatura facuta inainte a mutat miscarea' : ' legaturi facute inainte au mutat miscarea') +
          ' din foaie in alta luna (de exemplu o plata din 30 iunie, executata de banca pe 1 iulie, a trecut in iulie). Acum luna din foaie nu se mai schimba; ' +
          'anuleaza-le si leaga-le din nou ca sa revina in luna lor. ', el('button', { type: 'button', onclick: function () { my.view = 'moved'; my.month = ''; my.party = ''; refresh(); } }, 'Arata-le')) : null,
        my.view === 'moved' ? el('p', { class: 'row' }, el('span', null, 'Anularea le readuce data si contul de dinainte; apoi apar la „de rezolvat”, cu propunerea noua.'),
          el('button', { type: 'button', onclick: function () {
            var all = data.lines.filter(function (l) { return stmtOk(l) && moved(l); });
            if (window.confirm('Anulezi ' + (all.length === 1 ? 'legatura' : 'cele ' + all.length + ' legaturi') + ' care au mutat miscarea in alta luna?')) undo(all);
          } }, 'Anuleaza toate (' + nf0.format(movedCount) + ')')) : null,
        backCount && my.view !== 'backwards' ? el('p', { class: 'note' }, (backCount === 1 ? 'O linie pare legata' : nf0.format(backCount) + ' linii par legate') + ' in sens invers: o incasare legata de bani iesiti spre „' +
          B.importer.LOANS + '”, sau o plata legata de bani intorsi. Acum nu se mai leaga asa; anuleaza legatura si rezolva linia din nou. ',
          el('button', { type: 'button', onclick: function () { my.view = 'backwards'; my.month = ''; my.party = ''; refresh(); } }, 'Arata')) : null,
        my.view === 'backwards' ? el('p', { class: 'row' }, el('span', null, 'Anularea pune la loc contul si data miscarii; apoi linia apare la „de rezolvat”, cu propunerea noua.'),
          el('button', { type: 'button', onclick: function () {
            var all = data.lines.filter(function (l) { return stmtOk(l) && backwards(l); });
            if (window.confirm('Anulezi ' + (all.length === 1 ? 'legatura' : 'cele ' + all.length + ' legaturi') + ' in sens invers?')) undo(all);
          } }, 'Anuleaza toate (' + nf0.format(backCount) + ')')) : null,
        my.view === 'open' ? summary : null,
        my.view === 'open' ? el('p', { class: 'row' }, applyBtn,
          el('button', { type: 'button', onclick: function () { setAll(true); } }, 'Bifeaza tot'),
          el('button', { type: 'button', onclick: function () { setAll(false); } }, 'Debifeaza tot')) : null,
        holder
      ];
    }

    // ---------------------------------------------------------------- depozitele: unul pe IBAN, cu comentariul lui
    // Comentariul sta pe contrapartida (bank_parties.note), deci ramane si daca extrasul se sterge si se incarca din nou.
    function depositsSection() {
      var list = X.deposits(data.lines, data.parties);
      if (!list.length) return null;
      var STATE = { open: 'fara scadenta in extrasele incarcate', closed: 'ajuns la termen', partial: 'intors doar in parte', unknown: 'deschiderea nu e in extrasele incarcate' };
      var currencyOf = function (id) { return (accounts.filter(function (a) { return a.id === id; })[0] || {}).currency || ''; };
      var events = function (xs) { return xs.map(function (x) { return dateText(x.date) + ' (' + lei(x.cents) + ')'; }).join(', '); };
      function comment(d) {
        var p = d.party, said = el('span', { class: 'muted', role: 'status' });
        var input = el('input', { type: 'text', maxlength: 200, value: p.note || '', placeholder: 'de ex. pentru ce a fost', 'aria-label': 'Comentariu pentru depozitul ' + (p.iban ? ibanText(p.iban) : p.name || ''),
          onchange: async function () {
            var v = input.value.trim() || null;
            said.textContent = 'Salvez...';
            var res = await ctx.db.from('bank_parties').update({ note: v }).eq('id', p.id).select('id');
            if (res.error || !res.data || !res.data.length) {
              said.textContent = 'Nesalvat';
              ctx.message('Comentariul nu s-a salvat: ' + (res.error ? ctx.explain(res.error) : 'baza nu a primit modificarea.'), true);
            } else { p.note = v; said.textContent = 'Salvat'; }
          } });
        return el('div', { class: 'row' }, el('label', { class: 'field', style: 'flex:1 1 260px;max-width:520px' }, 'Comentariu', input), said);
      }
      var total = {}; // pe moneda: cat e in depozitele fara scadenta si cata dobanda s-a incasat
      list.forEach(function (d) {
        var t = total[currencyOf(d.account_id)] || (total[currencyOf(d.account_id)] = { out: 0, interest: 0 });
        if (d.opened.length) t.out += Math.max(0, d.openedCents - d.closedCents);
        t.interest += d.interestCents;
      });
      return [
        el('h3', null, '4 · Depozite (' + nf0.format(list.length) + ')'),
        el('p', { class: 'muted' }, 'Din liniile extraselor incarcate, rezolvate sau nu; un rand pe IBAN de depozit. ' + Object.keys(total).map(function (cur) {
          return 'Inca neintors: ' + lei(total[cur].out) + ' ' + cur + '; dobanda incasata: ' + lei(total[cur].interest) + ' ' + cur + '.';
        }).join(' ')),
        el('ul', { style: 'list-style:none;padding:0;margin:0' }, list.map(function (d) {
          return el('li', { style: 'border-top:1px solid var(--line);padding:8px 0', 'data-deposit': d.party.id },
            el('div', null, el('strong', null, lei(d.openedCents || d.closedCents) + ' ' + currencyOf(d.account_id)), ' · ' + STATE[d.state]),
            el('div', null, [d.opened.length ? 'deschis ' + events(d.opened) : '', d.closed.length ? 'capital intors ' + events(d.closed) : '', 'dobanda ' + lei(d.interestCents)].filter(Boolean).join(' · ')),
            el('div', { class: 'muted', style: 'overflow-wrap:anywhere' }, (d.party.iban ? ibanText(d.party.iban) : d.party.name || '-') + ' · ' + accountName(d.account_id)),
            comment(d),
            d.todo ? el('button', { type: 'button', onclick: function () {
              my.view = 'open'; my.party = d.party.id; my.month = ''; my.stmt = '';
              redrawLines();
              linesBox.scrollIntoView({ block: 'start' });
            } }, 'Liniile de rezolvat (' + nf0.format(d.todo) + ')') : null);
        }))
      ];
    }

    // ---------------------------------------------------------------- cardul
    var body = [
      el('p', { class: 'muted' }, 'Incarci extrasele de cont descarcate din internet banking (deocamdata Raiffeisen, fisierul xlsx), iar liniile lor ' +
        'asteapta aici sa fie rezolvate: cheltuiala, venit, transfer intre conturi, sau legate de o miscare care exista deja ' +
        '(de exemplu una importata din foaie). Fisierul se citeste in browser; in baza ajung doar liniile.'),
      el('label', { class: 'field', style: 'max-width:420px' }, 'Extrasul de cont (.xlsx)',
        el('input', { type: 'file', accept: '.xlsx', onchange: function (ev) { readFile(ev.target.files[0]); ev.target.value = ''; } }))
    ];
    if (current) body.push(fileSection());
    // cele patru parti (extrasele, contrapartidele, liniile, depozitele) au fiecare chenarul si fundalul ei, ca sa se vada unde incepe fiecare
    var linesBox = el('div', { class: 'zone', id: 'extras-linii' });
    function redrawLines() { linesBox.textContent = ''; var s = linesSection(); linesBox.hidden = !s; ctx.add(linesBox, s); }
    if (data) {
      var parts = partiesSection();
      var deps = depositsSection(), depsBox = deps ? el('div', { class: 'zone', id: 'extras-depozite' }, deps) : null;
      body.push(el('div', { class: 'zone' }, el('h3', null, '1 · Extrase incarcate'), statementsSection(),
        depsBox ? el('p', null, el('button', { type: 'button', onclick: function () { depsBox.scrollIntoView({ block: 'start' }); } }, 'Vezi depozitele')) : null),
      parts ? el('div', { class: 'zone' }, parts) : null, linesBox, depsBox);
      redrawLines();
    }
    else if (my.open) { status.textContent = 'Citesc extrasele...'; setTimeout(function () { reload(); }, 0); }
    body.push(status);

    var open = data ? data.lines.filter(function (l) { return l.status === 'new'; }).length : 0;
    var box = el('details', { open: my.open || !!current || null },
      el('summary', null, el('strong', null, 'Extrase bancare'), open ? ' (' + nf0.format(open) + ' linii de rezolvat)' : ''),
      body);
    box.addEventListener('toggle', function () {
      my.open = box.open;
      if (box.open && !cache[w]) reload();
    });
    return el('section', { class: 'card', id: 'extras' }, box);
  }

  B.extrasView = { card: card, preview: preview, partyStats: partyStats, load: load, proposals: proposals, DAYS: DAYS };
})(window.Buget = window.Buget || {});
