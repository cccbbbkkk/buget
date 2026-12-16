// Exportul unui portofel de timp (pontaj) intr-un fisier .xlsx: zilele (si cele sterse, marcate), lunile cu soldul
// cumulat, zilele nepontate, perioadele de configurare, membrii si jurnalul. Duratele sunt durate Excel ([h]:mm), care se
// pot aduna in foaie; soldurile (care pot fi negative) sunt in ore cu zecimale. Fara adrese de e-mail, fara formule.
(function (B) {
  'use strict';

  var KIND = { work: 'Lucrata', off: 'Libera', plan: 'Programata' };
  var ROLE = { admin: 'administrator', member: 'membru' };

  // Citeste tot portofelul. opts: { isAdmin, onProgress, pageSize }; invitatiile le vede doar administratorul.
  async function collect(db, walletId, opts) {
    opts = opts || {};
    var all = B.exporter.all, w = walletId, size = opts.pageSize, data = {};
    var tell = function (what, n) { if (opts.onProgress) opts.onProgress('Citesc ' + what + ': ' + n + ' randuri...'); };
    data.members = await all(function () { return db.from('wallet_members').select('user_id, display_name, role, created_at').eq('wallet_id', w).order('created_at').order('user_id'); }, 'membrii', tell, size);
    data.settings = await all(function () { return db.from('time_settings').select('*').eq('wallet_id', w).order('valid_from').order('id'); }, 'configurarile', tell, size);
    data.days = await all(function () { return db.from('time_days').select('*').eq('wallet_id', w).order('date').order('created_at').order('id'); }, 'zilele', tell, size);
    data.invites = null;
    if (opts.isAdmin) { // doar numele din invitatie, fara adresa
      data.invites = await all(function () { return db.from('wallet_invites').select('id, display_name, created_at').eq('wallet_id', w).is('accepted_at', null).order('created_at').order('id'); }, 'invitatiile', tell, size);
    }
    data.audit = await all(function () { return db.from('audit_log').select('*').eq('wallet_id', w).order('id'); }, 'jurnalul', tell, size);
    return data;
  }

  function localDay(ms) { var d = new Date(ms); return d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2); }
  function hours(min) { return Math.round(min / 60 * 100) / 100; }
  function hhmm(t) { return t ? String(t).slice(0, 5) : null; }

  // data (din collect) + meta { walletName, currency, exportedAt, exportedBy, version } -> foile fisierului
  function sheets(data, meta) {
    var P = B.pontaj, json = B.exporter.json;
    var today = localDay(meta.exportedAt), cur = meta.currency || 'RON';
    var memberName = {};
    data.members.forEach(function (m) { memberName[m.user_id] = m.display_name; });
    var who = function (userId) { return userId ? memberName[userId] || 'fost membru' : ''; };
    var live = data.days.filter(function (d) { return !d.deleted_at; });
    var settings = data.settings;
    var hasRate = settings.some(function (s) { return s.hourly_rate !== null && s.hourly_rate !== undefined; });
    var weekday = function (date) { return P.DOW_LONG[P.dayInfo(date).dow]; };
    var special = function (info) { return info.holiday ? info.holiday : info.weekend ? 'weekend' : ''; };

    var zile = {
      name: 'Zile',
      columns: [{ title: 'Data', type: 'date', width: 11 }, { title: 'Ziua', width: 10 }, { title: 'Felul', width: 9 }, { title: 'Motivul', width: 10 },
        { title: 'Timp', type: 'duration', width: 8 }, { title: 'Ore (zecimal)', type: 'num', width: 9 }, { title: 'De la', type: 'time', width: 7 },
        { title: 'Pana la', type: 'time', width: 7 }, { title: 'Norma', type: 'duration', width: 8 }, { title: 'Suplimentar', type: 'duration', width: 10 },
        { title: 'Lipsa', type: 'duration', width: 8 }, { title: 'Tarif pe ora (' + cur + ')', type: 'num', width: 11 }, { title: 'Venit (' + cur + ')', type: 'num', width: 11 },
        { title: 'Sarbatoare / weekend', width: 22 }, { title: 'Nota', width: 30 }, { title: 'Adaugat de', width: 14 }, { title: 'Modificat de', width: 14 },
        { title: 'Adaugat la', type: 'datetime', width: 16 }, { title: 'Modificat la', type: 'datetime', width: 16 }, { title: 'Sters la', type: 'datetime', width: 16 },
        { title: 'id', width: 38 }],
      rows: data.days.map(function (d) {
        var info = P.dayInfo(d.date), s = P.settingsFor(settings, d.date), work = d.kind === 'work';
        // randurile sterse nu au calcule: nu intra in totaluri, nici cand se aduna coloana in Excel
        var c = !d.deleted_at && work ? P.calcDay(d, s, info) : null;
        var rate = s && s.hourly_rate !== null && s.hourly_rate !== undefined ? Number(s.hourly_rate) : null;
        return [d.date, weekday(d.date), KIND[d.kind] || d.kind, d.kind === 'off' ? P.reasonName(d.off_reason) : '', work ? d.minutes : null, work ? hours(d.minutes) : null,
          hhmm(d.start_time), hhmm(d.end_time), c ? c.norm : null, c ? Math.max(0, c.diff) : null, c ? Math.max(0, -c.diff) : null,
          c ? rate : null, c && rate !== null ? Math.round(d.minutes * rate / 60 * 100) / 100 : null,
          special(info), d.note, who(d.created_by), who(d.updated_by), d.created_at, d.updated_at, d.deleted_at, d.id];
      })
    };

    var hist = P.history(live, settings, today);
    var luni = {
      name: 'Luni',
      columns: [{ title: 'Luna', width: 16 }, { title: 'Zile pontate', type: 'int', width: 9 }, { title: 'Zile libere', type: 'int', width: 9 },
        { title: 'Zile nepontate', type: 'int', width: 10 }, { title: 'Timp', type: 'duration', width: 9 }, { title: 'Norma', type: 'duration', width: 9 },
        { title: 'Suplimentar', type: 'duration', width: 10 }, { title: 'Lipsa', type: 'duration', width: 9 }, { title: 'Soldul lunii (ore)', type: 'num', width: 11 },
        { title: 'Sold cumulat (ore)', type: 'num', width: 11 }, { title: 'Venit realizat (' + cur + ')', type: 'num', width: 13 },
        { title: 'Din care spor (' + cur + ')', type: 'num', width: 12 }, { title: 'Venit asteptat (' + cur + ')', type: 'num', width: 13 }],
      rows: hist.map(function (m) {
        var t = m.totals, money = hasRate && t.hasRate;
        return [P.MONTHS[Number(m.ym.slice(5, 7)) - 1] + ' ' + m.ym.slice(0, 4), t.workDays, t.offDays, t.unmarked, t.worked, t.norm, t.extra, t.missing,
          hours(t.balance), hours(m.cumulative), money ? t.income : null, money ? t.bonus : null, money ? t.expected : null];
      })
    };

    var unmarked = P.unmarkedDays(live, today);
    var nepontate = {
      name: 'Zile nepontate',
      columns: [{ title: 'Data', type: 'date', width: 11 }, { title: 'Ziua', width: 10 }, { title: 'Luna', width: 16 }],
      rows: unmarked.map(function (d) { return [d, weekday(d), P.MONTHS[Number(d.slice(5, 7)) - 1] + ' ' + d.slice(0, 4)]; })
    };

    var configurari = {
      name: 'Configurari',
      columns: [{ title: 'Valabila de la', type: 'date', width: 12 }, { title: 'Pana la', type: 'date', width: 12 }, { title: 'Norma pe zi', type: 'duration', width: 10 },
        { title: 'Tarif pe ora (' + cur + ')', type: 'num', width: 11 }, { title: 'Spor la suplimentare (%)', type: 'num', width: 11 },
        { title: 'Interval de la', type: 'time', width: 9 }, { title: 'Interval pana la', type: 'time', width: 9 }, { title: 'Adaugata de', width: 14 },
        { title: 'Modificata de', width: 14 }, { title: 'Adaugata la', type: 'datetime', width: 16 }, { title: 'Modificata la', type: 'datetime', width: 16 }, { title: 'id', width: 38 }],
      rows: settings.map(function (s, i) {
        var next = settings[i + 1], start = P.timeToMin(s.start_time);
        return [s.valid_from, next ? P.addDays(next.valid_from, -1) : null, s.day_minutes, s.hourly_rate === null || s.hourly_rate === undefined ? null : Number(s.hourly_rate),
          Number(s.overtime_percent), start === null ? null : P.minToTime(start), start === null ? null : P.minToTime(start + s.day_minutes),
          who(s.created_by), who(s.updated_by), s.created_at, s.updated_at, s.id];
      })
    };

    var membri = {
      name: 'Membri',
      columns: [{ title: 'Nume', width: 20 }, { title: 'Rol', width: 22 }, { title: 'De la', type: 'datetime', width: 16 }, { title: 'id utilizator', width: 38 }],
      rows: data.members.map(function (m) { return [m.display_name, ROLE[m.role] || m.role, m.created_at, m.user_id]; })
        .concat((data.invites || []).map(function (i) { return [i.display_name, 'invitat, nu a intrat inca', i.created_at, null]; }))
    };

    var jurnal = {
      name: 'Jurnal',
      columns: [{ title: 'Cand', type: 'datetime', width: 16 }, { title: 'Cine', width: 14 }, { title: 'Tabel', width: 16 }, { title: 'Actiune', width: 13 },
        { title: 'id rand', width: 38 }, { title: 'Inainte', width: 50 }, { title: 'Dupa', width: 50 }, { title: 'id', type: 'int', width: 9 }],
      // invitatiile din jurnal ar avea adresa de e-mail: se scrie doar numele din invitatie
      rows: data.audit.map(function (l) {
        var clean = function (r) { if (!r || l.table_name !== 'wallet_invites') return r; var c = Object.assign({}, r); delete c.email; return c; };
        return [l.at, who(l.user_id), l.table_name, l.action, l.row_id, json(clean(l.old_row)), json(clean(l.new_row)), l.id];
      })
    };

    var worked = live.filter(function (d) { return d.kind === 'work'; });
    var totalMin = worked.reduce(function (t, d) { return t + d.minutes; }, 0);
    var cumulative = hist.length ? hist[hist.length - 1].cumulative : 0;
    var income = hist.reduce(function (t, m) { return t + (m.totals.hasRate ? m.totals.income : 0); }, 0);
    var deleted = data.days.filter(function (d) { return d.deleted_at; }).length;
    var despre = {
      name: 'Despre',
      columns: [{ title: 'Ce', width: 34 }, { title: 'Valoare', width: 70 }],
      rows: [
        ['Portofel de timp', meta.walletName],
        ['Moneda tarifului', cur],
        ['Exportat la', new Date(meta.exportedAt).toLocaleString('ro-RO')],
        ['Exportat de', meta.exportedBy || ''],
        ['Versiunea aplicatiei', meta.version || 'locala'],
        ['Zile pontate', String(worked.length)],
        ['Zile libere', String(live.filter(function (d) { return d.kind === 'off'; }).length)],
        ['Zile programate (nepontate)', String(live.filter(function (d) { return d.kind === 'plan'; }).length)],
        ['Pontaje sterse', String(deleted)],
        ['Zile nepontate', String(unmarked.length)],
        ['Timp pontat in total', P.formatDuration(totalMin)],
        ['Sold cumulat (suplimentar - lipsa)', cumulative ? P.signed(cumulative) : '0:00'],
        ['Venit realizat in total', hasRate ? income.toFixed(2) + ' ' + cur : 'fara tarif'],
        ['Linii in jurnal', String(data.audit.length)],
        ['Despre „Zile”', 'Un rand pe zi pontata sau libera. Norma, suplimentarul si lipsa sunt fata de configurarea in vigoare la data zilei; in weekend si de sarbatori legale norma este 0. Venitul zilei = timp x tarif, fara spor.'],
        ['Despre „Luni”', 'Un rand pe luna, de la prima zi pontata. Soldul = suplimentar - lipsa, in ore cu zecimale (poate fi negativ). Sporul (peste 100%) se plateste pe soldul pozitiv al lunii. Venitul asteptat = zilele lucratoare fara cele libere x norma x tarif.'],
        ['Despre „Zile nepontate”', 'Zilele lucratoare fara pontaj si fara „zi libera”, de la prima zi pontata pana in ziua dinaintea exportului.'],
        ['Despre durate', 'Timpul, norma, suplimentarul si lipsa sunt durate Excel (ore:minute); se pot aduna. Coloana „Ore (zecimal)” are acelasi timp ca numar (3:20 = 3,33).'],
        ['Despre stergeri', 'Pontajele sterse din aplicatie raman in fisier, cu data in coloana „Sters la”, fara calcule; totalurile nu le includ.'],
        ['Despre invitatii', data.invites ? 'In „Membri” apar si invitatiile in asteptare, doar cu numele. Adresele de e-mail nu sunt in fisier.'
          : 'Invitatiile le vede doar administratorul; in exportul facut de alt membru nu apar. Adresele de e-mail nu sunt in fisier.'],
        ['Despre id', 'Coloanele „id” sunt cheile din baza de date.']
      ]
    };
    return [despre, zile, luni, nepontate, configurari, membri, jurnal];
  }

  // Intoarce { blob, fileName, data }
  async function run(db, wallet, meta, onProgress) {
    meta = meta || {};
    var data = await collect(db, wallet.id, { isAdmin: meta.isAdmin, onProgress: onProgress });
    if (onProgress) onProgress('Scriu fisierul...');
    var info = { walletName: wallet.name, currency: wallet.base_currency, exportedAt: Date.now(), exportedBy: meta.exportedBy, version: meta.version };
    var blob = await B.xlsxWrite.build(sheets(data, info));
    return { blob: blob, fileName: B.exporter.fileName(wallet.name, info.exportedAt, 'pontaj'), data: data };
  }

  B.timeExport = { collect: collect, sheets: sheets, run: run };
})(window.Buget = window.Buget || {});
