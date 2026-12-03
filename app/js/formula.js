// Descompune formulele simple din xlsx (sume de termeni) in termeni si grupuri.
// Ex.: 11.5+22.25+(0)+33.4+(44.1+55.2) -> termeni cu indice de grup (paranteza = aceeasi sursa de plata).
(function (B) {
  'use strict';

  function tokenize(src) {
    var tokens = [];
    var re = /\s*(?:(\d+\.?\d*(?:[eE][+-]?\d+)?|\.\d+)|((?:'[^']*'|[A-Za-z_][A-Za-z0-9_.]*)!)?(\$?[A-Z]{1,3}\$?\d+)(?![A-Za-z0-9_(])|([A-Za-z_][A-Za-z0-9_.]*)|([-+*\/(),:]))/y;
    var pos = 0;
    while (pos < src.length) {
      re.lastIndex = pos;
      var m = re.exec(src);
      if (!m) { if (/^\s*$/.test(src.slice(pos))) break; return null; }
      if (m[1] !== undefined) tokens.push({ t: 'num', v: parseFloat(m[1]) });
      else if (m[3] !== undefined) tokens.push({ t: 'ref', ref: m[3].replace(/\$/g, ''), sheet: m[2] || '' });
      else if (m[4] !== undefined) tokens.push({ t: 'id', v: m[4] });
      else tokens.push({ t: m[5] });
      pos = re.lastIndex;
    }
    return tokens;
  }

  // AST: {k:'num',v} {k:'ref',ref,sheet} {k:'neg',a} {k:'bin',op,a,b} {k:'par',a} {k:'opaque'}
  function parse(src) {
    var tk = tokenize(src);
    if (!tk) return null;
    var i = 0;
    function peek() { return tk[i] ? tk[i].t : null; }
    function expr() {
      var a = term();
      while (a && (peek() === '+' || peek() === '-')) {
        var op = tk[i++].t, b = term();
        if (!b) return null;
        a = { k: 'bin', op: op, a: a, b: b };
      }
      return a;
    }
    function term() {
      var a = unary();
      while (a && (peek() === '*' || peek() === '/')) {
        var op = tk[i++].t, b = unary();
        if (!b) return null;
        a = { k: 'bin', op: op, a: a, b: b };
      }
      return a;
    }
    function unary() {
      if (peek() === '-') { i++; var a = unary(); return a ? { k: 'neg', a: a } : null; }
      if (peek() === '+') { i++; return unary(); }
      return primary();
    }
    function primary() {
      var t = tk[i];
      if (!t) return null;
      if (t.t === 'num') { i++; return { k: 'num', v: t.v }; }
      if (t.t === 'ref') {
        i++;
        if (peek() === ':') { i++; if (peek() !== 'ref') return null; i++; return { k: 'opaque' }; }
        return { k: 'ref', ref: t.ref, sheet: t.sheet };
      }
      if (t.t === '(') { i++; var e = expr(); if (!e || peek() !== ')') return null; i++; return { k: 'par', a: e }; }
      if (t.t === 'id') {
        // Functie (SUM, ROUND ...): se sare peste argumente, valoarea ramane necunoscuta.
        i++;
        if (peek() !== '(') return { k: 'opaque' };
        var depth = 0;
        do { if (peek() === '(') depth++; else if (peek() === ')') depth--; else if (peek() === null) return null; i++; } while (depth > 0);
        return { k: 'opaque' };
      }
      return null;
    }
    var ast = expr();
    return ast && i === tk.length ? ast : null;
  }

  // getRef(ref, sheet) -> numar sau null. Intoarce null daca valoarea nu poate fi calculata.
  function evaluate(node, getRef) {
    switch (node.k) {
      case 'num': return node.v;
      case 'ref': { var v = getRef ? getRef(node.ref, node.sheet) : null; return typeof v === 'number' ? v : null; }
      case 'neg': { var n = evaluate(node.a, getRef); return n === null ? null : -n; }
      case 'par': return evaluate(node.a, getRef);
      case 'bin': {
        var a = evaluate(node.a, getRef), b = evaluate(node.b, getRef);
        if (a === null || b === null) return null;
        if (node.op === '+') return a + b;
        if (node.op === '-') return a - b;
        if (node.op === '*') return a * b;
        return b === 0 ? null : a / b;
      }
      default: return null;
    }
  }

  function strip(node) { while (node.k === 'par') node = node.a; return node; }
  function hasRef(node) {
    if (node.k === 'ref' || node.k === 'opaque') return true;
    if (node.k === 'num') return false;
    if (node.k === 'bin') return hasRef(node.a) || hasRef(node.b);
    return hasRef(node.a);
  }

  // Termenii aditivi de la primul nivel. O paranteza care contine o suma deschide un grup nou.
  // Fiecare termen: { value, group, node, isRef (referinta simpla la o celula), hasRef }.
  function terms(ast, getRef) {
    var out = [];
    var groupCounter = 0;
    function walk(node, sign, group) {
      if (node.k === 'bin' && (node.op === '+' || node.op === '-')) {
        walk(node.a, sign, group);
        walk(node.b, node.op === '-' ? -sign : sign, group);
        return;
      }
      if (node.k === 'neg') { walk(node.a, -sign, group); return; }
      if (node.k === 'par') {
        var inner = strip(node);
        if (inner.k === 'bin' && (inner.op === '+' || inner.op === '-')) { walk(inner, sign, ++groupCounter); return; }
        walk(inner, sign, group);
        return;
      }
      var val = evaluate(node, getRef);
      out.push({ value: val === null ? null : sign * val, group: group, node: node, isRef: node.k === 'ref', hasRef: hasRef(node) });
    }
    walk(ast, 1, 0);
    return out;
  }

  B.formula = { parse: parse, evaluate: evaluate, terms: terms, strip: strip };
})(window.Buget = window.Buget || {});
