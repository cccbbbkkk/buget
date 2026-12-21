// Cardul „Extras bancar (previzualizare)” din portofelul personal: alegi un extras de cont xlsx si vezi ce ar face
// aplicatia cu fiecare linie (contrapartidele, propunerile, lunile). Nu salveaza nimic: fisierul se citeste in browser
// (js/extras.js) si ramane acolo. Importul propriu-zis vine dupa ce exista tabelele lui in baza.
(function (B) {
  'use strict';

  var current = null; // { name, st (extrasul citit), an (analiza), month ('' = toate lunile) }

  function dateText(iso) { return iso ? iso.slice(8, 10) + '.' + iso.slice(5, 7) + '.' + iso.slice(0, 4) : '-'; }
  var MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
  function monthText(m) { return MONTHS[+m.slice(5, 7) - 1] + ' ' + m.slice(0, 4); }
  function ibanText(iban) { return iban ? iban.replace(/(.{4})/g, '$1 ').trim() : ''; }

  function preview(st, name) { current = { name: name, st: st, an: B.extras.analyze(st), month: '' }; }

  function card(ctx) {
    var X = B.extras, el = ctx.el, nf2 = ctx.nf2, nf0 = new Intl.NumberFormat('ro-RO');
    var lei = function (cents) { return nf2.format(cents / 100); };

    async function readFile(file) {
      if (!file) return;
      ctx.message('');
      try {
        preview(await X.read(await file.arrayBuffer()), file.name);
        ctx.render();
        document.getElementById('extras').scrollIntoView({ block: 'start' });
      } catch (err) { ctx.message('Extrasul nu a putut fi citit: ' + (err && err.message ? err.message : err), true); }
    }

    var body = [
      el('p', { class: 'muted' }, 'Citeste un extras de cont descarcat din internet banking (deocamdata Raiffeisen, fisierul xlsx) si arata ce ar face ' +
        'aplicatia cu fiecare linie. Deocamdata nu se salveaza nimic: este o previzualizare. Fisierul se citeste in browser si nu pleaca nicaieri.'),
      el('label', { class: 'field', style: 'max-width:420px' }, 'Extrasul de cont (.xlsx)',
        el('input', { type: 'file', accept: '.xlsx', onchange: function (ev) { readFile(ev.target.files[0]); ev.target.value = ''; } }))
    ];

    if (current) {
      var st = current.st, an = current.an, c = st.check;
      var outs = st.lines.filter(function (l) { return l.cents < 0; }), ins = st.lines.length - outs.length;
      body.push(
        el('h3', null, 'Ce am gasit in „' + current.name + '”'),
        el('ul', null,
          el('li', null, 'Contul ', el('strong', null, ibanText(st.iban)), ' (' + [st.currency, st.accountType].filter(Boolean).join(', ') + '), perioada ' +
            dateText(st.periodFrom) + ' – ' + dateText(st.periodTo) + '; extras generat pe ' + dateText(st.generatedOn) + '.'),
          el('li', null, 'Sold initial ' + (st.opening === null ? '-' : nf2.format(st.opening)) + ', sold final ' + (st.closing === null ? '-' : nf2.format(st.closing)) + '. ' +
            nf0.format(st.lines.length) + ' linii: ' + nf0.format(outs.length) + ' plati (' + nf2.format(c.sumDebit) + '), ' + nf0.format(ins) + ' incasari (' + nf2.format(c.sumCredit) + ').'),
          el('li', null, c.ok
            ? el('span', { class: 'status ok', style: 'white-space:normal' }, '✓ Liniile dau exact totalurile din antetul extrasului (plati, incasari, sold final).')
            : el('span', { class: 'status bad', style: 'white-space:normal' }, '✗ ' + c.problems.join(' '))),
          el('li', null, 'Propuneri: ' + nf0.format(an.counts.expense) + ' cheltuieli, ' + nf0.format(an.counts.income) + ' venituri, ' +
            nf0.format(an.counts.transfer) + ' transferuri intre conturile tale sau spre numerar (nu sunt cheltuieli), ' +
            nf0.format(an.counts.unclear) + ' de lamurit: platile catre persoane si banii primiti de la persoane pot fi cheltuieli / venituri, ' +
            'transferuri in contul altui membru al portofelului sau imprumuturi; din extras nu se poate sti, le vei spune tu la import.')),
        el('p', { class: 'muted' }, 'Data unei plati cu cardul este ziua in care ai platit (scrisa in descriere), nu ziua in care a inregistrat-o banca; ' +
          'de aceea o plata poate cadea in luna dinaintea extrasului.'),

        el('h3', null, 'Pe luni (dupa data platii)'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Luna'), el('th', { scope: 'col', class: 'n' }, 'Linii'),
            el('th', { scope: 'col', class: 'n' }, 'Plati'), el('th', { scope: 'col', class: 'n' }, 'Incasari'))),
          el('tbody', null, an.months.map(function (m) {
            return el('tr', null, el('td', null, monthText(m.month)), el('td', { class: 'n' }, nf0.format(m.count)),
              el('td', { class: 'n' }, lei(m.outCents)), el('td', { class: 'n' }, lei(m.inCents)));
          })))),

        el('h3', null, 'Cu cine (' + nf0.format(an.parties.length) + ', fiecare o singura data)'),
        el('p', { class: 'muted' }, 'Fiecare IBAN apare o data, oricate linii ar avea; la plata cu cardul, comerciantul. „Ce pare” este ghicit din extras: ' +
          'la import vei putea spune ce este fiecare (un cont al tau, o persoana, un furnizor), iar aplicatia va tine minte.'),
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
          })))));

      // Liniile, filtrate pe luna; la schimbarea lunii se inlocuieste doar tabelul, ca pagina sa nu sara.
      var holder = el('div', { class: 'scroll' });
      var drawLines = function () {
        var list = an.lines.filter(function (x) { return !current.month || x.line.date.slice(0, 7) === current.month; });
        holder.textContent = '';
        ctx.add(holder, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col', class: 'n' }, 'Suma'),
            ['Fel', 'Cine', 'Detalii', 'Propunere'].map(function (t) { return el('th', { scope: 'col' }, t); }))),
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
      body.push(
        el('h3', null, 'Liniile'),
        el('label', { class: 'row' }, el('span', null, 'Luna'), el('select', { 'aria-label': 'Luna liniilor afisate', onchange: function (ev) { current.month = ev.target.value; drawLines(); } },
          [el('option', { value: '' }, 'toate (' + nf0.format(an.lines.length) + ')')].concat(an.months.map(function (m) {
            return el('option', { value: m.month, selected: m.month === current.month }, monthText(m.month) + ' (' + nf0.format(m.count) + ')');
          })))),
        holder,
        el('p', null, el('button', { type: 'button', onclick: function () { current = null; ctx.render(); } }, 'Inchide previzualizarea')));
    }

    return el('section', { class: 'card', id: 'extras' }, el('details', { open: !!current || null },
      el('summary', null, el('strong', null, 'Extras bancar'), ' (previzualizare)'), body));
  }

  B.extrasView = { card: card, preview: preview };
})(window.Buget = window.Buget || {});
