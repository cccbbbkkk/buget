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

  var footer = text('footer', 'ver');
  var current = text('span');
  current.textContent = mine
    ? 'Versiunea ' + mine.short + ', publicata ' + when(mine.published) + ' · ' + mine.message
    : 'Versiune locala (nepublicata)';
  if (mine) current.title = 'Commit ' + mine.sha + ' din ' + when(mine.date);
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
