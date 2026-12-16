// Portofelul de grup (cheltuieli comune cu prietenii, ca in Tricount): participanti, cheltuieli platite de unul si
// impartite intre mai multi, soldul fiecaruia, rambursari propuse si inregistrate, filtrul „doar ale mele”.
// Calculele (fara DOM) sunt in B.grup si se verifica in app/dev/selftest.html; ecranul se construieste cu
// B.grup.screen(ctx), apelat din portofel.js. Toate sumele se calculeaza in bani (numere intregi), ca sa nu apara
// erori de rotunjire; in baza ajung lei cu doua zecimale.
(function (B) {
  'use strict';

  function cents(v) { return Math.round(Number(v) * 100); }

  // Imparte `amount` (bani) intre participantii bifati `ids` (in ordinea listei). `fixed` = {id: bani} pentru partile
  // scrise de mana; restul se imparte egal intre ceilalti, iar banii ramasi din impartire merg la primii din lista.
  // Intoarce { shares: {id: bani}, diff: suma partilor - amount, problem: null | 'none' | 'over' | 'mismatch' }.
  function split(amount, ids, fixed) {
    var shares = {}, fixedSum = 0, free = [];
    fixed = fixed || {};
    ids.forEach(function (id) {
      if (typeof fixed[id] === 'number') { shares[id] = fixed[id]; fixedSum += fixed[id]; } else free.push(id);
    });
    if (!ids.length) return { shares: shares, diff: -amount, problem: 'none' };
    var rest = amount - fixedSum;
    if (rest < 0) {
      free.forEach(function (id) { shares[id] = 0; });
      return { shares: shares, diff: -rest, problem: 'over' };
    }
    if (!free.length) return { shares: shares, diff: fixedSum - amount, problem: rest ? 'mismatch' : null };
    var base = Math.floor(rest / free.length), extra = rest - base * free.length;
    free.forEach(function (id, i) { shares[id] = base + (i < extra ? 1 : 0); });
    return { shares: shares, diff: 0, problem: null };
  }

  // Soldul fiecarui participant: cat a platit (si a dat ca rambursare) minus partea lui (si ce a primit ca rambursare).
  // Pozitiv = trebuie sa primeasca bani, negativ = trebuie sa dea.
  function balances(people, entries) {
    var b = {};
    people.forEach(function (p) { b[p.id] = { paid: 0, share: 0, sent: 0, received: 0, balance: 0 }; });
    entries.forEach(function (e) {
      if (e.deleted_at) return;
      var isExpense = e.kind === 'expense', amount = cents(e.amount), payer = b[e.paid_by];
      if (payer) { if (isExpense) payer.paid += amount; else payer.sent += amount; payer.balance += amount; }
      (e.group_shares || []).forEach(function (s) {
        var x = b[s.person_id], v = cents(s.amount);
        if (!x) return;
        if (isExpense) x.share += v; else x.received += v;
        x.balance -= v;
      });
    });
    return b;
  }

  // Rambursarile propuse: cei care datoreaza dau celor care trebuie sa primeasca, cu cat mai putine plati
  // (cea mai mare datorie se acopera intai din cel mai mare credit). `ids` da ordinea la egalitate.
  function settle(bal, ids) {
    var debt = [], cred = [], out = [];
    ids.forEach(function (id, i) {
      var v = bal[id] ? bal[id].balance : 0;
      if (v < 0) debt.push({ id: id, v: -v, i: i }); else if (v > 0) cred.push({ id: id, v: v, i: i });
    });
    var bySize = function (a, b) { return b.v - a.v || a.i - b.i; };
    debt.sort(bySize); cred.sort(bySize);
    var i = 0, j = 0;
    while (i < debt.length && j < cred.length) {
      var x = Math.min(debt[i].v, cred[j].v);
      out.push({ from: debt[i].id, to: cred[j].id, amount: x });
      debt[i].v -= x; cred[j].v -= x;
      if (!debt[i].v) i++;
      if (!cred[j].v) j++;
    }
    return out;
  }

  function involves(e, personId) {
    return e.paid_by === personId || (e.group_shares || []).some(function (s) { return s.person_id === personId; });
  }
  function shareOf(e, personId) {
    var s = (e.group_shares || []).filter(function (x) { return x.person_id === personId; })[0];
    return s ? cents(s.amount) : 0;
  }
  // partea din cheltuieli (o rambursare primita nu este o parte din cost)
  function costShare(e, personId) { return e.kind === 'expense' ? shareOf(e, personId) : 0; }
  // pentru cautare: fara litere mari si fara diacritice
  function plain(text) { return String(text || '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, ''); }

  var SORTS = [
    ['date-desc', 'Data (noi intai)'], ['date-asc', 'Data (vechi intai)'], ['amount-desc', 'Suma (mare intai)'],
    ['amount-asc', 'Suma (mica intai)'], ['share-desc', 'Partea (mare intai)'], ['payer', 'Cine a platit'], ['title', 'Ce (alfabetic)']
  ];
  // Sorteaza o copie a listei. `names` = {personId: nume}; `personId` = a cui parte conteaza la „Partea”.
  function sortEntries(list, key, names, personId) {
    var byDate = function (a, b) { return a.date < b.date ? -1 : a.date > b.date ? 1 : String(a.created_at || '') < String(b.created_at || '') ? -1 : 1; };
    var cmp = {
      'date-desc': function (a, b) { return byDate(b, a); },
      'date-asc': byDate,
      'amount-desc': function (a, b) { return cents(b.amount) - cents(a.amount) || byDate(b, a); },
      'amount-asc': function (a, b) { return cents(a.amount) - cents(b.amount) || byDate(b, a); },
      'share-desc': function (a, b) { return costShare(b, personId) - costShare(a, personId) || byDate(b, a); },
      payer: function (a, b) { return (names[a.paid_by] || '').localeCompare(names[b.paid_by] || '', 'ro') || byDate(b, a); },
      title: function (a, b) { return a.title.localeCompare(b.title, 'ro') || byDate(b, a); }
    }[key] || function (a, b) { return byDate(b, a); };
    return list.slice().sort(cmp);
  }

  // Datele graficelor, doar din cheltuieli (fara rambursari si fara cele sterse): pe participant (a platit / partea lui),
  // pe zile fara goluri (sau pe luni, cand grupul tine mai mult de 62 de zile), cu suma platita de fiecare, si cele mai
  // mari 10 cheltuieli. Toate sumele in bani.
  var MONTHS = ['ian', 'feb', 'mar', 'apr', 'mai', 'iun', 'iul', 'aug', 'sep', 'oct', 'noi', 'dec'];
  function chartData(people, entries) {
    var exp = entries.filter(function (e) { return !e.deleted_at && e.kind === 'expense'; });
    var index = {}, bal = balances(people, exp);
    people.forEach(function (p, i) { index[p.id] = i; });
    var out = { total: 0, index: index, byMonth: false, buckets: [], top: [],
      people: people.map(function (p) { return { id: p.id, name: p.name, paid: bal[p.id].paid, share: bal[p.id].share }; }) };
    if (!exp.length) return out;
    exp.forEach(function (e) { out.total += cents(e.amount); });
    var dates = exp.map(function (e) { return e.date; }).sort(), first = dates[0], last = dates[dates.length - 1];
    var utc = function (d) { return Date.UTC(+d.slice(0, 4), +d.slice(5, 7) - 1, +d.slice(8, 10)); };
    out.byMonth = (utc(last) - utc(first)) / 86400000 + 1 > 62;
    var keyOf = function (d) { return out.byMonth ? d.slice(0, 7) : d; }, byKey = {};
    if (out.byMonth) {
      for (var y = +first.slice(0, 4), m = +first.slice(5, 7); y * 12 + m <= +last.slice(0, 4) * 12 + +last.slice(5, 7); m === 12 ? (y++, m = 1) : m++) {
        var mk = y + '-' + ('0' + m).slice(-2);
        out.buckets.push({ key: mk, label: MONTHS[m - 1] + ' ' + String(y).slice(2), title: MONTHS[m - 1] + ' ' + y, total: 0, by: {} });
      }
    } else {
      for (var t = utc(first); t <= utc(last); t += 86400000) {
        var dk = new Date(t).toISOString().slice(0, 10);
        out.buckets.push({ key: dk, label: dk.slice(8) + '.' + dk.slice(5, 7), title: dk.slice(8) + '.' + dk.slice(5, 7) + '.' + dk.slice(0, 4), total: 0, by: {} });
      }
    }
    out.buckets.forEach(function (b) { byKey[b.key] = b; });
    exp.forEach(function (e) {
      var b = byKey[keyOf(e.date)], v = cents(e.amount);
      b.total += v; b.by[e.paid_by] = (b.by[e.paid_by] || 0) + v;
    });
    out.top = exp.slice().sort(function (a, b) { return cents(b.amount) - cents(a.amount) || (a.date < b.date ? 1 : -1); }).slice(0, 10);
    return out;
  }

  // ---------------------------------------------------------------- poze (bonuri)
  var BUCKET = 'receipts', MAX_SIDE = 1600, QUALITY = 0.82;

  // Micsoreaza o poza in browser: latura mare cel mult 1600 px, JPEG. Orientarea din EXIF o aplica browserul la citire.
  async function shrink(file) {
    var url = URL.createObjectURL(file);
    try {
      var img = await new Promise(function (ok, bad) {
        var i = new Image();
        i.onload = function () { ok(i); };
        i.onerror = function () { bad(new Error('„' + file.name + '” nu pare o poza pe care browserul o poate deschide.')); };
        i.src = url;
      });
      var k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
      var c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
      var g2 = c.getContext('2d');
      g2.fillStyle = '#ffffff'; g2.fillRect(0, 0, c.width, c.height); // fundal alb pentru pozele cu transparenta
      g2.drawImage(img, 0, 0, c.width, c.height);
      var blob = await new Promise(function (ok) { c.toBlob(ok, 'image/jpeg', QUALITY); });
      if (!blob) throw new Error('Poza „' + file.name + '” nu a putut fi pregatita.');
      return { blob: blob, width: c.width, height: c.height };
    } finally { URL.revokeObjectURL(url); }
  }

  // Trimite o poza: fisierul in spatiul privat, apoi randul din group_photos (cine, cand). Intoarce randul.
  async function uploadPhoto(db, walletId, entryId, file, uuid) {
    var small = await shrink(file), path = walletId + '/' + entryId + '/' + uuid() + '.jpg';
    var up = await db.storage.from(BUCKET).upload(path, small.blob, { contentType: 'image/jpeg', upsert: false });
    if (up.error) throw up.error;
    var row = await db.from('group_photos').insert({ wallet_id: walletId, entry_id: entryId, path: path, size_bytes: small.blob.size }).select('id, entry_id, path, created_by, created_at').single();
    if (row.error) {
      await db.storage.from(BUCKET).remove([path]); // fara rand in tabel, fisierul nu ar mai fi gasit
      throw row.error;
    }
    return row.data;
  }

  // Sterge definitiv fisierele unui grup (inainte de stergerea grupului; doar administratorul are voie).
  async function removeGroupFiles(db, walletId) {
    var res = await db.from('group_photos').select('path').eq('wallet_id', walletId).limit(10000);
    if (res.error) {
      if (/group_photos/.test(res.error.message || '')) return 0; // pozele nu exista inca in aceasta baza (0009 nerulat)
      throw res.error;
    }
    var paths = res.data.map(function (r) { return r.path; });
    for (var i = 0; i < paths.length; i += 100) {
      var gone = await db.storage.from(BUCKET).remove(paths.slice(i, i + 100));
      if (gone.error) throw gone.error;
    }
    return paths.length;
  }

  // ---------------------------------------------------------------- ecranul
  // ctx: db, state, el, field, add, show, message, explain, today, parseAmount, uuid, nf2, refresh, reload,
  //      walletBar, passwordCard, walletKey
  function screen(ctx) {
    var db = ctx.db, state = ctx.state, el = ctx.el, field = ctx.field, message = ctx.message, explain = ctx.explain;
    var g = {};
    // starea ecranului; se reface la fiecare schimbare de portofel
    function reset() {
      if (g.pending) g.pending.forEach(function (p) { URL.revokeObjectURL(p.url); });
      g = { people: [], entries: [], members: [], invites: [], photos: [], noPhotos: false, pending: [], urls: {}, editing: null, kind: 'expense',
        filter: 'all', sort: 'date-desc', search: '', chartsOpen: false };
    }
    reset();

    function cur() { return state.wallet.base_currency || 'RON'; }
    function money(c) { return ctx.nf2.format(c / 100); }
    function inputText(c) { return (c / 100).toFixed(2).replace('.', ','); }
    function person(id) { return g.people.filter(function (p) { return p.id === id; })[0] || null; }
    function personName(id) { var p = person(id); return p ? p.name : '?'; }
    function me() { return g.people.filter(function (p) { return p.user_id === state.user.id; })[0] || null; }
    function isAdmin() { return state.member && state.member.role === 'admin'; }
    function userName(userId) {
      if (!userId) return null;
      var p = g.people.filter(function (x) { return x.user_id === userId; })[0];
      if (p) return p.name;
      var m = g.members.filter(function (x) { return x.user_id === userId; })[0];
      return m ? m.display_name : 'un fost membru';
    }
    function dayText(d) {
      return d.slice(8) + '.' + d.slice(5, 7) + (d.slice(0, 4) !== ctx.today().slice(0, 4) ? '.' + d.slice(0, 4) : '');
    }
    function names() { var n = {}; g.people.forEach(function (p) { n[p.id] = p.name; }); return n; }
    function render() { ctx.show(view()); }
    async function rpc(fn, args, done) {
      if (state.busy) return false;
      state.busy = true; message('');
      try {
        var res = await db.rpc(fn, args);
        if (res.error) throw res.error;
        await ctx.refresh(done);
        return true;
      } catch (err) { message(explain(err), true); return false; } finally { state.busy = false; }
    }

    async function load() {
      var w = state.wallet.id;
      var r = await Promise.all([
        db.from('group_people').select('id, name, user_id, created_at').eq('wallet_id', w).order('created_at').order('name'),
        db.from('group_entries').select('id, kind, date, title, amount, paid_by, note, created_by, created_at, updated_by, updated_at, group_shares (person_id, amount, fixed)')
          .eq('wallet_id', w).is('deleted_at', null).order('date', { ascending: false }).order('created_at', { ascending: false }).limit(10000),
        db.from('wallet_members').select('user_id, display_name, role').eq('wallet_id', w),
        // invitatiile in asteptare le vede doar administratorul
        db.from('wallet_invites').select('id, email, person_id').eq('wallet_id', w).is('accepted_at', null),
        photoQuery()
      ]);
      r.slice(0, 3).forEach(function (x) { if (x.error) throw x.error; });
      g.people = r[0].data; g.entries = r[1].data; g.members = r[2].data; g.invites = r[3].error ? [] : r[3].data;
      setPhotos(r[4]);
      if (g.editing && !g.entries.some(function (e) { return e.id === g.editing; })) g.editing = null;
    }
    function photoQuery() {
      return db.from('group_photos').select('id, entry_id, path, created_by, created_at').eq('wallet_id', state.wallet.id)
        .is('deleted_at', null).order('created_at').limit(10000);
    }
    // fara tabelul de poze (0009 nerulat) pagina merge mai departe, doar fara poze
    function setPhotos(res) { g.noPhotos = !!res.error; g.photos = res.error ? [] : res.data; }
    async function reloadPhotos() { setPhotos(await photoQuery()); }
    function photosOf(entryId) { return g.photos.filter(function (p) { return p.entry_id === entryId; }); }
    function nPhotos(entryId) { return photosOf(entryId).length; }
    // Legaturile catre poze sunt temporare (o ora); se tin minte 50 de minute ca sa nu fie cerute la fiecare desenare.
    async function signed(paths) {
      var now = Date.now(), need = paths.filter(function (p) { return !g.urls[p] || g.urls[p].until < now; });
      if (need.length) {
        var res = await db.storage.from(BUCKET).createSignedUrls(need, 3600);
        if (!res.error) res.data.forEach(function (x) { if (x.signedUrl) g.urls[x.path] = { url: x.signedUrl, until: now + 50 * 60000 }; });
      }
      var out = {};
      paths.forEach(function (p) { if (g.urls[p]) out[p] = g.urls[p].url; });
      return out;
    }
    // Trimite pozele alese, cu progresul in `status`; intoarce cate au reusit si mesajele de eroare.
    async function sendPhotos(entryId, files, status) {
      var ok = 0, errors = [];
      for (var i = 0; i < files.length; i++) {
        status.textContent = 'Trimit poza ' + (i + 1) + ' din ' + files.length + '...';
        try { await uploadPhoto(db, state.wallet.id, entryId, files[i], ctx.uuid); ok++; } catch (err) { errors.push(files[i].name + ': ' + explain(err)); }
      }
      status.textContent = '';
      await reloadPhotos();
      return { ok: ok, errors: errors };
    }

    // Pozele unei cheltuieli: miniaturi (atinge = poza mare, in alt tab), adaugare, scoatere. Pentru o cheltuiala noua
    // pozele asteapta in browser si se trimit dupa salvare. Se redeseneaza pe loc, ca sa nu se piarda ce e scris in formular.
    function photosBlock(e) {
      if (g.noPhotos) return null;
      var thumbs = el('div', { class: 'thumbs' }), status = el('p', { class: 'muted', role: 'status' });
      function draw() {
        thumbs.textContent = '';
        var list = e ? photosOf(e.id) : [];
        list.forEach(function (ph) {
          var img = el('img', { alt: 'Poza adaugata de ' + (userName(ph.created_by) || '?'), loading: 'lazy' });
          var link = el('a', { class: 'thumb', target: '_blank', rel: 'noopener' }, img);
          thumbs.appendChild(el('figure', { class: 'thumb-box' }, link,
            el('figcaption', { class: 'muted' }, (userName(ph.created_by) || '?') + ', ' + dayText(ph.created_at.slice(0, 10)), ' ',
              el('button', { type: 'button', class: 'danger', onclick: async function () {
                if (!window.confirm('Scoti poza din cheltuiala? Ramane in jurnal.')) return;
                var res = await db.from('group_photos').update({ deleted_at: new Date().toISOString() }).eq('id', ph.id);
                if (res.error) return message(explain(res.error), true);
                await reloadPhotos(); draw();
              } }, 'Scoate'))));
          signed([ph.path]).then(function (u) { if (u[ph.path]) { img.src = u[ph.path]; link.href = u[ph.path]; } });
        });
        (e ? [] : g.pending).forEach(function (p, i) { // cele in asteptare sunt doar ale cheltuielii noi
          thumbs.appendChild(el('figure', { class: 'thumb-box' }, el('span', { class: 'thumb' }, el('img', { src: p.url, alt: p.file.name })),
            el('figcaption', { class: 'muted' }, 'se trimite la salvare ', el('button', { type: 'button', onclick: function () {
              URL.revokeObjectURL(p.url); g.pending.splice(i, 1); draw();
            } }, 'Scoate'))));
        });
        if (!thumbs.childNodes.length) thumbs.appendChild(el('span', { class: 'muted' }, 'Nicio poza.'));
      }
      var input = el('input', { type: 'file', accept: 'image/*', multiple: true, onchange: async function (ev) {
        var files = [].slice.call(ev.target.files || []);
        ev.target.value = '';
        if (!files.length) return;
        if (!e) {
          files.forEach(function (f) { g.pending.push({ file: f, url: URL.createObjectURL(f) }); });
          return draw();
        }
        if (state.busy) return;
        state.busy = true; message('');
        try {
          var res = await sendPhotos(e.id, files, status);
          draw();
          if (res.errors.length) message('Nu s-au trimis: ' + res.errors.join('; '), true);
          else message(res.ok === 1 ? 'Poza a fost adaugata.' : res.ok + ' poze au fost adaugate.');
        } finally { state.busy = false; }
      } });
      draw();
      return el('div', { class: 'field wide' }, el('span', null, 'Poze (bonuri, chitante): se micsoreaza inainte de trimitere'),
        thumbs, el('label', { class: 'file-pick' }, el('span', null, '+ Adauga poze'), input), status);
    }

    // ---------------------------------------------------------------- situatia mea
    function summaryCard() {
      var bal = balances(g.people, g.entries), mine = me();
      var total = g.entries.reduce(function (t, e) { return t + (e.kind === 'expense' ? cents(e.amount) : 0); }, 0);
      var tile = function (k, v, s) { return el('div', { class: 'tile' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v), s ? el('div', { class: 's' }, s) : null); };
      var b = mine ? bal[mine.id] : null;
      return el('section', { class: 'card', id: 'situatia' },
        el('h2', null, state.wallet.name),
        el('p', { class: 'muted' }, 'Grup · ' + g.people.length + ' participanti · ' + cur() + (mine ? ' · tu esti ' + mine.name : '')),
        el('div', { class: 'tiles' },
          tile('Cheltuielile grupului', money(total) + ' ' + cur(), g.entries.filter(function (e) { return e.kind === 'expense'; }).length + ' cheltuieli'),
          b ? tile('Ai platit', money(b.paid) + ' ' + cur(), b.sent ? 'si ai dat ' + money(b.sent) + ' ca rambursari' : null) : null,
          b ? tile('Partea ta', money(b.share) + ' ' + cur(), b.received ? 'si ai primit ' + money(b.received) + ' ca rambursari' : null) : null,
          b ? tile('Soldul tau', (b.balance > 0 ? '+' : b.balance < 0 ? '−' : '') + money(Math.abs(b.balance)) + ' ' + cur(),
            b.balance > 0 ? 'de primit' : b.balance < 0 ? 'de dat' : 'esti la zi') : null));
    }

    // ---------------------------------------------------------------- cheltuiala noua / corectura
    function entryCard() {
      var e = g.editing ? g.entries.filter(function (x) { return x.id === g.editing; })[0] : null;
      var kind = e ? e.kind : g.kind, isTransfer = kind === 'transfer', mine = me();
      if (!g.people.length) return null;
      var ids = g.people.map(function (p) { return p.id; });
      var first = (e && e.group_shares[0]) ? e.group_shares[0].person_id : null;

      var title = el('input', { type: 'text', maxlength: 80, required: !isTransfer, placeholder: isTransfer ? 'Rambursare' : 'ex. Cina la cabana', value: e ? e.title : null });
      var amount = el('input', { type: 'text', inputmode: 'decimal', required: true, placeholder: '0,00', autocomplete: 'off', value: e ? inputText(cents(e.amount)) : null });
      var date = el('input', { type: 'date', required: true, value: e ? e.date : ctx.today() });
      var payerId = e ? e.paid_by : (mine ? mine.id : ids[0]);
      var paidBy = el('select', { required: true }, g.people.map(function (p) { return el('option', { value: p.id, selected: p.id === payerId }, p.name); }));
      var toId = first || ids.filter(function (id) { return id !== payerId; })[0];
      var toPerson = el('select', { required: true }, g.people.map(function (p) { return el('option', { value: p.id, selected: p.id === toId }, p.name); }));
      var note = el('input', { type: 'text', maxlength: 200, placeholder: 'nota (optional)', value: e ? e.note : null });
      var save = el('button', { type: 'submit', class: 'primary' }, e ? 'Salveaza corectura' : 'Salveaza');

      // Partile: bifat = participa; o suma scrisa de mana ramane fixa, restul se imparte egal.
      var included = {}, fixed = {}, inputs = {}, boxes = {};
      if (e && !isTransfer) e.group_shares.forEach(function (s) { included[s.person_id] = true; if (s.fixed) fixed[s.person_id] = cents(s.amount); });
      else ids.forEach(function (id) { included[id] = true; });
      var status = el('p', { class: 'muted', role: 'status' });
      var last = null;
      function chosen() { return ids.filter(function (id) { return included[id]; }); }
      function recompute() {
        if (isTransfer) return;
        var total = ctx.parseAmount(amount.value), n = chosen().length;
        var t = total === null ? null : cents(total);
        last = t === null || t <= 0 ? null : split(t, chosen(), fixed);
        ids.forEach(function (id) {
          var inp = inputs[id];
          inp.disabled = !included[id];
          inp.classList.toggle('auto', included[id] && typeof fixed[id] !== 'number');
          if (document.activeElement === inp) return; // nu se rescrie ce scrie utilizatorul acum
          inp.value = !included[id] || !last ? '' : typeof fixed[id] === 'number' ? inputText(fixed[id]) : inputText(last.shares[id] || 0);
        });
        var nFixed = chosen().filter(function (id) { return typeof fixed[id] === 'number'; }).length;
        status.className = last && last.problem ? 'error' : 'muted';
        status.textContent = !n ? 'Bifeaza cel putin un participant.'
          : !last ? 'Scrie suma; se imparte egal intre cei ' + n + ' bifati.'
          : last.problem === 'over' ? 'Partile scrise de mana depasesc suma cu ' + money(last.diff) + ' ' + cur() + '.'
          : last.problem === 'mismatch' ? 'Toate partile sunt scrise de mana, dar suma lor ' + (last.diff > 0 ? 'depaseste' : 'este sub') + ' total cu ' + money(Math.abs(last.diff)) + ' ' + cur() + '.'
          : nFixed ? nFixed + (nFixed === 1 ? ' parte scrisa' : ' parti scrise') + ' de mana; restul se imparte egal intre ceilalti ' + (n - nFixed) + '.'
          : 'Impartit egal intre ' + n + (n === 1 ? ' participant.' : ' participanti.');
      }
      var shareRows = isTransfer ? null : el('div', { class: 'shares' }, g.people.map(function (p) {
        var box = el('input', { type: 'checkbox', checked: !!included[p.id], 'aria-label': p.name + ' participa' });
        var inp = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', 'aria-label': 'Partea lui ' + p.name, placeholder: '0,00' });
        boxes[p.id] = box; inputs[p.id] = inp;
        box.addEventListener('change', function () {
          included[p.id] = box.checked;
          if (!box.checked) delete fixed[p.id];
          recompute();
        });
        inp.addEventListener('input', function () {
          var v = inp.value.trim() ? ctx.parseAmount(inp.value) : null;
          if (v === null || v < 0) delete fixed[p.id]; else fixed[p.id] = cents(v);
          recompute();
        });
        inp.addEventListener('blur', recompute);
        return el('label', { class: 'share-row' }, box, el('span', { class: 'name' }, p.name), inp);
      }));
      amount.addEventListener('input', recompute);
      var equal = isTransfer ? null : el('button', { type: 'button', onclick: function () { fixed = {}; recompute(); } }, 'Imparte egal');
      var all = isTransfer ? null : el('button', { type: 'button', onclick: function () {
        var every = ids.every(function (id) { return included[id]; });
        ids.forEach(function (id) { included[id] = !every; boxes[id].checked = !every; if (every) delete fixed[id]; });
        recompute();
      } }, 'Toti / niciunul');

      var photos = photosBlock(e), photoStatus = el('p', { class: 'muted field wide', role: 'status' });
      var form = el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        if (state.busy) return;
        message('');
        var total = ctx.parseAmount(amount.value);
        if (total === null || total <= 0) return message('Suma nu este valida. Exemplu: 245,50', true);
        var t = cents(total), shares;
        if (isTransfer) {
          if (paidBy.value === toPerson.value) return message('Alege doi participanti diferiti: cine da si cine primeste.', true);
          shares = [{ person_id: toPerson.value, amount: t / 100, fixed: false }];
        } else {
          if (!title.value.trim()) return message('Scrie ce s-a platit.', true);
          var res = split(t, chosen(), fixed);
          if (res.problem) { recompute(); return message(status.textContent, true); }
          shares = chosen().filter(function (id) { return res.shares[id] > 0; })
            .map(function (id) { return { person_id: id, amount: res.shares[id] / 100, fixed: typeof fixed[id] === 'number' }; });
          if (!shares.length) return message('Cel putin un participant trebuie sa aiba o parte mai mare decat 0.', true);
        }
        state.busy = true; save.disabled = true;
        try {
          var entryId = e ? e.id : ctx.uuid();
          var r = await db.rpc('save_group_entry', {
            p_wallet: state.wallet.id, p_id: entryId, p_kind: kind, p_date: date.value,
            p_title: title.value.trim() || (isTransfer ? 'Rambursare' : ''), p_amount: t / 100, p_paid_by: paidBy.value,
            p_note: note.value.trim() || null, p_shares: shares
          });
          if (r.error) throw r.error;
          g.editing = null;
          // pozele alese la o cheltuiala noua pleaca abia acum, cand cheltuiala exista in baza
          var pending = e ? [] : g.pending.splice(0), sent = pending.length ? await sendPhotos(entryId, pending.map(function (p) { return p.file; }), photoStatus) : null;
          pending.forEach(function (p) { URL.revokeObjectURL(p.url); });
          await ctx.refresh((e ? 'Corectat: ' : 'Salvat: ') + (title.value.trim() || 'Rambursare') + ', ' + money(t) + ' ' + cur() + '.' +
            (sent && sent.ok ? ' Cu ' + (sent.ok === 1 ? 'o poza.' : sent.ok + ' poze.') : ''));
          if (sent && sent.errors.length) message('Cheltuiala s-a salvat, dar nu s-au trimis pozele: ' + sent.errors.join('; ') + ' Le poti adauga din „Modifica”.', true);
        } catch (err) {
          message(explain(err), true);
        } finally { state.busy = false; save.disabled = false; }
      } },
        field(isTransfer ? 'Ce (optional)' : 'Ce s-a platit', title), field('Suma (' + cur() + ')', amount), field('Data', date),
        field(isTransfer ? 'Cine da banii' : 'A platit', paidBy),
        isTransfer ? field('Cine ii primeste', toPerson) : null,
        isTransfer ? null : el('div', { class: 'field wide' },
          el('span', null, 'Intre cine se imparte (bifeaza; scrie o suma ca sa o fixezi, restul se imparte egal)'),
          shareRows, el('div', { class: 'row' }, equal, all), status),
        el('label', { class: 'field wide' }, el('span', null, 'Nota'), note),
        photos,
        save, e ? el('button', { type: 'button', onclick: function () { g.editing = null; message(''); render(); } }, 'Renunta') : null,
        photoStatus);

      var switcher = e ? null : el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Felul inregistrarii' },
        [['expense', 'Cheltuiala'], ['transfer', 'Rambursare']].map(function (k) {
          return el('button', { type: 'button', role: 'tab', 'aria-selected': k[0] === kind ? 'true' : 'false', onclick: function () { g.kind = k[0]; render(); } }, k[1]);
        }));
      var card = el('section', { class: 'card', id: 'cheltuiala' },
        el('h2', null, e ? 'Corecteaza: ' + e.title : isTransfer ? 'Rambursare noua' : 'Cheltuiala noua'),
        e && e.updated_by ? el('p', { class: 'muted' }, 'Adaugata de ' + (userName(e.created_by) || '?') + ', modificata ultima data de ' + userName(e.updated_by) + '.') : null,
        switcher,
        isTransfer && g.people.length < 2 ? el('p', { class: 'note' }, 'Pentru o rambursare e nevoie de cel putin doi participanti.') : form);
      recompute();
      return card;
    }

    // ---------------------------------------------------------------- lista, cu filtrul „doar ale mele” si sortare
    var LIST_FIRST = 8, LIST_MORE = 15;
    function listCard() {
      var mine = me(), n = names();
      if (g.filter !== 'all' && !person(g.filter.slice(2))) g.filter = 'all'; // participant sters intre timp
      var filter = el('select', { 'aria-label': 'Ce cheltuieli arat' },
        el('option', { value: 'all', selected: g.filter === 'all' }, 'Toate'),
        mine ? el('option', { value: 'p:' + mine.id, selected: g.filter === 'p:' + mine.id }, 'Doar ale mele') : null,
        g.people.filter(function (p) { return !mine || p.id !== mine.id; }).map(function (p) {
          return el('option', { value: 'p:' + p.id, selected: g.filter === 'p:' + p.id }, 'Unde apare ' + p.name);
        }));
      var sort = el('select', { 'aria-label': 'Ordinea' }, SORTS.map(function (s) { return el('option', { value: s[0], selected: s[0] === g.sort }, s[1]); }));
      var search = el('input', { type: 'search', placeholder: 'cauta (ce, nota)', value: g.search, 'aria-label': 'Cauta in cheltuieli' });
      var box = el('div');
      function focusPerson() { return g.filter.indexOf('p:') === 0 ? g.filter.slice(2) : mine ? mine.id : null; }
      function draw() {
        var who = focusPerson(), q = plain(g.search).trim();
        var list = g.entries.filter(function (e) {
          if (g.filter !== 'all' && !involves(e, g.filter.slice(2))) return false;
          return !q || plain(e.title + ' ' + (e.note || '')).indexOf(q) >= 0;
        });
        list = sortEntries(list, g.sort, n, who);
        var sumAll = 0, sumShare = 0;
        // totalurile de jos aduna toata lista filtrata; pe ecran se arata primele LIST_FIRST, „Mai multe” adauga cate LIST_MORE
        var shown = Math.min(list.length, g.shown || LIST_FIRST), left = list.length - shown;
        var rows = list.map(function (e, index) {
          var isTransfer = e.kind === 'transfer', share = who ? shareOf(e, who) : 0;
          if (!isTransfer) { sumAll += cents(e.amount); sumShare += share; }
          if (index >= shown) return null;
          var label = e.title + ', ' + money(cents(e.amount)) + ' ' + cur();
          return el('tr', null,
            el('td', null, dayText(e.date)),
            el('td', null, e.title,
              isTransfer ? el('div', { class: 'muted' }, 'rambursare: ' + n[e.paid_by] + ' → ' + (e.group_shares[0] ? n[e.group_shares[0].person_id] : '?')) : null,
              e.note ? el('div', { class: 'muted' }, e.note) : null,
              !isTransfer ? el('div', { class: 'muted' }, 'intre ' + e.group_shares.length + (e.group_shares.length === g.people.length ? ' (toti)' : '')) : null,
              nPhotos(e.id) ? el('button', { type: 'button', class: 'chip photo-chip', 'aria-label': 'Pozele pentru ' + label, onclick: function () {
                g.editing = e.id; message(''); render();
                var c = document.getElementById('cheltuiala'); if (c) c.scrollIntoView({ block: 'start' });
              } }, nPhotos(e.id) === 1 ? '1 poza' : nPhotos(e.id) + ' poze') : null),
            el('td', null, n[e.paid_by] || '?'),
            el('td', { class: 'n' }, money(cents(e.amount))),
            who ? el('td', { class: 'n' }, isTransfer ? el('span', { class: 'muted' }, '-') : share ? money(share) : el('span', { class: 'muted' }, '0')) : null,
            el('td', { class: 'actions' },
              el('button', { type: 'button', 'aria-label': 'Corecteaza: ' + label, onclick: function () {
                g.editing = e.id; message(''); render();
                var c = document.getElementById('cheltuiala'); if (c) c.scrollIntoView({ block: 'start' });
              } }, 'Modifica'),
              el('button', { type: 'button', 'aria-label': 'Istoric: ' + label, onclick: function () {
                B.jurnal.focus(state.wallet.id, { id: e.id, key: 'entry_id', label: (isTransfer ? 'rambursarea „' + n[e.paid_by] + ' → ' + (e.group_shares[0] ? n[e.group_shares[0].person_id] : '?') : '„' + e.title) + '” din ' + dayText(e.date) });
                message(''); render();
                var c = document.getElementById('jurnal'); if (c) c.scrollIntoView({ block: 'start' });
              } }, 'Istoric'),
              el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge: ' + label, onclick: function () {
                if (!window.confirm('Stergi „' + label + '”? Ramane in jurnal, dar nu mai intra in solduri.')) return;
                if (g.editing === e.id) g.editing = null;
                rpc('delete_group_entry', { p_id: e.id }, 'Sters: ' + label + '.');
              } }, 'Sterge')));
        });
        box.textContent = '';
        var meFilter = mine && g.filter === 'p:' + mine.id;
        if (g.filter !== 'all') ctx.add(box, el('p', { class: 'muted' }, 'Apar doar cheltuielile platite de ' + (meFilter ? 'tine' : n[g.filter.slice(2)]) +
          ' sau la care ' + (meFilter ? 'ai' : 'a') + ' participat, plus rambursarile ' + (meFilter ? 'tale' : 'lui') + '.'));
        ctx.add(box, [rows.length
          ? el('div', { class: 'scroll' }, el('table', null,
            el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Data'), el('th', { scope: 'col' }, 'Ce'), el('th', { scope: 'col' }, 'A platit'),
              el('th', { scope: 'col', class: 'n' }, 'Suma'), who ? el('th', { scope: 'col', class: 'n' }, mine && who === mine.id ? 'Partea mea' : 'Partea: ' + n[who]) : null,
              el('th', { scope: 'col' }, ''))),
            el('tbody', null, rows.filter(Boolean)),
            el('tfoot', null, el('tr', null, el('td', null, ''), el('td', null, (left > 0 ? 'toate cele ' : '') + rows.length + (rows.length === 1 ? ' rand' : ' randuri')), el('td', null, ''),
              el('td', { class: 'n' }, money(sumAll)), who ? el('td', { class: 'n' }, money(sumShare)) : null, el('td', null, '')))))
          : el('p', { class: 'muted' }, g.entries.length ? 'Nicio cheltuiala nu se potriveste cu filtrul.' : 'Nicio cheltuiala inca. Adaug-o pe prima mai sus.'),
          rows.length && (left > 0 || shown > LIST_FIRST) ? el('div', { class: 'row', id: 'mai-multe' },
            left > 0 ? el('button', { type: 'button', onclick: function () { g.shown = shown + LIST_MORE; draw(); } }, 'Mai multe (inca ' + Math.min(LIST_MORE, left) + ')') : null,
            left > LIST_MORE ? el('button', { type: 'button', onclick: function () { g.shown = list.length; draw(); } }, 'Toate (' + list.length + ')') : null,
            shown > LIST_FIRST ? el('button', { type: 'button', onclick: function () { g.shown = 0; draw(); } }, 'Mai putine') : null,
            el('span', { class: 'muted' }, shown + ' din ' + list.length)) : null,
          rows.length ? el('p', { class: 'muted' }, 'Totalurile de jos aduna ' + (left > 0 ? 'toate cele ' + rows.length + ' randuri, nu doar pe cele aratate, si ' : '') + 'doar cheltuielile, fara rambursari.') : null]);
      }
      filter.addEventListener('change', function () { g.filter = filter.value; g.shown = 0; draw(); });
      sort.addEventListener('change', function () { g.sort = sort.value; draw(); });
      search.addEventListener('input', function () { g.search = search.value; g.shown = 0; draw(); });
      draw();
      return el('section', { class: 'card', id: 'lista' },
        el('h2', null, 'Cheltuieli'),
        el('div', { class: 'filters' }, filter, sort, search),
        box);
    }

    // ---------------------------------------------------------------- solduri si rambursari
    function balanceCard() {
      var bal = balances(g.people, g.entries), ids = g.people.map(function (p) { return p.id; }), mine = me();
      var plan = settle(bal, ids);
      var signed = function (c) { return (c > 0 ? '+' : c < 0 ? '−' : '') + money(Math.abs(c)); };
      return el('section', { class: 'card', id: 'solduri' },
        el('h2', null, 'Cine cui datoreaza'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Participant'), el('th', { scope: 'col', class: 'n' }, 'A platit'),
            el('th', { scope: 'col', class: 'n' }, 'Partea'), el('th', { scope: 'col', class: 'n' }, 'Rambursari (dat − primit)'), el('th', { scope: 'col', class: 'n' }, 'Sold'))),
          el('tbody', null, g.people.map(function (p) {
            var b = bal[p.id];
            return el('tr', null, el('td', null, p.name + (mine && p.id === mine.id ? ' (tu)' : '')),
              el('td', { class: 'n' }, money(b.paid)), el('td', { class: 'n' }, money(b.share)),
              el('td', { class: 'n' }, b.sent || b.received ? signed(b.sent - b.received) : el('span', { class: 'muted' }, '-')),
              el('td', { class: 'n' + (b.balance < 0 ? ' neg' : '') }, signed(b.balance)));
          })))),
        el('p', { class: 'muted' }, 'Sold pozitiv = are de primit; negativ = are de dat. Suma soldurilor este mereu 0.'),
        el('h3', null, 'Rambursari propuse'),
        plan.length ? el('ul', { class: 'settle' }, plan.map(function (t) {
          var text = personName(t.from) + ' da ' + money(t.amount) + ' ' + cur() + ' lui ' + personName(t.to);
          return el('li', null, el('span', null, text), ' ',
            el('button', { type: 'button', onclick: function () {
              if (!window.confirm('Inregistrezi rambursarea: ' + text + '?')) return;
              rpc('save_group_entry', { p_wallet: state.wallet.id, p_id: ctx.uuid(), p_kind: 'transfer', p_date: ctx.today(), p_title: 'Rambursare',
                p_amount: t.amount / 100, p_paid_by: t.from, p_note: null, p_shares: [{ person_id: t.to, amount: t.amount / 100, fixed: false }] },
              'Inregistrat: ' + text + '.');
            } }, 'Marcheaza ca platit'));
        })) : el('p', { class: 'muted' }, 'Toata lumea este la zi.'),
        plan.length ? el('p', { class: 'muted' }, 'Cu cat mai putine plati. „Marcheaza ca platit” adauga rambursarea in lista, cu data de azi.') : null);
    }

    // ---------------------------------------------------------------- participanti
    function peopleCard() {
      var admin = isAdmin(), mine = me();
      var invites = {};
      g.invites.forEach(function (i) { if (i.person_id) invites[i.person_id] = i.email; });
      var name = el('input', { type: 'text', required: true, maxlength: 40, placeholder: 'cum apare in grup' });
      var email = el('input', { type: 'email', autocomplete: 'off', placeholder: 'optional: adresa contului lui' });
      return el('section', { class: 'card', id: 'participanti' }, el('details', { open: g.openPeople || null, ontoggle: function (ev) { g.openPeople = ev.target.open; } },
        el('summary', null, el('strong', null, 'Participanti'), ' (' + g.people.length + ')'),
        el('ul', { class: 'people' }, g.people.map(function (p) {
          var isMe = mine && p.id === mine.id;
          var st = isMe ? 'tu' : p.user_id ? 'are cont in grup' : invites[p.id] ? 'invitat: ' + invites[p.id] : 'fara cont (doar nume)';
          return el('li', null, el('span', null, p.name), ' ', el('span', { class: 'muted' }, '· ' + st),
            admin ? el('span', { class: 'actions' },
              el('button', { type: 'button', onclick: function () {
                var v = window.prompt('Numele nou pentru ' + p.name + ':', p.name);
                if (v && v.trim() && v.trim() !== p.name) rpc('save_group_person', { p_wallet: state.wallet.id, p_person: p.id, p_name: v.trim(), p_email: null }, 'Redenumit: ' + v.trim() + '.');
              } }, 'Redenumeste'),
              !p.user_id ? el('button', { type: 'button', onclick: function () {
                var v = window.prompt('Adresa de e-mail a contului lui ' + p.name + ' in aplicatie:', invites[p.id] || '');
                if (v && v.trim()) rpc('save_group_person', { p_wallet: state.wallet.id, p_person: p.id, p_name: p.name, p_email: v.trim() },
                  'Invitatie salvata pentru ' + p.name + '. Intra in grup la prima intrare in aplicatie cu adresa ' + v.trim().toLowerCase() + '.');
              } }, invites[p.id] ? 'Schimba adresa' : 'Invita') : null,
              p.user_id && !isMe ? el('button', { type: 'button', class: 'danger', onclick: function () {
                if (window.confirm('Il scoti pe ' + p.name + ' din grup? Cheltuielile lui raman; doar nu mai vede grupul.')) {
                  rpc('remove_member', { p_wallet: state.wallet.id, p_user: p.user_id }, p.name + ' nu mai are acces la grup.');
                }
              } }, 'Scoate din grup') : null,
              !p.user_id ? el('button', { type: 'button', class: 'danger', onclick: function () {
                if (window.confirm('Stergi participantul ' + p.name + '? Merge doar daca nu apare in nicio cheltuiala.')) {
                  rpc('remove_group_person', { p_person: p.id }, 'Sters: ' + p.name + '.');
                }
              } }, 'Sterge') : null) : null);
        })),
        admin ? [
          el('h3', null, 'Adauga un participant'),
          el('form', { class: 'form', onsubmit: function (ev) {
            ev.preventDefault();
            rpc('save_group_person', { p_wallet: state.wallet.id, p_person: null, p_name: name.value, p_email: email.value.trim() || null },
              'Adaugat: ' + name.value.trim() + (email.value.trim() ? '; intra in grup la prima intrare in aplicatie cu adresa ' + email.value.trim().toLowerCase() + '.' : '.'));
          } }, ctx.field('Nume', name), ctx.field('E-mail (optional)', email), el('button', { type: 'submit', class: 'primary' }, 'Adauga')),
          el('p', { class: 'muted' }, 'Cu adresa de e-mail, persoana vede grupul si poate adauga, corecta si sterge cheltuieli (totul ramane in jurnal). ',
            'Aplicatia nu trimite e-mailuri: contul il creezi tu in Supabase (Authentication → Users → Add user, cu „Auto Confirm User”), ',
            'iar la prima intrare persoana vede direct grupul. Fara adresa, participantul este doar un nume pe care il folosesc ceilalti.')
        ] : el('p', { class: 'muted' }, 'Doar administratorul grupului adauga si invita participanti.')));
    }

    // ---------------------------------------------------------------- stergerea grupului
    // ---------------------------------------------------------------- export in xlsx (orice membru)
    function exportCard() {
      if (!B.groupExport) return null;
      var status = el('p', { class: 'muted', role: 'status' });
      async function doExport(ev) {
        if (state.busy) return;
        var button = ev.target;
        state.busy = true; button.disabled = true; message('');
        try {
          var v = B.version, mine = me();
          var res = await B.groupExport.run(db, state.wallet, {
            isAdmin: isAdmin(),
            exportedBy: mine ? mine.name : state.member ? state.member.display_name : '',
            version: v ? v.short + ' (' + v.message + ')' : null
          }, function (text) { status.textContent = text; });
          var url = URL.createObjectURL(res.blob);
          var a = el('a', { href: url, download: res.fileName });
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
          var d = res.data;
          status.textContent = 'Am descarcat „' + res.fileName + '”: ' + d.entries.length + ' cheltuieli si rambursari, ' + d.people.length +
            ' participanti, ' + (d.photos ? d.photos.length : 0) + ' poze in lista, ' + d.audit.length + ' linii de jurnal.';
        } catch (err) {
          status.textContent = '';
          message('Exportul nu a reusit: ' + explain(err), true);
        } finally { state.busy = false; button.disabled = false; }
      }
      return el('section', { class: 'card', id: 'export' }, el('details', null,
        el('summary', null, el('strong', null, 'Export in xlsx')),
        el('p', { class: 'muted' }, 'Descarca tot grupul intr-un fisier Excel: cheltuielile cu partea fiecaruia pe coloane, solduri si „cine cui da”, ' +
          'participanti, lista pozelor si jurnalul. Intra si cele sterse (marcate „Sters la”). Pozele raman in aplicatie, iar adresele de e-mail nu intra in fisier.'),
        el('p', null, el('button', { type: 'button', class: 'primary', onclick: doExport }, 'Descarca grupul (.xlsx)')),
        status));
    }

    // ---------------------------------------------------------------- jurnal (js/jurnal.js), acelasi in orice fel de portofel
    function journalCard() {
      if (!B.jurnal) return null;
      return B.jurnal.card({ db: db, el: el, walletId: state.wallet.id, place: 'grup', lookup: function () {
        var users = {}, people = {}, entries = {}, to = {};
        g.members.forEach(function (m) { users[m.user_id] = m.display_name; });
        g.people.forEach(function (p) { people[p.id] = p.name; if (p.user_id) users[p.user_id] = p.name; });
        g.entries.forEach(function (e) {
          entries[e.id] = { id: e.id, title: e.title, date: e.date, kind: e.kind, paid_by: e.paid_by };
          if (e.kind === 'transfer' && e.group_shares[0]) to[e.id] = e.group_shares[0].person_id;
        });
        return { users: users, people: people, entries: entries, to: to, currency: cur() };
      } });
    }

    function dangerCard() {
      if (!isAdmin()) return null;
      return el('section', { class: 'card', id: 'sterge-grup' }, el('details', null,
        el('summary', null, el('strong', null, 'Sterge grupul')),
        el('p', { class: 'muted' }, 'Sterge definitiv grupul, cu toate cheltuielile, pozele si participantii lui, pentru toti membrii. Jurnalul ramane.'),
        el('button', { type: 'button', class: 'danger', onclick: async function () {
          var typed = window.prompt('Scrie numele grupului („' + state.wallet.name + '”) ca sa confirmi stergerea:');
          if (typed === null) return;
          if (typed.trim() !== state.wallet.name) return message('Numele nu se potriveste; grupul nu a fost sters.', true);
          if (state.busy) return;
          state.busy = true; message('');
          try {
            // fisierele pozelor nu se pot sterge din baza de date, doar prin spatiul de fisiere: intai ele, apoi grupul
            await removeGroupFiles(db, state.wallet.id);
            var res = await db.rpc('delete_group', { p_wallet: state.wallet.id });
            if (res.error) throw res.error;
            try { window.localStorage.removeItem(ctx.walletKey); } catch (e) { /* fara stocare locala */ }
            var gone = state.wallet.name;
            reset();
            await ctx.reload();
            message('Grupul „' + gone + '” a fost sters.');
          } catch (err) { message(explain(err), true); } finally { state.busy = false; }
        } }, 'Sterge grupul definitiv')));
    }

    // ---------------------------------------------------------------- grafice
    // Culoarea tine de participant (ordinea din lista), nu de locul in clasament. Sumele sunt doar cheltuieli, fara rambursari.
    function chartsCard() {
      var C = B.charts;
      if (!C) return null;
      var data = chartData(g.people, g.entries);
      if (!data.total) {
        return el('section', { class: 'card', id: 'grafice' }, el('h2', null, 'Grafice'),
          el('p', { class: 'muted' }, 'Graficele apar dupa prima cheltuiala.'));
      }
      var u = cur(), lei = function (c) { return Math.round(c) / 100; };
      var color = function (i) { return i < 8 ? C.COLORS[i] : C.OTHER; };
      var parts = [];

      // 1. cat a platit fiecare si cat l-a costat (partea lui)
      parts.push(el('div', null, el('h3', null, 'Cat a platit fiecare si cat l-a costat'),
        C.legend([{ name: 'A platit', color: C.COLORS[0] }, { name: 'Partea din cost', color: C.COLORS[1] }]),
        C.columns({ title: 'A platit si partea fiecarui participant', labels: data.people.map(function (p) { return p.name; }), mode: 'grouped', unit: u,
          series: [{ name: 'A platit', color: C.COLORS[0], values: data.people.map(function (p) { return lei(p.paid); }) },
            { name: 'Partea din cost', color: C.COLORS[1], values: data.people.map(function (p) { return lei(p.share); }) }] }),
        C.tableView(['Participant', 'A platit', 'Partea din cost', 'Diferenta'], data.people.map(function (p) {
          return [p.name, money(p.paid), money(p.share), (p.paid - p.share > 0 ? '+' : '') + money(p.paid - p.share)];
        }))));

      // 2. pe zile (sau pe luni, la grupurile lungi), stivuit dupa cine a platit
      var payers = data.people.map(function (p, i) { return { p: p, i: i }; }).filter(function (x) { return x.p.paid > 0; });
      var shown = payers.slice(0, 8), rest = payers.slice(8);
      var series = shown.map(function (x) { return { name: x.p.name, color: color(x.i), values: data.buckets.map(function (b) { return lei(b.by[x.p.id] || 0); }) }; });
      if (rest.length) series.push({ name: 'Altii', color: C.OTHER, values: data.buckets.map(function (b) { return lei(rest.reduce(function (t, x) { return t + (b.by[x.p.id] || 0); }, 0)); }) });
      parts.push(el('div', null, el('h3', null, data.byMonth ? 'Cheltuieli pe luni, dupa cine a platit' : 'Cheltuieli pe zile, dupa cine a platit'),
        C.legend(series.map(function (x) { return { name: x.name, color: x.color }; })),
        C.columns({ title: 'Cheltuielile grupului ' + (data.byMonth ? 'pe luni' : 'pe zile'), labels: data.buckets.map(function (b) { return b.label; }), mode: 'stacked',
          unit: u, series: series, tipTitle: function (i) { return data.buckets[i].title; } }),
        C.tableView([data.byMonth ? 'Luna' : 'Ziua', 'Total'].concat(series.map(function (x) { return x.name; })), data.buckets.map(function (b, i) {
          return [b.title, money(b.total)].concat(series.map(function (x) { return x.values[i] ? money(Math.round(x.values[i] * 100)) : '-'; }));
        }))));

      // 3. cele mai mari cheltuieli
      parts.push(el('div', null, el('h3', null, 'Cele mai mari cheltuieli'),
        C.hbars({ unit: u, items: data.top.map(function (e) {
          return { name: e.title, value: lei(cents(e.amount)), sub: 'platit de ' + personName(e.paid_by) + ', ' + dayText(e.date), color: color(data.index[e.paid_by]) };
        }) })));

      return el('section', { class: 'card', id: 'grafice' }, el('details', { open: g.chartsOpen || null, ontoggle: function (ev) { g.chartsOpen = ev.target.open; } },
        el('summary', null, el('strong', null, 'Grafice')),
        el('p', { class: 'muted' }, 'Doar cheltuielile; rambursarile nu sunt cheltuieli. Sumele din grafice sunt rotunjite la leu; tabelele au banii exacti.'),
        parts));
    }

    function view() {
      return [ctx.walletBar(), state.showPassword ? ctx.passwordCard() : null, summaryCard(), entryCard(), listCard(), balanceCard(), chartsCard(), peopleCard(), journalCard(), exportCard(), dangerCard()];
    }

    return { load: load, view: view, reset: reset };
  }

  B.grup = { split: split, balances: balances, settle: settle, involves: involves, shareOf: shareOf, sortEntries: sortEntries, plain: plain, cents: cents,
    chartData: chartData, shrink: shrink, uploadPhoto: uploadPhoto, removeGroupFiles: removeGroupFiles, BUCKET: BUCKET, screen: screen };
})(window.Buget = window.Buget || {});
