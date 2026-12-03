// Citeste un .xlsx intr-o structura simpla: foaia aleasa ca harta de celule + comentarii.
// O celula = { v: valoare (numar / text / null), f: formula fara "=" sau '' }.
(function (B) {
  'use strict';

  function colToIndex(letters) {
    var n = 0;
    for (var i = 0; i < letters.length; i++) n = n * 26 + (letters.charCodeAt(i) - 64);
    return n;
  }
  function indexToCol(n) {
    var s = '';
    while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - 1 - m) / 26; }
    return s;
  }
  function splitRef(ref) {
    var m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref);
    return m ? { col: colToIndex(m[1]), row: parseInt(m[2], 10) } : null;
  }
  function key(row, col) { return row * 20000 + col; }

  function parseXml(text, what) {
    var doc = new DOMParser().parseFromString(text, 'application/xml');
    if (doc.getElementsByTagName('parsererror').length) throw new Error('XML invalid in ' + what);
    return doc;
  }
  function childrenNamed(node, name) {
    var out = [];
    for (var c = node.firstElementChild; c; c = c.nextElementSibling) if (c.localName === name) out.push(c);
    return out;
  }
  function textOf(node) {
    // Concateneaza <t>, sarind peste ghidajele fonetice <rPh>.
    var s = '';
    (function walk(n) {
      for (var c = n.firstElementChild; c; c = c.nextElementSibling) {
        if (c.localName === 't') s += c.textContent;
        else if (c.localName !== 'rPh') walk(c);
      }
    })(node);
    return s;
  }
  function resolvePath(baseDir, target) {
    if (target.charAt(0) === '/') return target.slice(1);
    var parts = (baseDir + '/' + target).split('/');
    var out = [];
    parts.forEach(function (p) { if (p === '..') out.pop(); else if (p && p !== '.') out.push(p); });
    return out.join('/');
  }
  async function readRels(zip, relsPath, baseDir) {
    var map = {};
    if (!zip.has(relsPath)) return map;
    var doc = parseXml(await zip.text(relsPath), relsPath);
    var rels = doc.getElementsByTagName('Relationship');
    for (var i = 0; i < rels.length; i++) {
      map[rels[i].getAttribute('Id')] = {
        path: resolvePath(baseDir, rels[i].getAttribute('Target')),
        type: rels[i].getAttribute('Type') || ''
      };
    }
    return map;
  }

  // preferredSheet: numele foii cautate (fara diferenta de litere mari / mici); altfel prima foaie.
  async function readWorkbook(buffer, preferredSheet) {
    var zip = B.openZip(buffer);
    if (!zip.has('xl/workbook.xml')) throw new Error('Fisierul nu este un registru Excel (.xlsx).');

    var wbDoc = parseXml(await zip.text('xl/workbook.xml'), 'workbook.xml');
    var wbRels = await readRels(zip, 'xl/_rels/workbook.xml.rels', 'xl');
    var sheets = [];
    var sheetNodes = wbDoc.getElementsByTagName('sheet');
    for (var i = 0; i < sheetNodes.length; i++) {
      var rid = sheetNodes[i].getAttribute('r:id') ||
        sheetNodes[i].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
      if (wbRels[rid]) sheets.push({ name: sheetNodes[i].getAttribute('name'), path: wbRels[rid].path });
    }
    if (!sheets.length) throw new Error('Registrul nu are nicio foaie.');
    var wanted = (preferredSheet || '').toLowerCase();
    var chosen = sheets.filter(function (s) { return s.name.toLowerCase() === wanted; })[0] || sheets[0];

    var shared = [];
    if (zip.has('xl/sharedStrings.xml')) {
      var ssDoc = parseXml(await zip.text('xl/sharedStrings.xml'), 'sharedStrings.xml');
      childrenNamed(ssDoc.documentElement, 'si').forEach(function (si) { shared.push(textOf(si)); });
    }

    var cells = new Map();
    var maxRow = 0, maxCol = 0, formulaCount = 0;
    var shDoc = parseXml(await zip.text(chosen.path), chosen.path);
    var sheetData = childrenNamed(shDoc.documentElement, 'sheetData')[0];
    if (sheetData) {
      for (var row = sheetData.firstElementChild; row; row = row.nextElementSibling) {
        for (var c = row.firstElementChild; c; c = c.nextElementSibling) {
          if (c.localName !== 'c') continue;
          var pos = splitRef(c.getAttribute('r') || '');
          if (!pos) continue;
          var t = c.getAttribute('t') || '';
          var vText = null, f = '', inline = null;
          for (var k = c.firstElementChild; k; k = k.nextElementSibling) {
            if (k.localName === 'v') vText = k.textContent;
            else if (k.localName === 'f') f = k.textContent;
            else if (k.localName === 'is') inline = textOf(k);
          }
          var v = null;
          if (t === 's') v = vText === null ? null : (shared[parseInt(vText, 10)] || '');
          else if (t === 'inlineStr') v = inline;
          else if (t === 'str' || t === 'e') v = vText;
          else if (t === 'b') v = vText === '1' ? 1 : 0;
          else if (vText !== null && vText !== '') { var num = parseFloat(vText); v = isNaN(num) ? vText : num; }
          if ((v === null || v === '') && !f) continue;
          if (f) formulaCount++;
          cells.set(key(pos.row, pos.col), { v: v, f: f });
          if (pos.row > maxRow) maxRow = pos.row;
          if (pos.col > maxCol) maxCol = pos.col;
        }
      }
    }

    var comments = new Map();
    var dir = chosen.path.slice(0, chosen.path.lastIndexOf('/'));
    var file = chosen.path.slice(chosen.path.lastIndexOf('/') + 1);
    var shRels = await readRels(zip, dir + '/_rels/' + file + '.rels', dir);
    for (var id in shRels) {
      if (!/\/comments$/.test(shRels[id].type) || !zip.has(shRels[id].path)) continue;
      var cmDoc = parseXml(await zip.text(shRels[id].path), shRels[id].path);
      var nodes = cmDoc.getElementsByTagName('comment');
      for (var j = 0; j < nodes.length; j++) {
        var p = splitRef(nodes[j].getAttribute('ref') || '');
        if (p) comments.set(key(p.row, p.col), textOf(nodes[j]).replace(/\s+/g, ' ').trim());
      }
    }

    return {
      sheetName: chosen.name,
      sheetNames: sheets.map(function (s) { return s.name; }),
      cells: cells, comments: comments,
      maxRow: maxRow, maxCol: maxCol, formulaCount: formulaCount
    };
  }

  B.xlsx = { readWorkbook: readWorkbook, key: key, colToIndex: colToIndex, indexToCol: indexToCol, splitRef: splitRef };
})(window.Buget = window.Buget || {});
