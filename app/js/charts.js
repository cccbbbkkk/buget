// Grafice desenate direct in SVG / HTML, fara biblioteci: inel, coloane (stivuite sau alaturate), linii, bare
// orizontale, harta termica. Fiecare functie primeste date deja calculate si intoarce un nod gata de pus in pagina.
// Culorile vin din variabilele CSS --s1..--s8 (app.css), in ordinea fixa a paletei: o culoare tine de un lucru
// (categorie, cont, platforma), nu de locul lui in clasament, ca sa nu se schimbe cand se schimba filtrul.
(function (B) {
  'use strict';

  var SVG = 'http://www.w3.org/2000/svg', HTML = 'http://www.w3.org/1999/xhtml';
  var COLORS = ['var(--s1)', 'var(--s2)', 'var(--s3)', 'var(--s4)', 'var(--s5)', 'var(--s6)', 'var(--s7)', 'var(--s8)'];
  var OTHER = 'var(--s-other)';

  function make(ns, tag, attrs, kids) {
    var el = document.createElementNS(ns, tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k.slice(0, 2) === 'on') el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? '' : v);
    });
    for (var i = 0; i < kids.length; i++) append(el, kids[i]);
    return el;
  }
  function append(el, child) {
    if (child === null || child === undefined || child === false) return;
    if (Array.isArray(child)) child.forEach(function (c) { append(el, c); });
    else el.appendChild(child.nodeType ? child : document.createTextNode(String(child)));
  }
  function h(tag, attrs) { return make(HTML, tag, attrs, Array.prototype.slice.call(arguments, 2)); }
  function s(tag, attrs) { return make(SVG, tag, attrs, Array.prototype.slice.call(arguments, 2)); }

  var nf0 = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 0 });
  var nf1 = new Intl.NumberFormat('ro-RO', { maximumFractionDigits: 1 });
  function f0(n) { return n === null || n === undefined ? '-' : nf0.format(n); }
  function pct(part, total) { return total ? nf1.format(part / total * 100) + '%' : '-'; }
  function r1(n) { return Math.round(n * 10) / 10; }

  // Latimea desenului urmeaza ecranul (cardul are margini de 33 px pe fiecare parte), ca textul sa ramana lizibil.
  function width() { return Math.max(300, Math.min(1034, window.innerWidth - 66)); }

  // Scara cu trepte rotunde intre lo si hi.
  function nice(lo, hi) {
    if (hi <= lo) hi = lo + 1;
    var raw = (hi - lo) / 4, p = Math.pow(10, Math.floor(Math.log10(raw))), m = raw / p;
    var step = (m <= 1 ? 1 : m <= 2 ? 2 : m <= 2.5 ? 2.5 : m <= 5 ? 5 : 10) * p;
    return { step: step, bottom: Math.floor(lo / step + 1e-9) * step, top: Math.ceil(hi / step - 1e-9) * step };
  }
  function tickText(v, sc) {
    if (v === 0) return '0';
    var big = Math.max(Math.abs(sc.top), Math.abs(sc.bottom)) >= 10000;
    return big ? nf1.format(v / 1000) + 'k' : nf1.format(v);
  }

  // ---------------------------------------------------------------- eticheta plutitoare
  function tipEl() {
    var t = document.getElementById('tooltip');
    if (!t) { t = h('div', { id: 'tooltip', class: 'tooltip', hidden: true }); document.body.appendChild(t); }
    return t;
  }
  function showTip(content, ev, anchor) {
    var t = tipEl();
    t.textContent = ''; append(t, content); t.hidden = false;
    var r = anchor.getBoundingClientRect();
    var px = ev && ev.clientX !== undefined && ev.clientX !== 0 ? ev.clientX : r.left + r.width / 2;
    var py = ev && ev.clientY !== undefined && ev.clientY !== 0 ? ev.clientY : r.top;
    t.style.left = Math.max(4, Math.min(px + 12, window.innerWidth - t.offsetWidth - 8)) + 'px';
    t.style.top = Math.max(4, py - t.offsetHeight - 10) + 'px';
  }
  function hideTip() { tipEl().hidden = true; }
  function swatch(color) { return h('span', { class: 'swatch', style: 'background:' + color }); }
  function tipBox(title, rows, total) {
    return [
      h('div', { class: 'tip-title' }, title),
      rows.map(function (r) {
        return h('div', { class: 'tip-row' }, r.color ? swatch(r.color) : null, h('span', { class: 'tip-name' }, r.name), h('span', { class: 'tip-val' }, r.value));
      }),
      total ? h('div', { class: 'tip-row tip-total' }, h('span', { class: 'tip-name' }, 'Total'), h('span', { class: 'tip-val' }, total)) : null
    ];
  }
  // Aceeasi informatie la mouse, la atingere si la tastatura.
  function bind(hit, content, mark, onClick) {
    function show(ev) { showTip(content(), ev, hit); if (mark) mark.classList.add('hover'); }
    function hide() { hideTip(); if (mark) mark.classList.remove('hover'); }
    hit.addEventListener('pointermove', show); hit.addEventListener('pointerdown', show);
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('focus', show); hit.addEventListener('blur', hide);
    if (onClick) {
      hit.addEventListener('click', function () { hide(); onClick(); });
      hit.addEventListener('keydown', function (ev) { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); hide(); onClick(); } });
    }
  }

  // ---------------------------------------------------------------- piese comune
  function legend(series) {
    return h('div', { class: 'legend' }, series.map(function (x) {
      return h('span', { class: 'key' }, swatch(x.color), x.name, x.value !== undefined ? h('strong', null, x.value) : null);
    }));
  }
  // Tabelul cu aceleasi valori ca graficul: nimic nu se poate citi doar din culoare sau doar la trecerea cu mouse-ul.
  function tableView(headers, rows) {
    return h('details', { class: 'table-view' },
      h('summary', null, 'Tabel cu valorile'),
      h('div', { class: 'scroll' }, h('table', null,
        h('thead', null, h('tr', null, headers.map(function (t, i) { return h('th', { scope: 'col', class: i ? 'n' : null }, t); }))),
        h('tbody', null, rows.map(function (r) {
          return h('tr', null, r.map(function (v, i) { return h('td', { class: i ? 'n' : null }, typeof v === 'number' ? f0(v) : v); }));
        })))));
  }
  function frame(W, H, title, sc, left, right, top, ph) {
    var root = s('svg', { class: 'chart', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': title });
    for (var v = sc.bottom; v <= sc.top + sc.step / 1000; v += sc.step) {
      var y = r1(top + (sc.top - v) / (sc.top - sc.bottom) * ph);
      root.appendChild(s('line', { class: Math.abs(v) < sc.step / 1000 ? 'base' : 'grid', x1: left, x2: W - right, y1: y, y2: y }));
      root.appendChild(s('text', { class: 'axis', x: left - 6, y: y + 4, 'text-anchor': 'end' }, tickText(Math.abs(v) < sc.step / 1000 ? 0 : v, sc)));
    }
    return root;
  }
  function labelEvery(labels, pw) {
    var longest = labels.reduce(function (m, l) { return Math.max(m, String(l).length); }, 1);
    return Math.max(1, Math.ceil(labels.length * (longest * 6.5 + 12) / pw));
  }
  // Bara cu capatul dinspre valoare rotunjit si capatul de la linia de baza drept.
  function barPath(x, y0, y1, w, round) {
    var up = y1 <= y0, r = Math.min(round, w / 2, Math.abs(y1 - y0)), d = up ? r : -r;
    x = r1(x); y0 = r1(y0); y1 = r1(y1); w = r1(w);
    return 'M' + x + ',' + y0 + 'L' + x + ',' + (y1 + d) + 'Q' + x + ',' + y1 + ' ' + (x + r) + ',' + y1 +
      'L' + (x + w - r) + ',' + y1 + 'Q' + (x + w) + ',' + y1 + ' ' + (x + w) + ',' + (y1 + d) + 'L' + (x + w) + ',' + y0 + 'Z';
  }

  // ---------------------------------------------------------------- coloane
  // o = { title, labels[], series[{ name, color, values[], colorOf(v) }], mode: 'stacked' | 'grouped', unit, tipTitle(i), onClick(i) }
  function columns(o) {
    var n = o.labels.length, W = o.width || width(), H = o.height || 240, left = 46, right = 8, top = 10, bottom = 24;
    var stacked = o.mode === 'stacked', unit = o.unit ? ' ' + o.unit : ''; var fv = o.format || function (v) { return f0(v) + unit; }; // o.format: cum se scrie o valoare (de ex. ore ca 3:20)
    var hi = 0, lo = 0, i;
    for (i = 0; i < n; i++) {
      if (stacked) hi = Math.max(hi, o.series.reduce(function (t, x) { return t + Math.max(0, x.values[i] || 0); }, 0));
      else o.series.forEach(function (x) { hi = Math.max(hi, x.values[i] || 0); lo = Math.min(lo, x.values[i] || 0); });
    }
    var sc = nice(lo, hi || 1), pw = W - left - right, ph = H - top - bottom, slot = pw / n;
    function y(v) { return top + (sc.top - v) / (sc.top - sc.bottom) * ph; }
    var root = frame(W, H, o.title, sc, left, right, top, ph);
    var every = labelEvery(o.labels, pw), k = o.series.length;
    var gap = slot > 14 ? 2 : slot > 5 ? 1 : 0;
    var bw = stacked ? Math.min(24, Math.max(1, slot - gap * 2))
      : Math.min(24, Math.max(1, (slot - (slot > 14 ? 6 : gap) - gap * (k - 1)) / k));

    o.labels.forEach(function (label, idx) {
      var x0 = left + idx * slot, g = s('g', { class: 'col' });
      if (idx % every === 0) root.appendChild(s('text', { class: 'axis', x: r1(x0 + slot / 2), y: H - 6, 'text-anchor': 'middle' }, label));
      if (stacked) {
        var acc = 0, bx = x0 + (slot - bw) / 2, segGap = bw >= 8 ? 2 : 1;
        var shown = o.series.filter(function (x) { return (x.values[idx] || 0) > 0; });
        shown.forEach(function (x, j) {
          var v = x.values[idx], yb = y(acc), yt = y(acc + v), last = j === shown.length - 1;
          acc += v;
          if (!last && yb - yt > segGap + 1) yt += segGap; // spatiul dintre segmente, in culoarea fundalului
          if (yb - yt < 0.5) return;
          g.appendChild(s('path', { d: barPath(bx, yb, yt, bw, last ? 4 : 0), style: 'fill:' + x.color }));
        });
      } else {
        var groupW = bw * k + gap * (k - 1), gx = x0 + (slot - groupW) / 2;
        o.series.forEach(function (x, j) {
          var v = x.values[idx];
          if (v === null || v === undefined) return;
          var y1 = y(v), y0 = y(0);
          if (Math.abs(y1 - y0) < 1) y1 = y0 - 1;
          g.appendChild(s('path', { d: barPath(gx + j * (bw + gap), y0, y1, bw, 4), style: 'fill:' + (x.colorOf ? x.colorOf(v) : x.color) }));
        });
      }
      var total = stacked ? o.series.reduce(function (t, x) { return t + Math.max(0, x.values[idx] || 0); }, 0) : null;
      var name = o.tipTitle ? o.tipTitle(idx) : label;
      var hit = s('rect', { class: 'hit' + (o.onClick ? ' click' : ''), x: r1(x0), y: top, width: r1(slot), height: ph, tabindex: 0,
        'aria-label': name + ': ' + o.series.map(function (x) { return x.name + ' ' + fv(x.values[idx] || 0); }).join(', ') });
      bind(hit, function () {
        var rows = o.series.filter(function (x) { return !stacked || (x.values[idx] || 0) > 0; }).map(function (x) {
          return { color: x.colorOf ? x.colorOf(x.values[idx] || 0) : x.color, name: x.name, value: fv(x.values[idx] || 0) };
        });
        return tipBox(name, stacked ? rows.reverse() : rows, stacked && rows.length > 1 ? fv(total) : null);
      }, g, o.onClick ? function () { o.onClick(idx); } : null);
      root.appendChild(g); root.appendChild(hit);
    });
    return root;
  }

  // ---------------------------------------------------------------- linii
  // o = { title, labels[], series[{ name, color, values[] (null = lipsa), muted }], unit, ticks[] (indici etichetati), tipTitle(i), onClick(i) }
  function lines(o) {
    var n = o.labels.length, W = o.width || width(), H = o.height || 240, left = 46, right = 12, top = 10, bottom = 24;
    var unit = o.unit ? ' ' + o.unit : '', hi = -Infinity, lo = Infinity;
    o.series.forEach(function (x) { x.values.forEach(function (v) { if (v !== null && v !== undefined) { hi = Math.max(hi, v); lo = Math.min(lo, v); } }); });
    if (hi === -Infinity) { hi = 1; lo = 0; }
    if (lo > 0 && lo < hi * 0.5) lo = 0; // aproape de zero: axa porneste de la zero
    var sc = nice(lo, hi), pw = W - left - right, ph = H - top - bottom;
    function x(i) { return r1(left + (n === 1 ? pw / 2 : i / (n - 1) * pw)); }
    function y(v) { return r1(top + (sc.top - v) / (sc.top - sc.bottom) * ph); }
    var root = frame(W, H, o.title, sc, left, right, top, ph);
    var every = labelEvery(o.labels, pw);
    o.labels.forEach(function (label, i) {
      if (o.ticks ? o.ticks.indexOf(i) < 0 : i % every !== 0) return;
      root.appendChild(s('text', { class: 'axis', x: x(i), y: H - 6, 'text-anchor': i === 0 ? 'start' : i === n - 1 ? 'end' : 'middle' }, label));
    });
    var ordered = o.series.filter(function (q) { return q.muted; }).concat(o.series.filter(function (q) { return !q.muted; }));
    ordered.forEach(function (q) {
      var d = '', pen = false, lastI = -1, alone = [];
      q.values.forEach(function (v, i) {
        if (v === null || v === undefined) { pen = false; return; }
        var next = q.values[i + 1];
        if (!pen && (next === null || next === undefined)) alone.push(i); // punct izolat: fara vecini de unit
        d += (pen ? 'L' : 'M') + x(i) + ',' + y(v); pen = true; lastI = i;
      });
      if (d) root.appendChild(s('path', { class: 'line' + (q.muted ? ' muted' : ''), d: d, style: q.muted ? null : 'stroke:' + q.color }));
      if (q.muted) return;
      alone.forEach(function (i) { root.appendChild(s('circle', { class: 'dot', cx: x(i), cy: y(q.values[i]), r: 3, style: 'fill:' + q.color })); });
      if (lastI >= 0) root.appendChild(s('circle', { class: 'dot ring', cx: x(lastI), cy: y(q.values[lastI]), r: 4, style: 'fill:' + q.color }));
    });

    // Linia verticala care urmareste cursorul si arata toate seriile din acel punct.
    var cross = s('line', { class: 'cross', y1: top, y2: top + ph, visibility: 'hidden' });
    var dots = s('g', null);
    var hit = s('rect', { class: 'hit' + (o.onClick ? ' click' : ''), x: left, y: top, width: pw, height: ph, tabindex: 0, 'aria-label': o.title + '. Sageti stanga / dreapta pentru valori.' });
    var current = -1;
    function at(i, ev) {
      current = Math.max(0, Math.min(n - 1, i));
      cross.setAttribute('x1', x(current)); cross.setAttribute('x2', x(current)); cross.setAttribute('visibility', 'visible');
      dots.textContent = '';
      var rows = [];
      o.series.forEach(function (q) {
        var v = q.values[current];
        if (v === null || v === undefined) return;
        if (!q.muted) dots.appendChild(s('circle', { class: 'dot ring', cx: x(current), cy: y(v), r: 4, style: 'fill:' + q.color }));
        rows.push({ color: q.muted ? OTHER : q.color, name: q.name, value: (o.format ? o.format(v) : f0(v) + unit) });
      });
      showTip(tipBox(o.tipTitle ? o.tipTitle(current) : o.labels[current], rows.length ? rows : [{ name: 'fara date', value: '' }]), ev, hit);
    }
    function fromPointer(ev) {
      var r = root.getBoundingClientRect(), vx = (ev.clientX - r.left) / r.width * W;
      at(n === 1 ? 0 : Math.round((vx - left) / pw * (n - 1)), ev);
    }
    function leave() { hideTip(); cross.setAttribute('visibility', 'hidden'); dots.textContent = ''; }
    hit.addEventListener('pointermove', fromPointer); hit.addEventListener('pointerdown', fromPointer);
    hit.addEventListener('pointerleave', leave); hit.addEventListener('blur', leave);
    hit.addEventListener('focus', function () { at(current < 0 ? n - 1 : current); });
    hit.addEventListener('keydown', function (ev) {
      if (ev.key === 'ArrowLeft') { ev.preventDefault(); at(current - 1); }
      else if (ev.key === 'ArrowRight') { ev.preventDefault(); at(current + 1); }
      else if (ev.key === 'Enter' && o.onClick && current >= 0) { leave(); o.onClick(current); }
    });
    if (o.onClick) hit.addEventListener('click', function () { if (current >= 0) { var i = current; leave(); o.onClick(i); } });
    root.appendChild(cross); root.appendChild(dots); root.appendChild(hit);
    return root;
  }

  // ---------------------------------------------------------------- inel
  // o = { title, items[{ name, value, color }], unit, centerLabel } -> inel cu totalul in mijloc si legenda cu sume si procente
  function donut(o) {
    var items = o.items.filter(function (x) { return x.value > 0; });
    var total = items.reduce(function (t, x) { return t + x.value; }, 0), unit = o.unit ? ' ' + o.unit : '';
    if (!items.length) return h('p', { class: 'muted' }, 'Nimic de aratat in perioada aleasa.');
    var S = 200, c = S / 2, R = 92, r = 60, pad = items.length > 1 ? 2 / ((R + r) / 2) : 0;
    var root = s('svg', { class: 'chart donut-svg', viewBox: '0 0 ' + S + ' ' + S, role: 'img',
      'aria-label': o.title + ': ' + items.map(function (x) { return x.name + ' ' + pct(x.value, total); }).join(', ') });
    function pt(radius, a) { return r1(c + radius * Math.sin(a)) + ',' + r1(c - radius * Math.cos(a)); }
    var a = 0, rowsOut = [];
    items.forEach(function (x) {
      var span = x.value / total * Math.PI * 2, a0 = a + (span > pad * 2 ? pad / 2 : 0), a1 = a + span - (span > pad * 2 ? pad / 2 : 0);
      a += span;
      if (a1 - a0 > Math.PI * 2 - 0.001) a1 = a0 + Math.PI * 2 - 0.001;
      var large = a1 - a0 > Math.PI ? 1 : 0;
      var slice = s('path', { class: 'slice', tabindex: 0, style: 'fill:' + x.color, 'aria-label': x.name + ': ' + f0(x.value) + unit + ', ' + pct(x.value, total),
        d: 'M' + pt(R, a0) + 'A' + R + ',' + R + ' 0 ' + large + ' 1 ' + pt(R, a1) + 'L' + pt(r, a1) + 'A' + r + ',' + r + ' 0 ' + large + ' 0 ' + pt(r, a0) + 'Z' });
      var row = h('li', null, swatch(x.color), h('span', { class: 'name' }, x.name), h('span', { class: 'val' }, f0(x.value) + unit), h('span', { class: 'pct' }, pct(x.value, total)));
      function content() { return tipBox(x.name, [{ color: x.color, name: f0(x.value) + unit, value: pct(x.value, total) }]); }
      bind(slice, content, row);
      row.addEventListener('pointerenter', function () { slice.classList.add('hover'); });
      row.addEventListener('pointerleave', function () { slice.classList.remove('hover'); });
      root.appendChild(slice); rowsOut.push(row);
    });
    root.appendChild(s('text', { class: 'donut-v', x: c, y: c + 2, 'text-anchor': 'middle' }, f0(total)));
    root.appendChild(s('text', { class: 'donut-k', x: c, y: c + 20, 'text-anchor': 'middle' }, (o.centerLabel || 'total') + (o.unit ? ', ' + o.unit : '')));
    return h('div', { class: 'donut' }, root, h('ul', { class: 'donut-legend' }, rowsOut));
  }

  // ---------------------------------------------------------------- bare orizontale
  // o = { items[{ name, value, sub }], unit, color, onClick(item) } -> o singura serie, valoarea la capatul barei
  function hbars(o) {
    var items = o.items.filter(function (x) { return x.value > 0; });
    if (!items.length) return h('p', { class: 'muted' }, 'Nimic de aratat in perioada aleasa.');
    var max = items.reduce(function (m, x) { return Math.max(m, x.value); }, 0), unit = o.unit ? ' ' + o.unit : '';
    return h('div', { class: 'hbars' }, items.map(function (x) {
      var row = h(o.onClick ? 'button' : 'div', { class: 'hbar', type: o.onClick ? 'button' : null, tabindex: o.onClick ? null : 0 },
        h('span', { class: 'name' }, x.name),
        h('span', { class: 'track' }, h('span', { class: 'fill', style: 'width:' + Math.max(0.5, x.value / max * 100).toFixed(1) + '%;background:' + (x.color || o.color || COLORS[0]) })),
        h('span', { class: 'val' }, f0(x.value) + unit));
      bind(row, function () { return tipBox(x.name, [{ name: f0(x.value) + unit, value: '' }].concat(x.sub ? [{ name: x.sub, value: '' }] : [])); },
        row, o.onClick ? function () { o.onClick(x); } : null);
      return row;
    }));
  }

  // ---------------------------------------------------------------- harta termica
  // o = { title, rows[], cols[], values[r][c] (null = fara date), unit, tipTitle(r, c), onClick(r, c) }
  // O singura culoare, de la deschis (putin) la plin (mult), in cinci trepte cu acelasi numar de luni in fiecare.
  function heatmap(o) {
    var all = [], unit = o.unit ? ' ' + o.unit : '';
    o.values.forEach(function (row) { row.forEach(function (v) { if (v !== null && v !== undefined) all.push(v); }); });
    all.sort(function (a, b) { return a - b; });
    var STEPS = [0.14, 0.32, 0.52, 0.76, 1];
    var cuts = [0.2, 0.4, 0.6, 0.8].map(function (q) { return all.length ? all[Math.min(all.length - 1, Math.floor(q * all.length))] : 0; });
    function level(v) { var l = 0; while (l < 4 && v >= cuts[l]) l++; return l; }
    var W = o.width || width(), left = 40, top = 20, cw = Math.min(64, (W - left) / o.cols.length), chh = 24, gap = 2;
    var H = top + o.rows.length * chh + 4;
    var root = s('svg', { class: 'chart heat', viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': o.title });
    o.cols.forEach(function (c, j) { root.appendChild(s('text', { class: 'axis', x: r1(left + j * cw + cw / 2), y: 12, 'text-anchor': 'middle' }, c)); });
    o.rows.forEach(function (rowName, i) {
      root.appendChild(s('text', { class: 'axis', x: left - 6, y: top + i * chh + chh / 2 + 4, 'text-anchor': 'end' }, rowName));
      o.cols.forEach(function (c, j) {
        var v = o.values[i][j], has = v !== null && v !== undefined;
        var cell = s('rect', { class: 'cell' + (has ? '' : ' none') + (has && o.onClick ? ' click' : ''), x: r1(left + j * cw + gap / 2), y: top + i * chh + gap / 2,
          width: r1(cw - gap), height: chh - gap, rx: 3, style: has ? 'fill-opacity:' + STEPS[level(v)] : null,
          tabindex: has ? 0 : null, 'aria-label': has ? o.tipTitle(i, j) + ': ' + f0(v) + unit : null });
        if (has) bind(cell, function () { return tipBox(o.tipTitle(i, j), [{ name: f0(v) + unit, value: '' }]); }, cell, o.onClick ? function () { o.onClick(i, j); } : null);
        root.appendChild(cell);
      });
    });
    var scale = h('div', { class: 'legend heat-scale' }, h('span', null, 'mai putin'),
      STEPS.map(function (op) { return h('span', { class: 'swatch', style: 'background:var(--s1);opacity:' + op }); }), h('span', null, 'mai mult'),
      all.length ? h('span', { class: 'muted' }, '(trepte la ' + cuts.map(f0).join(' / ') + unit + ')') : null);
    return h('div', null, root, scale);
  }

  B.charts = { COLORS: COLORS, OTHER: OTHER, columns: columns, lines: lines, donut: donut, hbars: hbars, heatmap: heatmap,
    legend: legend, tableView: tableView, f0: f0, pct: pct, nice: nice };
})(window.Buget = window.Buget || {});
