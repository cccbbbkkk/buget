// Cardul „Extrase bancare” din portofelul personal (tabelele din migrarea 0012).
//   1. Alegi un extras de cont xlsx (deocamdata Raiffeisen): se citeste in browser (js/extras.js) si se arata ce contine.
//   2. Il incarci pe contul lui din portofel (recunoscut dupa IBAN, sau ales o data): liniile intra in baza ca „de rezolvat”,
//      fara sa devina inca miscari. Reincarcarea aceluiasi extras nu dubleaza nimic.
//   3. Contrapartidele (cu cine faci plati, fiecare o singura data) primesc ce inseamna: cheltuiala, venit, transfer catre
//      un cont din portofel, de ignorat; gol = de lamurit. Rezolvarea liniilor pe baza lor este pasul urmator.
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
      all(function () { return db.from('bank_lines').select('id, statement_id, account_id, party_id, party_name, date, amount, kind, status').eq('wallet_id', w).order('date').order('id'); })
    ]);
    cache[w] = { statements: res[0], parties: res[1], lines: res[2] };
    return cache[w];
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
          }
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
            meaning(s));
        })));
      }
      draw();
      return [
        el('h3', null, 'Cu cine'),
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

    // ---------------------------------------------------------------- cardul
    var body = [
      el('p', { class: 'muted' }, 'Incarci extrasele de cont descarcate din internet banking (deocamdata Raiffeisen, fisierul xlsx), iar liniile lor ' +
        'asteapta aici sa fie rezolvate: cheltuiala, venit, transfer intre conturi, sau legate de o miscare care exista deja ' +
        '(de exemplu una importata din foaie). Fisierul se citeste in browser; in baza ajung doar liniile.'),
      el('label', { class: 'field', style: 'max-width:420px' }, 'Extrasul de cont (.xlsx)',
        el('input', { type: 'file', accept: '.xlsx', onchange: function (ev) { readFile(ev.target.files[0]); ev.target.value = ''; } }))
    ];
    if (current) body.push(fileSection());
    if (data) body.push(el('h3', null, 'Extrase incarcate'), statementsSection(), partiesSection());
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

  B.extrasView = { card: card, preview: preview, partyStats: partyStats, load: load };
})(window.Buget = window.Buget || {});
