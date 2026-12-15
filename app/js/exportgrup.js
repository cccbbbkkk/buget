// Exportul unui portofel de grup intr-un fisier .xlsx: cheltuielile cu partea fiecaruia pe coloane, partile si pe randuri
// (pentru refacere), soldurile cu „cine cui da”, participantii, lista pozelor (fara imagini) si jurnalul.
// Intra si randurile sterse, marcate in coloana „Sters la”; soldurile nu le includ. Fara adrese de e-mail.
(function (B) {
  'use strict';

  var KIND = { expense: 'Cheltuiala', transfer: 'Rambursare' };

  // Citeste tot grupul. opts: { isAdmin, onProgress, pageSize }; invitatiile le vede doar administratorul.
  async function collect(db, walletId, opts) {
    opts = opts || {};
    var all = B.exporter.all, w = walletId, size = opts.pageSize, data = {};
    var tell = function (what, n) { if (opts.onProgress) opts.onProgress('Citesc ' + what + ': ' + n + ' randuri...'); };
    data.members = await all(function () { return db.from('wallet_members').select('user_id, display_name, role, created_at').eq('wallet_id', w).order('created_at').order('user_id'); }, 'membrii', tell, size);
    data.people = await all(function () { return db.from('group_people').select('id, name, user_id, created_by, created_at').eq('wallet_id', w).order('created_at').order('name').order('id'); }, 'participantii', tell, size);
    data.entries = await all(function () { return db.from('group_entries').select('*').eq('wallet_id', w).order('date').order('created_at').order('id'); }, 'cheltuielile', tell, size);
    data.shares = await all(function () { return db.from('group_shares').select('id, entry_id, person_id, amount, fixed').eq('wallet_id', w).order('entry_id').order('person_id'); }, 'partile', tell, size);
    data.invites = null;
    if (opts.isAdmin) {
      data.invites = await all(function () { return db.from('wallet_invites').select('id, person_id').eq('wallet_id', w).is('accepted_at', null).order('id'); }, 'invitatiile', tell, size);
    }
    try { // fara tabelul de poze (migrarea 0009 nerulata) exportul merge mai departe, fara poze
      data.photos = await all(function () { return db.from('group_photos').select('*').eq('wallet_id', w).order('created_at').order('id'); }, 'pozele', tell, size);
    } catch (err) { data.photos = null; }
    data.audit = await all(function () { return db.from('audit_log').select('*').eq('wallet_id', w).order('id'); }, 'jurnalul', tell, size);
    return data;
  }

  // data (din collect) + meta { walletName, currency, exportedAt, exportedBy, version } -> foile fisierului
  function sheets(data, meta) {
    var yesNo = B.exporter.yesNo, json = B.exporter.json, G = B.grup;
    var lei = function (c) { return c / 100; };
    var people = data.people, ids = people.map(function (p) { return p.id; });
    var name = {}, memberName = {}, linked = {};
    people.forEach(function (p) { name[p.id] = p.name; if (p.user_id) linked[p.user_id] = p.name; });
    data.members.forEach(function (m) { memberName[m.user_id] = m.display_name; });
    // autorul unei schimbari: numele de participant, altfel numele de membru, altfel „fost membru”
    var who = function (userId) { return userId ? linked[userId] || memberName[userId] || 'fost membru' : ''; };
    var entry = {}, sharesOf = {};
    data.entries.forEach(function (e) { entry[e.id] = e; sharesOf[e.id] = []; });
    data.shares.forEach(function (s) { (sharesOf[s.entry_id] = sharesOf[s.entry_id] || []).push(s); });
    var photos = data.photos || [], photosOf = {};
    photos.forEach(function (p) { if (!p.deleted_at) photosOf[p.entry_id] = (photosOf[p.entry_id] || 0) + 1; });
    var withShares = data.entries.map(function (e) { var x = Object.assign({}, e); x.group_shares = sharesOf[e.id] || []; return x; });
    var live = withShares.filter(function (e) { return !e.deleted_at; });
    var count = function (kind) {
      var list = data.entries.filter(function (e) { return e.kind === kind; });
      return list.length + ' (' + list.filter(function (e) { return e.deleted_at; }).length + ')';
    };
    var cur = meta.currency || 'RON';

    var cheltuieli = {
      name: 'Cheltuieli',
      columns: [{ title: 'Data', type: 'date', width: 11 }, { title: 'Fel', width: 11 }, { title: 'Ce', width: 28 }, { title: 'Suma', type: 'num', width: 12 },
        { title: 'A platit', width: 16 }]
        .concat(people.map(function (p) { return { title: p.name, type: 'num', width: Math.max(10, Math.min(18, p.name.length + 2)) }; }))
        .concat([{ title: 'Nota', width: 30 }, { title: 'Poze', type: 'int', width: 7 }, { title: 'Adaugat de', width: 14 }, { title: 'Modificat de', width: 14 },
          { title: 'Adaugat la', type: 'datetime', width: 16 }, { title: 'Modificat la', type: 'datetime', width: 16 }, { title: 'Sters la', type: 'datetime', width: 16 },
          { title: 'id', width: 38 }, { title: 'id platitor', width: 38 }]),
      rows: data.entries.map(function (e) {
        var part = {};
        (sharesOf[e.id] || []).forEach(function (s) { part[s.person_id] = Number(s.amount); });
        return [e.date, KIND[e.kind] || e.kind, e.title, Number(e.amount), name[e.paid_by] || '?']
          .concat(ids.map(function (id) { return part[id] === undefined ? null : part[id]; }))
          .concat([e.note, photosOf[e.id] || null, who(e.created_by), who(e.updated_by), e.created_at, e.updated_at, e.deleted_at, e.id, e.paid_by]);
      })
    };
    var parti = {
      name: 'Parti',
      columns: [{ title: 'Data', type: 'date', width: 11 }, { title: 'Ce', width: 28 }, { title: 'Fel', width: 11 }, { title: 'Persoana', width: 16 },
        { title: 'Suma', type: 'num', width: 12 }, { title: 'Scrisa de mana', width: 10 }, { title: 'Cheltuiala stearsa la', type: 'datetime', width: 16 },
        { title: 'id cheltuiala', width: 38 }, { title: 'id persoana', width: 38 }, { title: 'id', width: 38 }],
      rows: data.shares.map(function (s) { return { s: s, e: entry[s.entry_id] || {} }; })
        .sort(function (a, b) { return String(a.e.date) < String(b.e.date) ? -1 : String(a.e.date) > String(b.e.date) ? 1 : ids.indexOf(a.s.person_id) - ids.indexOf(b.s.person_id); })
        .map(function (x) {
          var s = x.s, e = x.e;
          return [e.date, e.title, KIND[e.kind] || e.kind, name[s.person_id] || '?', Number(s.amount), yesNo(s.fixed), e.deleted_at, s.entry_id, s.person_id, s.id];
        })
    };
    var bal = G.balances(people, live);
    var settle = G.settle(bal, ids);
    var solduri = {
      name: 'Solduri',
      columns: [{ title: 'Participant', width: 26 }, { title: 'A platit', type: 'num', width: 12 }, { title: 'Partea din cost', type: 'num', width: 14 },
        { title: 'Rambursari trimise', type: 'num', width: 14 }, { title: 'Rambursari primite', type: 'num', width: 14 }, { title: 'Sold', type: 'num', width: 12 }],
      rows: people.map(function (p) {
        var b = bal[p.id];
        return [p.name, lei(b.paid), lei(b.share), lei(b.sent), lei(b.received), lei(b.balance)];
      }).concat([[], ['Cine cui da', '', '', '', '', 'Suma']])
        .concat(settle.length ? settle.map(function (t) { return [name[t.from] + ' ii da lui ' + name[t.to], null, null, null, null, lei(t.amount)]; })
          : [['Nimeni nu datoreaza nimic.']])
    };
    var waiting = {};
    (data.invites || []).forEach(function (i) { if (i.person_id) waiting[i.person_id] = true; });
    var paidCount = {};
    live.forEach(function (e) { if (e.kind === 'expense') paidCount[e.paid_by] = (paidCount[e.paid_by] || 0) + 1; });
    var participanti = {
      name: 'Participanti',
      columns: [{ title: 'Nume', width: 20 }, { title: 'Are cont', width: 9 }, { title: 'Nume in cont', width: 18 }, { title: 'Invitatie in asteptare', width: 12 },
        { title: 'Cheltuieli platite', type: 'int', width: 10 }, { title: 'Adaugat de', width: 14 }, { title: 'Adaugat la', type: 'datetime', width: 16 },
        { title: 'id', width: 38 }, { title: 'id utilizator', width: 38 }],
      rows: people.map(function (p) {
        return [p.name, yesNo(p.user_id), p.user_id ? memberName[p.user_id] || '' : '', data.invites ? yesNo(waiting[p.id]) : '',
          paidCount[p.id] || 0, who(p.created_by), p.created_at, p.id, p.user_id];
      })
    };
    var poze = {
      name: 'Poze',
      columns: [{ title: 'Data cheltuielii', type: 'date', width: 11 }, { title: 'Cheltuiala', width: 28 }, { title: 'Marime (KB)', type: 'int', width: 10 },
        { title: 'Adaugata de', width: 14 }, { title: 'Adaugata la', type: 'datetime', width: 16 }, { title: 'Scoasa la', type: 'datetime', width: 16 },
        { title: 'Fisier in stocare', width: 60 }, { title: 'id cheltuiala', width: 38 }, { title: 'id', width: 38 }],
      rows: photos.map(function (p) {
        var e = entry[p.entry_id] || {};
        return [e.date, e.title, p.size_bytes ? Math.round(p.size_bytes / 1024) : null, who(p.created_by), p.created_at, p.deleted_at, p.path, p.entry_id, p.id];
      })
    };
    var jurnal = {
      name: 'Jurnal',
      columns: [{ title: 'Cand', type: 'datetime', width: 16 }, { title: 'Cine', width: 14 }, { title: 'Tabel', width: 16 }, { title: 'Actiune', width: 13 },
        { title: 'id rand', width: 38 }, { title: 'Inainte', width: 50 }, { title: 'Dupa', width: 50 }, { title: 'id', type: 'int', width: 9 }],
      rows: data.audit.map(function (l) { return [l.at, who(l.user_id), l.table_name, l.action, l.row_id, json(l.old_row), json(l.new_row), l.id]; })
    };
    var total = live.reduce(function (t, e) { return t + (e.kind === 'expense' ? G.cents(e.amount) : 0); }, 0);
    var despre = {
      name: 'Despre',
      columns: [{ title: 'Ce', width: 34 }, { title: 'Valoare', width: 70 }],
      rows: [
        ['Grup', meta.walletName],
        ['Moneda', cur],
        ['Exportat la', new Date(meta.exportedAt).toLocaleString('ro-RO')],
        ['Exportat de', meta.exportedBy || ''],
        ['Versiunea aplicatiei', meta.version || 'locala'],
        ['Participanti', String(people.length)],
        ['Cheltuieli (din care sterse)', count('expense')],
        ['Rambursari (din care sterse)', count('transfer')],
        ['Totalul cheltuielilor', (total / 100).toFixed(2) + ' ' + cur],
        ['Poze (din care scoase)', data.photos ? photos.length + ' (' + photos.filter(function (p) { return p.deleted_at; }).length + ')' : 'tabelul pozelor lipseste'],
        ['Linii in jurnal', String(data.audit.length)],
        ['Despre „Cheltuieli”', 'Cate un rand pe cheltuiala sau rambursare. Coloanele cu numele participantilor au partea fiecaruia; suma lor este egala cu „Suma”. La rambursare, partea este la cel care primeste banii.'],
        ['Despre „Parti”', 'Aceleasi parti, cate un rand pe cheltuiala si persoana. „Scrisa de mana” = Da cand partea a fost corectata, Nu cand a iesit din impartirea egala.'],
        ['Despre „Solduri”', 'Sold = a platit + rambursari trimise - partea din cost - rambursari primite. Pozitiv: primeste bani; negativ: are de dat. Sub tabel, platile propuse ca sa se stinga datoriile.'],
        ['Despre stergeri', 'Randurile sterse din aplicatie raman in fisier, cu data in coloana „Sters la”. Soldurile si totalurile nu le includ.'],
        ['Despre poze', 'Imaginile nu sunt in fisier; raman in spatiul de fisiere al aplicatiei. Foaia „Poze” le enumera, cu calea fiecarui fisier.'],
        ['Despre invitatii', data.invites ? 'Coloana „Invitatie in asteptare” arata cine a fost invitat si nu a intrat inca. Adresele de e-mail nu sunt in fisier.'
          : 'Invitatiile le vede doar administratorul grupului; in exportul facut de alt membru coloana ramane goala. Adresele de e-mail nu sunt in fisier.'],
        ['Despre id', 'Coloanele „id” sunt cheile din baza de date si leaga foile intre ele (de exemplu parte -> cheltuiala).']
      ]
    };
    return [despre, cheltuieli, parti, solduri, participanti, poze, jurnal];
  }

  // Intoarce { blob, fileName, data }
  async function run(db, wallet, meta, onProgress) {
    meta = meta || {};
    var data = await collect(db, wallet.id, { isAdmin: meta.isAdmin, onProgress: onProgress });
    if (onProgress) onProgress('Scriu fisierul...');
    var info = { walletName: wallet.name, currency: wallet.base_currency, exportedAt: Date.now(), exportedBy: meta.exportedBy, version: meta.version };
    var blob = await B.xlsxWrite.build(sheets(data, info));
    return { blob: blob, fileName: B.exporter.fileName(wallet.name, info.exportedAt, 'grup'), data: data };
  }

  B.groupExport = { collect: collect, sheets: sheets, run: run };
})(window.Buget = window.Buget || {});
