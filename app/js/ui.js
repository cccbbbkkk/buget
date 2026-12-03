// Interfata: incarcare fisier, taburi de analiza. Tot textul venit din fisier intra in pagina ca text, nu ca HTML.
(function (B) {
  'use strict';

  var state = { data: null, wb: null, name: '', tab: 'rezumat', month: 0, tipThreshold: 15, merchantFilter: '' };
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
    state.wb = wb; state.name = name;
    state.data = B.chelt.analyze(wb, { tipThreshold: state.tipThreshold });
    var months = state.data.months, last = 0;
    months.forEach(function (m) { if (m.cheltuit !== 0) last = m.index; });
    state.month = last;
    $('start').hidden = true; $('work').hidden = false; $('source').hidden = false;
    $('source-name').textContent = name;
    render();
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
    state.data = null; state.wb = null; state.name = ''; state.tab = 'rezumat'; state.merchantFilter = '';
    $('file').value = '';
    $('start').hidden = false; $('work').hidden = true; $('source').hidden = true;
    $('view').textContent = '';
    if (clearStore) B.store.clear();
  }
  function readFile(file) {
    if (!file) return;
    file.arrayBuffer().then(function (buf) { loadBuffer(buf, file.name, true); });
  }

  // ---------- taburi ----------
  var TABS = [
    ['rezumat', 'Rezumat'], ['luni', 'Pe luni'], ['luna', 'Detaliu luna'], ['comercianti', 'Comercianti'],
    ['venituri', 'Venituri si solduri'], ['verificari', 'Verificari']
  ];
  function render() {
    var tabs = $('tabs'); tabs.textContent = '';
    TABS.forEach(function (t) {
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
      var hit = svg('rect', { class: 'hit', x: x, y: top, width: bw, height: ph, tabindex: 0, 'aria-label': m.label + ': ' + f0(valueOf(m)) + ' lei' });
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
          tile('Venituri incasate', f0(income) + ' lei', 'din formulele soldurilor'),
          tile('Transferuri', f0(transfers) + ' lei', 'categoria Datorii'),
          tile('Bacsis', f0(tips) + ' lei', 'prag ' + d.meta.tipThreshold + ' lei pe termen'))),
      h('div', { class: 'card' },
        h('h2', null, 'Cheltuieli pe luna'),
        h('p', { class: 'muted' }, 'Lei, fara transferuri. Atinge o luna pentru detalii; tabelul complet este in „Pe luni”.'),
        monthChart(d, function (m) { return m.cheltuitFaraTransferuri; }, 'Cheltuieli pe luna, in lei')),
      h('div', { class: 'card' },
        h('h2', null, 'Pe categorii'),
        table([{ t: 'Categorie' }, { t: 'Cheltuit', n: 1 }, { t: '' }, { t: 'Medie / luna', n: 1 }, { t: 'Linii', n: 1 }, { t: 'Randuri in fisier' }],
          catRows.map(function (r) {
            return h('tr', null, td(r.c.name + (r.c.transfer ? ' (transferuri)' : '')), td(f0(r.total), 'n'),
              h('td', { class: 'bar-cell' }, h('div', { class: 'bar', style: 'width:' + Math.max(0, r.total / maxCat * 100).toFixed(1) + '%' })),
              td(f0(used.length ? r.total / used.length : 0), 'n'), td(f0(r.lines), 'n'), h('td', { class: 'ref' }, r.c.rowStart + '-' + r.c.rowEnd));
          })))
    ];
  };

  VIEWS.luni = function (d) {
    var rows = d.months.map(function (m) {
      return h('tr', { class: 'click', onclick: function () { openMonth(m.index); } },
        td(m.label), td(f0(m.estimat), 'n'), td(f0(m.cheltuit), 'n'), td(f0(m.cheltuitFaraTransferuri), 'n'),
        td(f0(m.incomeReceived), 'n'), td(f0(m.recon.arRamane), 'n'), td(f0(m.recon.sunt), 'n'), td(m.lineCount, 'n'),
        h('td', null, h('span', { class: 'status ' + (m.checkOk ? 'ok' : 'bad') }, m.checkOk ? '✓ corect' : '✗ difera')));
    });
    return h('div', { class: 'card' },
      h('h2', null, 'Toate lunile'),
      h('p', { class: 'muted' }, 'Sume in lei. „Verificare” compara totalul recalculat aici cu totalul din fisier (randul TOTAL).'),
      table([{ t: 'Luna' }, { t: 'Estimat', n: 1 }, { t: 'Cheltuit', n: 1 }, { t: 'Fara transferuri', n: 1 }, { t: 'Venituri', n: 1 },
        { t: 'Ar ramane', n: 1 }, { t: 'Sold real', n: 1 }, { t: 'Linii', n: 1 }, { t: 'Verificare' }], rows));
  };

  function termChips(line) {
    if (!line.terms || line.terms.length < 2) return null;
    return h('div', { class: 'chips' }, line.terms.map(function (t) {
      var cls = 'chip' + (t.group ? ' g1' : '') + (t.tip ? ' tip' : '') + (t.value < 0 ? ' neg' : '');
      return h('span', { class: cls, title: t.tip ? 'bacsis' : t.group ? 'grupul ' + (t.group + 1) + ' (alta sursa de plata)' : null }, f2(t.value) + (t.tip ? ' bacsis' : ''));
    }));
  }

  VIEWS.luna = function (d) {
    var m = d.months[state.month];
    var lines = d.lines.filter(function (l) { return l.month === m.index; });
    var picker = h('div', { class: 'row' },
      h('button', { type: 'button', disabled: m.index === 0, 'aria-label': 'Luna anterioara', onclick: function () { state.month--; render(); } }, '‹'),
      h('select', { 'aria-label': 'Luna', onchange: function (ev) { state.month = parseInt(ev.target.value, 10); render(); } },
        d.months.map(function (x) { return h('option', { value: x.index, selected: x.index === m.index }, x.label); })),
      h('button', { type: 'button', disabled: m.index === d.months.length - 1, 'aria-label': 'Luna urmatoare', onclick: function () { state.month++; render(); } }, '›'));
    var out = [h('div', { class: 'card' }, picker,
      h('div', { class: 'tiles', style: 'margin-top:12px' },
        tile('Estimat', f0(m.estimat) + ' lei', m.checkOk ? 'egal cu totalul din fisier' : 'difera de fisier: ' + f2(m.fileEstimat)),
        tile('Cheltuit', f0(m.cheltuit) + ' lei', 'din care transferuri ' + f0(m.cheltuit - m.cheltuitFaraTransferuri)),
        tile('Venituri incasate', f0(m.incomeReceived) + ' lei', m.incomeExpected !== m.incomeReceived ? 'asteptate ' + f0(m.incomeExpected) : null),
        tile('Ar ramane', f0(m.recon.arRamane) + ' lei', 'sold real ' + f0(m.recon.sunt) + (m.recon.nuSunt !== null ? ', diferenta ' + f0(m.recon.nuSunt) : ''))))];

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
    return out;
  };

  VIEWS.comercianti = function (d) {
    var body = h('div');
    function draw() {
      var q = state.merchantFilter.toLowerCase();
      var list = d.merchants.filter(function (x) { return !q || x.name.indexOf(q) >= 0; });
      var max = Math.max.apply(null, list.map(function (x) { return x.total; }).concat([1]));
      body.textContent = '';
      body.appendChild(table([{ t: 'Comerciant' }, { t: 'Categorie' }, { t: 'Total', n: 1 }, { t: '' }, { t: 'Luni', n: 1 }, { t: 'Medie / luna', n: 1 }, { t: 'Bacsis', n: 1 }],
        list.slice(0, 300).map(function (x) {
          return h('tr', null, td(x.name), td(d.categories[x.category].name), td(f0(x.total), 'n'),
            h('td', { class: 'bar-cell' }, h('div', { class: 'bar', style: 'width:' + Math.max(0, x.total / max * 100).toFixed(1) + '%' })),
            td(x.months, 'n'), td(f0(x.total / x.months), 'n'), td(x.tips ? f0(x.tips) : '', 'n'));
        })));
      if (list.length > 300) body.appendChild(h('p', { class: 'muted' }, 'Afisate primele 300 din ' + list.length + '.'));
    }
    draw();
    return h('div', { class: 'card' },
      h('h2', null, 'Comercianti (' + d.merchants.length + ')'),
      h('p', { class: 'muted' }, 'Comerciantul este primul cuvant din eticheta liniei; sume in lei, fara transferuri.'),
      h('div', { class: 'row' },
        h('input', { type: 'search', placeholder: 'Cauta comerciant', 'aria-label': 'Cauta comerciant', value: state.merchantFilter,
          oninput: function (ev) { state.merchantFilter = ev.target.value; draw(); } }),
        h('label', { for: 'tip' }, 'Prag bacsis (lei)'),
        h('input', { type: 'number', id: 'tip', min: 0, max: 100, step: 1, value: state.tipThreshold, style: 'width:80px',
          onchange: function (ev) {
            var v = parseFloat(ev.target.value);
            if (isNaN(v) || v < 0) return;
            state.tipThreshold = v; state.data = B.chelt.analyze(state.wb, { tipThreshold: v }); render();
          } })),
      body);
  };

  VIEWS.venituri = function (d) {
    var rows = d.months.map(function (m) {
      var diff = m.incomeReceived - m.cheltuitFaraTransferuri;
      return h('tr', { class: 'click', onclick: function () { openMonth(m.index); } },
        td(m.label), td(f0(m.incomeReceived), 'n'), td(m.incomeExpected !== m.incomeReceived ? f0(m.incomeExpected - m.incomeReceived) : '', 'n'),
        td(f0(m.cheltuitFaraTransferuri), 'n'), td(f0(diff), 'n'), td(f0(m.recon.arTrebui), 'n'), td(f0(m.recon.sunt), 'n'),
        td(f0(m.recon.nuSunt), 'n'), td(m.recon.curs === null ? '-' : m.recon.curs.toFixed(4), 'n'));
    });
    return h('div', { class: 'card' },
      h('h2', null, 'Venituri si solduri pe luna'),
      h('p', { class: 'muted' }, 'Veniturile sunt deduse din formulele soldurilor (termenii adunati la soldul lunii trecute) si din randul de chirie. ' +
        '„Diferenta” = ce ar trebui sa fie dupa cheltuieli minus soldul real.'),
      table([{ t: 'Luna' }, { t: 'Incasat', n: 1 }, { t: 'Neincasat', n: 1 }, { t: 'Cheltuit', n: 1 }, { t: 'Incasat - cheltuit', n: 1 },
        { t: 'Ar trebui sa fie', n: 1 }, { t: 'Sold real', n: 1 }, { t: 'Diferenta', n: 1 }, { t: 'Curs EUR', n: 1 }], rows));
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
    $('btn-replace').addEventListener('click', function () { reset(false); });
    $('btn-reset').addEventListener('click', function () {
      if (window.confirm('Stergi datele incarcate din acest browser? Fisierul tau original nu este atins.')) reset(true);
    });
    var drop = $('drop');
    ['dragenter', 'dragover'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.add('over'); }); });
    ['dragleave', 'drop'].forEach(function (n) { drop.addEventListener(n, function (ev) { ev.preventDefault(); drop.classList.remove('over'); }); });
    drop.addEventListener('drop', function (ev) { readFile(ev.dataTransfer.files[0]); });

    // index.html?demo deschide direct datele demonstrative; &tab=luni alege tabul.
    var params = new URLSearchParams(location.search);
    if (params.has('demo')) {
      loadDemo(false);
      if (VIEWS[params.get('tab')]) { state.tab = params.get('tab'); render(); }
      return;
    }
    B.store.load().then(function (rec) {
      if (!rec || state.data) return;
      if (rec.kind === 'demo') loadDemo(false);
      else if (rec.buffer) loadBuffer(rec.buffer, rec.name, false);
    });
  }

  B.app = { state: state, loadBuffer: loadBuffer, loadDemo: loadDemo, reset: reset };
  if (document.getElementById('start')) init();
})(window.Buget = window.Buget || {});
