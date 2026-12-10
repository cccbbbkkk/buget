// Subsolul paginii: versiunea pe care o ruleaza pagina (commitul publicat) si, pe site, daca intre timp s-a publicat
// alta. Versiunea noua se citeste din version.json, ocolind memoria browserului si a serverului GitHub Pages.
(function () {
  'use strict';
  var B = window.Buget = window.Buget || {};
  var mine = B.version;

  function when(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    return d.toLocaleString('ro-RO', { day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  }
  function text(tag, cls, value) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (value) n.textContent = value;
    return n;
  }

  // forma scurta, de exemplu 6c360f8|10.12.2026-16:43
  function stamp(iso) {
    var d = new Date(iso);
    if (isNaN(d)) return '';
    var p = function (n) { return ('0' + n).slice(-2); };
    return p(d.getDate()) + '.' + p(d.getMonth() + 1) + '.' + d.getFullYear() + '-' + p(d.getHours()) + ':' + p(d.getMinutes());
  }

  var footer = text('footer', 'ver');
  var current = text('span', 'ver-now');
  var short = mine ? mine.short + '|' + stamp(mine.published) : 'versiune locala';
  var full = mine ? 'Versiunea ' + mine.short + ', publicata ' + when(mine.published) + ' · ' + mine.message : 'Versiune locala (nepublicata)';
  current.textContent = short;
  current.title = full;
  // textul complet apare la mouseover (title) si, pe telefon, la atingere
  current.onclick = function () { current.textContent = current.textContent === short ? full : short; };
  var newer = text('span', 'ver-new');
  newer.hidden = true;
  footer.appendChild(current);
  footer.appendChild(newer);
  document.body.appendChild(footer);

  var busy = false;
  async function check() {
    if (!mine || busy || !/^https?:$/.test(location.protocol)) return;
    busy = true;
    try {
      var res = await fetch('version.json?t=' + Date.now(), { cache: 'no-store' });
      if (!res.ok) return;
      var latest = await res.json();
      if (!latest || !latest.sha || latest.sha === mine.sha) { newer.hidden = true; return; }
      newer.textContent = '';
      newer.appendChild(document.createTextNode('A aparut versiunea ' + latest.short + ' (' + latest.message + '). '));
      var reload = text('button', null, 'Reincarca pagina');
      reload.type = 'button';
      reload.onclick = function () { location.reload(); };
      newer.appendChild(reload);
      newer.hidden = false;
    } catch (e) { /* fara retea: ramane versiunea curenta */ } finally { busy = false; }
  }
  check();
  // pe telefon pagina sta deschisa zile intregi: verifica din nou cand revii la ea
  document.addEventListener('visibilitychange', function () { if (document.visibilityState === 'visible') check(); });
})();
