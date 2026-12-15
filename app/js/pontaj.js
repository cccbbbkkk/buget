// Portofelul de timp (pontaj): timpul lucrat de o persoana la un loc de munca, cel mult un pontaj pe zi.
// Sus sunt calculele, fara baza de date (verificate in dev/selftest.html): durate, sarbatori legale, perioada de
// configurare a unei zile, suplimentar / lipsa, luna cu zilele nepontate. Jos este ecranul, deschis din portofel.js cand
// portofelul ales are kind = 'time'. Timpul se tine in minute (intregi).
(function (B) {
  'use strict';

  function pad(n) { return ('0' + n).slice(-2); }
  function iso(d) { return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()); }
  function toDate(s) { return new Date(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10))); }
  function addDays(s, n) { var d = toDate(s); d.setDate(d.getDate() + n); return iso(d); }

  // ---------------------------------------------------------------- durate si ore
  // „3:20”, „4”, „3h20”, „200m”, „3,5” (ore cu zecimale) -> minute; text invalid sau peste 24 de ore -> null
  function parseDuration(text) {
    var t = String(text === null || text === undefined ? '' : text).trim().toLowerCase().replace(/\s+/g, ''), m, v = null;
    if ((m = /^(\d{1,2}):([0-5]\d)$/.exec(t))) v = Number(m[1]) * 60 + Number(m[2]);
    else if ((m = /^(\d{1,2})h(?:([0-5]?\d)m?)?$/.exec(t))) v = Number(m[1]) * 60 + Number(m[2] || 0);
    else if ((m = /^(\d{1,4})m(?:in)?$/.exec(t))) v = Number(m[1]);
    else if ((m = /^(\d{1,2})(?:[.,](\d{1,2}))?$/.exec(t))) v = Math.round(parseFloat(m[1] + '.' + (m[2] || '0')) * 60);
    return v === null || v > 1440 ? null : v;
  }
  // 200 -> „3:20”; -40 -> „−0:40”
  function formatDuration(min) {
    var a = Math.abs(Math.round(min));
    return (min < 0 ? '−' : '') + Math.floor(a / 60) + ':' + pad(a % 60);
  }
  function signed(min) { return (min > 0 ? '+' : '') + formatDuration(min); }
  // „10:00:00” sau „10:00” -> 600; gol -> null
  function timeToMin(t) {
    var m = /^(\d{1,2}):(\d{2})/.exec(String(t || ''));
    return m ? Number(m[1]) * 60 + Number(m[2]) : null;
  }
  function minToTime(min) { var v = ((min % 1440) + 1440) % 1440; return pad(Math.floor(v / 60)) + ':' + pad(v % 60); }
  function hhmm(t) { var v = timeToMin(t); return v === null ? '' : minToTime(v); }

  // ---------------------------------------------------------------- sarbatori legale (Romania)
  // Pastele ortodox (algoritmul lui Meeus pentru calendarul iulian, plus 13 zile: valabil 1900-2099).
  function easter(year) {
    var a = year % 4, b = year % 7, c = year % 19, d = (19 * c + 15) % 30, e = (2 * a + 4 * b - d + 34) % 7;
    var month = Math.floor((d + e + 114) / 31), day = ((d + e + 114) % 31) + 1;
    var date = new Date(year, month - 1, day);
    date.setDate(date.getDate() + 13);
    return iso(date);
  }
  var FIXED = [['01-01', 'Anul Nou'], ['01-02', 'Anul Nou'], ['01-06', 'Boboteaza'], ['01-07', 'Sfantul Ioan'], ['01-24', 'Unirea Principatelor'],
    ['05-01', 'Ziua Muncii'], ['06-01', 'Ziua Copilului'], ['08-15', 'Adormirea Maicii Domnului'], ['11-30', 'Sfantul Andrei'],
    ['12-01', 'Ziua Nationala'], ['12-25', 'Craciunul'], ['12-26', 'Craciunul']];
  var holidayCache = {};
  // Lista de azi a sarbatorilor legale, aplicata oricarui an: { 'YYYY-MM-DD': nume }.
  function holidays(year) {
    if (holidayCache[year]) return holidayCache[year];
    var out = {}, e = easter(year);
    FIXED.forEach(function (f) { out[year + '-' + f[0]] = f[1]; });
    out[addDays(e, -2)] = 'Vinerea Mare';
    out[e] = 'Pastele'; out[addDays(e, 1)] = 'Pastele';
    out[addDays(e, 49)] = 'Rusaliile'; out[addDays(e, 50)] = 'Rusaliile';
    return (holidayCache[year] = out);
  }
  var DOW = ['du', 'lu', 'ma', 'mi', 'jo', 'vi', 'sa'];
  var DOW_LONG = ['duminica', 'luni', 'marti', 'miercuri', 'joi', 'vineri', 'sambata'];
  var MONTHS = ['ianuarie', 'februarie', 'martie', 'aprilie', 'mai', 'iunie', 'iulie', 'august', 'septembrie', 'octombrie', 'noiembrie', 'decembrie'];
  // Ce fel de zi este: weekendul si sarbatorile nu au norma (ce se ponteaza atunci e suplimentar).
  function dayInfo(date) {
    var dow = toDate(date).getDay(), weekend = dow === 0 || dow === 6;
    var holiday = holidays(Number(date.slice(0, 4)))[date] || null;
    return { dow: dow, weekend: weekend, holiday: holiday, working: !weekend && !holiday };
  }

  // ---------------------------------------------------------------- calcule
  // Perioada de configurare in care cade o zi: ultima care incepe pana la ea; zilele dinaintea primei merg pe prima.
  function settingsFor(settings, date) {
    var list = settings.slice().sort(function (a, b) { return a.valid_from < b.valid_from ? -1 : a.valid_from > b.valid_from ? 1 : 0; });
    var pick = list[0] || null;
    list.forEach(function (s) { if (s.valid_from <= date) pick = s; });
    return pick;
  }
  // Norma unei zile si diferenta fata de ea. O zi libera nu are nici norma, nici diferenta.
  function calcDay(entry, setting, info) {
    if (!entry || entry.kind === 'off') return { minutes: 0, norm: 0, diff: 0 };
    var norm = info.working && setting ? setting.day_minutes : 0;
    return { minutes: entry.minutes, norm: norm, diff: entry.minutes - norm };
  }
  function firstDate(days) {
    return days.reduce(function (min, d) { return !min || d.date < min ? d.date : min; }, null);
  }
  // Zilele lucratoare fara pontaj si fara „zi libera”, de la prima zi pontata pana ieri.
  function unmarkedDays(days, today) {
    var first = firstDate(days), have = {}, out = [];
    if (!first) return out;
    days.forEach(function (d) { have[d.date] = true; });
    for (var d = first; d < today; d = addDays(d, 1)) if (!have[d] && dayInfo(d).working) out.push(d);
    return out;
  }
  // Luna `ym` (YYYY-MM), zi cu zi: { rows: [{ date, info, entry, setting, calc, unmarked }], totals }.
  function monthView(days, settings, ym, today) {
    var by = {}, first = firstDate(days), rows = [];
    days.forEach(function (d) { by[d.date] = d; });
    var t = { worked: 0, norm: 0, extra: 0, missing: 0, balance: 0, workDays: 0, offDays: 0, unmarked: 0 };
    for (var d = ym + '-01'; d.slice(0, 7) === ym; d = addDays(d, 1)) {
      var info = dayInfo(d), entry = by[d] || null, setting = settingsFor(settings, d);
      var calc = entry ? calcDay(entry, setting, info) : null;
      var unmarked = !entry && info.working && !!first && d >= first && d < today;
      if (entry && entry.kind === 'work') {
        t.workDays++; t.worked += calc.minutes; t.norm += calc.norm;
        if (calc.diff > 0) t.extra += calc.diff; else t.missing -= calc.diff;
      } else if (entry) t.offDays++;
      if (unmarked) t.unmarked++;
      rows.push({ date: d, info: info, entry: entry, setting: setting, calc: calc, unmarked: unmarked });
    }
    t.balance = t.extra - t.missing;
    return { rows: rows, totals: t };
  }

  // Luna cu banii ei: totals primeste in plus hasRate, income (realizat, cu sporul), bonus (partea de spor), expected.
  // Venitul realizat = timpul pontat x tariful perioadei fiecarei zile. Sporul (peste 100%) se aplica pe luna, la soldul
  // pozitiv (suplimentar - lipsa), fiecare zi cu tariful si sporul perioadei ei. Venitul asteptat = zilele lucratoare ale
  // lunii (fara zilele libere si fara cele dinaintea primei zile pontate) x norma x tarif.
  function round2(v) { return Math.round(v * 100) / 100; }
  function monthStats(days, settings, ym, today) {
    var v = monthView(days, settings, ym, today), t = v.totals, first = firstDate(days);
    var income = 0, bonus = 0, expected = 0;
    t.hasRate = false;
    v.rows.forEach(function (r) {
      var s = r.setting, known = !!s && s.hourly_rate !== null && s.hourly_rate !== undefined, rate = known ? Number(s.hourly_rate) : 0;
      if (known) t.hasRate = true;
      if (r.entry && r.entry.kind === 'work') {
        income += r.calc.minutes * rate / 60;
        bonus += r.calc.diff * rate / 60 * (Number(s.overtime_percent || 100) - 100) / 100;
      }
      if (s && r.info.working && !(r.entry && r.entry.kind === 'off') && (!first || r.date >= first)) expected += s.day_minutes * rate / 60;
    });
    t.bonus = round2(Math.max(0, bonus));
    t.income = round2(income + Math.max(0, bonus));
    t.expected = round2(expected);
    return v;
  }
  // Toate lunile, de la prima zi pontata pana la luna curenta (sau ultima pontata), cu soldul cumulat.
  function history(days, settings, today) {
    var first = firstDate(days), last = days.reduce(function (max, d) { return d.date > max ? d.date : max; }, today);
    var ym = (first || today).slice(0, 7), end = last.slice(0, 7), out = [], cumulative = 0;
    while (ym <= end) {
      var t = monthStats(days, settings, ym, today).totals;
      cumulative += t.balance;
      out.push({ ym: ym, totals: t, cumulative: cumulative });
      var d = toDate(ym + '-01'); d.setMonth(d.getMonth() + 1); ym = iso(d).slice(0, 7);
    }
    return out;
  }

  var OFF_REASONS = [['leave', 'Concediu'], ['sick', 'Medical'], ['other', 'Alt motiv']];
  function reasonName(v) { var r = OFF_REASONS.filter(function (x) { return x[0] === v; })[0]; return r ? r[1].toLowerCase() : v || '-'; }

  // ---------------------------------------------------------------- ecranul
  // ctx: db, state, el, field, add, show, message, explain, today, parseAmount, uuid, nf2, refresh, reload,
  //      walletBar, passwordCard, membersCard, walletKey
  function screen(ctx) {
    var db = ctx.db, state = ctx.state, el = ctx.el, field = ctx.field, message = ctx.message, explain = ctx.explain;
    var p = {};
    // starea ecranului; se reface la fiecare schimbare de portofel
    function reset() { p = { days: [], settings: [], month: null, form: null, editingSetting: null, openSettings: false, showUnmarked: false, openMonths: false, chartsOpen: false }; }
    reset();

    function cur() { return state.wallet.base_currency || 'RON'; }
    function isAdmin() { return state.member && state.member.role === 'admin'; }
    function entryOn(date) { return p.days.filter(function (d) { return d.date === date; })[0] || null; }
    function userName(userId) {
      if (!userId) return null;
      var m = (state.members || []).filter(function (x) { return x.user_id === userId; })[0];
      return m ? m.display_name : 'un fost membru';
    }
    function dayText(d) { return d.slice(8) + '.' + d.slice(5, 7) + '.' + d.slice(0, 4); }
    function dayLabel(d) { return DOW_LONG[toDate(d).getDay()] + ', ' + dayText(d); }
    function kindOfDay(info) { return info.holiday ? info.holiday : info.weekend ? 'weekend' : null; }
    function interval(e) { return e.start_time || e.end_time ? (hhmm(e.start_time) || '?') + ' – ' + (hhmm(e.end_time) || '?') : ''; }
    function render() { ctx.show(view()); }
    function toTop(id) { var c = document.getElementById(id); if (c) c.scrollIntoView({ block: 'start' }); }
    async function rpc(fn, args, done, before) {
      if (state.busy) return false;
      state.busy = true; message('');
      try {
        var res = await db.rpc(fn, args);
        if (res.error) throw res.error;
        if (before) before();
        await ctx.refresh(done);
        return true;
      } catch (err) { message(explain(err), true); return false; } finally { state.busy = false; }
    }

    async function load() {
      var w = state.wallet.id;
      var r = await Promise.all([
        db.from('time_settings').select('id, valid_from, day_minutes, hourly_rate, overtime_percent, start_time').eq('wallet_id', w).order('valid_from'),
        db.from('time_days').select('id, date, kind, minutes, start_time, end_time, off_reason, note, created_by, created_at, updated_by, updated_at')
          .eq('wallet_id', w).is('deleted_at', null).order('date', { ascending: false }).limit(10000),
        db.from('wallet_members').select('user_id, display_name, role').eq('wallet_id', w).order('created_at'),
        // invitatiile in asteptare le vede doar administratorul
        db.from('wallet_invites').select('id, email, display_name, created_at').eq('wallet_id', w).is('accepted_at', null).order('created_at')
      ]);
      r.slice(0, 3).forEach(function (x) { if (x.error) throw x.error; });
      p.settings = r[0].data; p.days = r[1].data;
      state.members = r[2].data; state.invites = r[3].error ? null : r[3].data; // cardul „Membri” este cel din portofel.js
      if (p.editingSetting && p.editingSetting !== 'new' && !p.settings.some(function (s) { return s.id === p.editingSetting; })) p.editingSetting = null;
    }

    // ---------------------------------------------------------------- azi si formularul unei zile
    function dayStatus(e, calc) {
      if (e.kind === 'off') return 'zi libera (' + reasonName(e.off_reason) + ')';
      return 'pontat ' + formatDuration(e.minutes) + (interval(e) ? ', ' + interval(e) : '') +
        (calc.diff > 0 ? ' · suplimentar ' + signed(calc.diff) : calc.diff < 0 ? ' · lipsa ' + formatDuration(-calc.diff) : '');
    }
    function openForm(date, kind) { p.form = { date: date, kind: kind || null }; message(''); render(); toTop('azi'); }

    function formBlock() {
      var f = p.form, e = entryOn(f.date), s = settingsFor(p.settings, f.date), info = dayInfo(f.date);
      var kind = f.kind || (e ? e.kind : 'work'), isOff = kind === 'off', worked = e && e.kind === 'work';
      var norm = info.working ? s.day_minutes : 0;
      var startMin = timeToMin(s.start_time);
      var date = el('input', { type: 'date', required: true, value: f.date, onchange: function (ev) {
        if (/^\d{4}-\d{2}-\d{2}$/.test(ev.target.value)) { p.form = { date: ev.target.value, kind: null }; message(''); render(); }
      } });
      var time = el('input', { type: 'text', inputmode: 'text', required: !isOff, autocomplete: 'off', placeholder: 'ex. 4:00 sau 3:20',
        value: worked ? formatDuration(e.minutes) : formatDuration(s.day_minutes) });
      var from = el('input', { type: 'time', value: worked ? hhmm(e.start_time) : startMin === null ? null : minToTime(startMin) });
      var to = el('input', { type: 'time', value: worked ? hhmm(e.end_time) : startMin === null ? null : minToTime(startMin + s.day_minutes) });
      var reason = el('select', null, OFF_REASONS.map(function (r) { return el('option', { value: r[0], selected: e && e.off_reason === r[0] }, r[1]); }));
      var note = el('input', { type: 'text', maxlength: 300, placeholder: 'nota (optional)', value: e ? e.note : null });
      var status = el('p', { class: 'muted field wide', role: 'status' });
      var save = el('button', { type: 'submit', class: 'primary' }, e ? 'Salveaza corectura' : isOff ? 'Marcheaza ziua libera' : 'Ponteaza');

      function recompute() {
        if (isOff) { status.textContent = 'O zi libera nu are ore: nu apare la zile nepontate si nu schimba soldul de suplimentar.'; return; }
        var m = parseDuration(time.value);
        var kindText = kindOfDay(info);
        status.className = 'field wide ' + (m === null || m < 1 ? 'error' : 'muted');
        status.textContent = m === null || m < 1 ? 'Scrie timpul lucrat ca 4:00 sau 3:20 (cel mult 24:00).'
          : (kindText ? 'Zi fara norma (' + kindText + '): tot ce pontezi e suplimentar, ' + signed(m) + '.'
            : 'Timp ' + formatDuration(m) + ', norma zilei ' + formatDuration(norm) +
              (m > norm ? ': suplimentar ' + signed(m - norm) + '.' : m < norm ? ': lipsa ' + formatDuration(norm - m) + '.' : ': exact norma.'));
      }
      // intervalul este informativ; cand se schimba, timpul se recalculeaza (si ramane editabil de mana)
      function fromInterval() {
        var a = timeToMin(from.value), b = timeToMin(to.value);
        if (a !== null && b !== null && a !== b) time.value = formatDuration(((b - a) + 1440) % 1440);
        recompute();
      }
      from.addEventListener('change', fromInterval);
      to.addEventListener('change', fromInterval);
      time.addEventListener('input', recompute);

      var form = el('form', { class: 'form', onsubmit: async function (ev) {
        ev.preventDefault();
        var m = isOff ? 0 : parseDuration(time.value);
        if (!isOff && (m === null || m < 1)) return message('Timpul lucrat nu este valid. Exemple: 4:00, 3:20, 0:45.', true);
        var what = isOff ? 'zi libera (' + reasonName(reason.value) + ')' : formatDuration(m);
        await rpc('save_time_day', {
          p_wallet: state.wallet.id, p_id: e ? e.id : ctx.uuid(), p_date: f.date, p_kind: kind, p_minutes: m,
          p_start: isOff ? null : from.value || null, p_end: isOff ? null : to.value || null,
          p_off_reason: isOff ? reason.value : null, p_note: note.value.trim() || null
        }, (e ? 'Corectat: ' : 'Pontat: ') + dayLabel(f.date) + ', ' + what + '.', function () { p.form = null; });
      } },
        field('Ziua', date),
        isOff ? field('Motivul', reason) : field('Timp lucrat (ore:minute)', time),
        isOff ? null : field('De la', from), isOff ? null : field('Pana la', to),
        el('label', { class: 'field wide' }, el('span', null, 'Nota'), note),
        status,
        save,
        el('button', { type: 'button', onclick: function () { p.form = null; message(''); render(); } }, 'Renunta'),
        e ? el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge pontajul din ' + dayText(f.date), onclick: function () {
          if (!window.confirm('Stergi pontajul din ' + dayLabel(f.date) + '? Ramane in jurnal, iar ziua redevine nepontata.')) return;
          rpc('delete_time_day', { p_id: e.id }, 'Sters: pontajul din ' + dayLabel(f.date) + '.', function () { p.form = null; });
        } }, 'Sterge pontajul') : null);

      var switcher = el('div', { class: 'tabs', role: 'tablist', 'aria-label': 'Felul zilei' },
        [['work', 'Zi lucrata'], ['off', 'Zi libera']].map(function (k) {
          return el('button', { type: 'button', role: 'tab', 'aria-selected': k[0] === kind ? 'true' : 'false', onclick: function () { p.form = { date: f.date, kind: k[0] }; render(); } }, k[1]);
        }));
      recompute();
      var special = kindOfDay(info);
      return [
        el('h3', null, (e ? 'Corecteaza: ' : 'Ponteaza: ') + dayLabel(f.date) + (special ? ' · ' + special : '')),
        e ? el('p', { class: 'muted' }, 'Acum: ' + dayStatus(e, calcDay(e, s, info)) + '. Adaugat de ' + (userName(e.created_by) || '?') +
          (e.updated_by ? ', modificat ultima data de ' + userName(e.updated_by) : '') + '.') : null,
        switcher, form];
    }

    function todayCard() {
      var t = ctx.today(), s = settingsFor(p.settings, t);
      if (!s) {
        return el('section', { class: 'card', id: 'azi' }, el('h2', null, state.wallet.name),
          el('p', { class: 'note' }, 'Portofelul nu are nicio configurare (norma pe zi). Adauga una din cardul „Configurare”.'));
      }
      var info = dayInfo(t), e = entryOn(t), special = kindOfDay(info);
      var endMin = timeToMin(s.start_time) === null ? null : timeToMin(s.start_time) + s.day_minutes;
      var quick = el('button', { type: 'button', class: info.working ? 'primary' : null, onclick: function () {
        rpc('save_time_day', { p_wallet: state.wallet.id, p_id: ctx.uuid(), p_date: t, p_kind: 'work', p_minutes: s.day_minutes,
          p_start: hhmm(s.start_time) || null, p_end: endMin === null ? null : minToTime(endMin), p_off_reason: null, p_note: null },
        'Pontat: ' + dayLabel(t) + ', ' + formatDuration(s.day_minutes) + '.', function () { p.form = null; });
      } }, 'Ponteaza ' + formatDuration(s.day_minutes));
      return el('section', { class: 'card', id: 'azi' },
        el('h2', null, state.wallet.name),
        el('p', { class: 'muted' }, 'Pontaj · norma ' + formatDuration(s.day_minutes) + ' pe zi' +
          (s.hourly_rate !== null && s.hourly_rate !== undefined ? ' · ' + ctx.nf2.format(Number(s.hourly_rate)) + ' ' + cur() + ' pe ora' : '')),
        el('p', null, el('strong', null, 'Azi, ' + dayLabel(t)), special ? ' · ' + special : '', ': ',
          e ? dayStatus(e, calcDay(e, s, info)) + '.' : special ? 'nepontat (zi fara norma: ce pontezi e suplimentar).' : 'nepontat inca.'),
        p.form ? formBlock() : el('div', { class: 'row' },
          e ? el('button', { type: 'button', onclick: function () { openForm(t); } }, 'Corecteaza ziua de azi') : quick,
          el('button', { type: 'button', onclick: function () { openForm(e ? addDays(t, -1) : t); } }, e ? 'Alta zi' : 'Alta zi / alte ore'),
          e ? null : el('button', { type: 'button', onclick: function () { openForm(t, 'off'); } }, 'Zi libera')));
    }

    // ---------------------------------------------------------------- luna, zi cu zi
    function monthCard() {
      var t = ctx.today(), ym = p.month || t.slice(0, 7);
      var v = monthView(p.days, p.settings, ym, t), tot = v.totals;
      var shift = function (n) { var d = toDate(ym + '-01'); d.setMonth(d.getMonth() + n); p.month = iso(d).slice(0, 7); render(); toTop('luna'); };
      var title = MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4);
      var rows = v.rows.map(function (r) {
        var e = r.entry, special = kindOfDay(r.info), label = dayText(r.date);
        var cls = (r.info.working ? '' : 'free') + (r.date === t ? ' today' : '');
        return el('tr', { class: cls.trim() || null },
          el('td', null, DOW[r.info.dow] + ' ' + r.date.slice(8), special ? el('div', { class: 'muted' }, special) : null),
          el('td', { class: 'n' }, e ? (e.kind === 'off' ? el('span', { class: 'muted' }, 'liber') : formatDuration(e.minutes))
            : r.unmarked ? el('span', { class: 'chip neg' }, 'nepontat') : ''),
          el('td', { class: 'n' + (e && r.calc.diff < 0 ? ' neg' : '') }, e && e.kind === 'work' && r.calc.diff ? signed(r.calc.diff) : ''),
          el('td', null, e ? [e.kind === 'off' ? reasonName(e.off_reason) : interval(e), e.note ? el('div', { class: 'muted' }, e.note) : null] : ''),
          el('td', { class: 'actions' },
            el('button', { type: 'button', 'aria-label': (e ? 'Corecteaza: ' : 'Ponteaza: ') + label, onclick: function () { openForm(r.date); } }, e ? 'Modifica' : 'Ponteaza'),
            e ? el('button', { type: 'button', 'aria-label': 'Istoric: ' + label, onclick: function () {
              B.jurnal.focus(state.wallet.id, { id: e.id, key: 'id', label: 'pontajul din ' + label });
              message(''); render(); toTop('jurnal');
            } }, 'Istoric') : null));
      });
      return el('section', { class: 'card', id: 'luna' },
        el('h2', null, 'Luna: ' + title),
        el('div', { class: 'row' },
          el('button', { type: 'button', 'aria-label': 'Luna anterioara', onclick: function () { shift(-1); } }, '‹ Inapoi'),
          el('button', { type: 'button', 'aria-label': 'Luna urmatoare', onclick: function () { shift(1); } }, 'Inainte ›'),
          ym !== t.slice(0, 7) ? el('button', { type: 'button', onclick: function () { p.month = null; render(); toTop('luna'); } }, 'Luna curenta') : null),
        el('div', { class: 'scroll' }, el('table', { class: 'zile' },
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'Ziua'), el('th', { scope: 'col', class: 'n' }, 'Timp'),
            el('th', { scope: 'col', class: 'n' }, '+ / −'), el('th', { scope: 'col' }, 'Interval, nota'), el('th', { scope: 'col' }, ''))),
          el('tbody', null, rows),
          el('tfoot', null, el('tr', null, el('td', null, 'Total'), el('td', { class: 'n' }, formatDuration(tot.worked)),
            el('td', { class: 'n' + (tot.balance < 0 ? ' neg' : '') }, tot.balance ? signed(tot.balance) : '0:00'), el('td', null, ''), el('td', null, ''))))),
        el('p', { class: 'muted' }, tot.workDays + (tot.workDays === 1 ? ' zi pontata' : ' zile pontate') + ' · ' + tot.offDays + ' libere · ' +
          tot.unmarked + ' nepontate · suplimentar ' + formatDuration(tot.extra) + ' · lipsa ' + formatDuration(tot.missing) +
          '. Coloana „+ / −” este diferenta fata de norma zilei; in weekend si de sarbatori norma este 0.'));
    }

    // ---------------------------------------------------------------- situatia (luna curenta si soldul cumulat)
    function monthName(ym) { return MONTHS[Number(ym.slice(5, 7)) - 1] + ' ' + ym.slice(0, 4); }
    function monthShort(ym) { return MONTHS[Number(ym.slice(5, 7)) - 1].slice(0, 3) + ' ' + ym.slice(2, 4); }
    function lei(v) { return ctx.nf2.format(v) + ' ' + cur(); }
    function summaryCard() {
      var t = ctx.today(), h = history(p.days, p.settings, t), first = firstDate(p.days);
      var now = h.filter(function (m) { return m.ym === t.slice(0, 7); })[0] || { totals: monthStats(p.days, p.settings, t.slice(0, 7), t).totals };
      var m = now.totals, cumulative = h.length ? h[h.length - 1].cumulative : 0, un = unmarkedDays(p.days, t);
      var tile = function (k, v, s) { return el('div', { class: 'tile' }, el('div', { class: 'k' }, k), el('div', { class: 'v' }, v), s ? el('div', { class: 's' }, s) : null); };
      return el('section', { class: 'card', id: 'situatia' },
        el('h2', null, 'Situatia: ' + monthName(t.slice(0, 7))),
        el('div', { class: 'tiles' },
          tile('Pontat luna aceasta', formatDuration(m.worked), m.workDays + (m.workDays === 1 ? ' zi' : ' zile') + ' · norma lor ' + formatDuration(m.norm)),
          tile('Soldul lunii', m.balance ? signed(m.balance) : '0:00', 'suplimentar ' + formatDuration(m.extra) + ' · lipsa ' + formatDuration(m.missing)),
          tile('Sold cumulat', cumulative ? signed(cumulative) : '0:00', first ? 'de la ' + dayText(first) : 'nicio zi pontata inca'),
          tile('Zile nepontate', String(un.length), un.length ? el('button', { type: 'button', 'aria-expanded': p.showUnmarked ? 'true' : 'false',
            onclick: function () { p.showUnmarked = !p.showUnmarked; render(); } }, p.showUnmarked ? 'Ascunde lista' : 'Arata-le') : 'esti la zi'),
          m.hasRate ? tile('Venit luna aceasta (' + cur() + ')', ctx.nf2.format(m.income), 'asteptat pe toata luna: ' + lei(m.expected) + (m.bonus ? ' · din care spor ' + lei(m.bonus) : '')) : null),
        p.showUnmarked && un.length ? el('div', { id: 'nepontate' },
          el('p', { class: 'muted' }, 'Zile lucratoare fara pontaj si fara „zi libera”, de la prima zi pontata pana ieri. Atinge o zi ca sa o pontezi sau sa o marchezi libera.'),
          el('div', { class: 'chips' }, un.slice().reverse().slice(0, 120).map(function (d) {
            return el('button', { type: 'button', class: 'chip toggle', 'aria-label': 'Ponteaza: ' + dayText(d), onclick: function () { openForm(d); } }, DOW[toDate(d).getDay()] + ' ' + dayText(d));
          })),
          un.length > 120 ? el('p', { class: 'muted' }, 'Sunt aratate cele mai noi 120 din ' + un.length + '.') : null) : null);
    }

    // ---------------------------------------------------------------- pe luni
    function monthsCard() {
      var h = history(p.days, p.settings, ctx.today()).slice().reverse();
      var money = h.some(function (m) { return m.totals.hasRate; });
      var th = function (text, num) { return el('th', { scope: 'col', class: num ? 'n' : null }, text); };
      var bal = function (v) { return el('td', { class: 'n' + (v < 0 ? ' neg' : '') }, v ? signed(v) : '0:00'); };
      return el('section', { class: 'card', id: 'pe-luni' }, el('details', { open: p.openMonths || null, ontoggle: function (ev) { p.openMonths = ev.target.open; } },
        el('summary', null, el('strong', null, 'Pe luni'), ' (' + h.length + ')'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, th('Luna'), th('Pontate', 1), th('Libere', 1), th('Nepontate', 1), th('Timp', 1), th('Norma', 1), th('Suplimentar', 1), th('Lipsa', 1),
            th('Soldul lunii', 1), th('Sold cumulat', 1), money ? th('Venit (' + cur() + ')', 1) : null, money ? th('Asteptat', 1) : null)),
          el('tbody', null, h.map(function (m) {
            var t = m.totals, n = function (v) { return el('td', { class: 'n' }, v); };
            return el('tr', null,
              el('td', null, el('button', { type: 'button', 'aria-label': 'Arata luna ' + monthName(m.ym), onclick: function () { p.month = m.ym; render(); toTop('luna'); } }, monthName(m.ym))),
              n(t.workDays), n(t.offDays), n(t.unmarked), n(formatDuration(t.worked)), n(formatDuration(t.norm)), n(formatDuration(t.extra)), n(formatDuration(t.missing)),
              bal(t.balance), bal(m.cumulative), money ? n(t.hasRate ? ctx.nf2.format(t.income) : '-') : null, money ? n(t.hasRate ? ctx.nf2.format(t.expected) : '-') : null);
          })))),
        el('p', { class: 'muted' }, 'Norma este a zilelor pontate. Soldul = suplimentar − lipsa; zilele nepontate nu intra in sold. ' +
          (money ? 'Venitul = timpul pontat x tariful perioadei (plus sporul, daca e peste 100%); cel asteptat = zilele lucratoare ale lunii, fara cele libere, x norma x tarif.' : ''))));
    }

    // ---------------------------------------------------------------- grafice
    function chartsCard() {
      var C = B.charts;
      if (!C) return null;
      if (!p.days.length) {
        return el('section', { class: 'card', id: 'grafice' }, el('h2', null, 'Grafice'), el('p', { class: 'muted' }, 'Graficele apar dupa prima zi pontata.'));
      }
      var t = ctx.today(), ym = p.month || t.slice(0, 7), h = history(p.days, p.settings, t);
      var hours = function (min) { return Math.round(min / 60 * 100) / 100; };
      var asTime = function (v) { return formatDuration(Math.round(v * 60)); };
      var asBalance = function (v) { return v ? signed(Math.round(v * 60)) : '0:00'; };
      var legendTime = [{ name: 'Pana la norma', color: C.COLORS[0] }, { name: 'Suplimentar', color: C.COLORS[1] }];
      var parts = [];

      // 1. timpul pe zile, in luna aratata mai sus
      var rows = monthStats(p.days, p.settings, ym, t).rows, worked = rows.filter(function (r) { return r.entry && r.entry.kind === 'work'; });
      parts.push(el('div', null, el('h3', null, 'Timpul pe zile: ' + monthName(ym)),
        worked.length ? [C.legend(legendTime),
          C.columns({ title: 'Timpul pontat pe zile, ' + monthName(ym), labels: rows.map(function (r) { return r.date.slice(8); }), mode: 'stacked', unit: 'ore', format: asTime,
            tipTitle: function (i) { return DOW[rows[i].info.dow] + ' ' + dayText(rows[i].date); },
            series: [{ name: 'Pana la norma', color: C.COLORS[0], values: rows.map(function (r) { return r.entry && r.entry.kind === 'work' ? hours(Math.min(r.calc.minutes, r.calc.norm)) : 0; }) },
              { name: 'Suplimentar', color: C.COLORS[1], values: rows.map(function (r) { return r.entry && r.entry.kind === 'work' ? hours(Math.max(0, r.calc.diff)) : 0; }) }] }),
          C.tableView(['Ziua', 'Timp', 'Norma', '+ / −'], worked.map(function (r) {
            return [DOW[r.info.dow] + ' ' + dayText(r.date), formatDuration(r.calc.minutes), formatDuration(r.calc.norm), r.calc.diff ? signed(r.calc.diff) : '0:00'];
          }))] : el('p', { class: 'muted' }, 'Nicio zi pontata in aceasta luna. Luna se alege din cardul „Luna” sau din „Pe luni”.')));

      // 2. timpul pe luni
      parts.push(el('div', null, el('h3', null, 'Timpul pe luni'), C.legend(legendTime),
        C.columns({ title: 'Timpul pontat pe luni', labels: h.map(function (m) { return monthShort(m.ym); }), mode: 'stacked', unit: 'ore', format: asTime,
          tipTitle: function (i) { return monthName(h[i].ym); },
          series: [{ name: 'Pana la norma', color: C.COLORS[0], values: h.map(function (m) { return hours(m.totals.worked - m.totals.extra); }) },
            { name: 'Suplimentar', color: C.COLORS[1], values: h.map(function (m) { return hours(m.totals.extra); }) }] }),
        C.tableView(['Luna', 'Timp', 'Din care suplimentar', 'Lipsa'], h.map(function (m) {
          return [monthName(m.ym), formatDuration(m.totals.worked), formatDuration(m.totals.extra), formatDuration(m.totals.missing)];
        }))));

      // 3. soldul cumulat (suplimentar - lipsa), la sfarsitul fiecarei luni
      parts.push(el('div', null, el('h3', null, 'Soldul cumulat de suplimentar'),
        C.lines({ title: 'Soldul cumulat, la sfarsitul fiecarei luni', labels: h.map(function (m) { return monthShort(m.ym); }), unit: 'ore', format: asBalance,
          tipTitle: function (i) { return monthName(h[i].ym); },
          series: [{ name: 'Sold cumulat', color: C.COLORS[0], values: h.map(function (m) { return hours(m.cumulative); }) }] }),
        C.tableView(['Luna', 'Soldul lunii', 'Sold cumulat'], h.map(function (m) {
          return [monthName(m.ym), m.totals.balance ? signed(m.totals.balance) : '0:00', m.cumulative ? signed(m.cumulative) : '0:00'];
        }))));

      // 4. venitul pe luni, doar cand exista tarif
      if (h.some(function (m) { return m.totals.hasRate; })) {
        var legendMoney = [{ name: 'Realizat', color: C.COLORS[0] }, { name: 'Asteptat', color: C.COLORS[1] }];
        parts.push(el('div', null, el('h3', null, 'Venitul pe luni: realizat si asteptat'), C.legend(legendMoney),
          C.columns({ title: 'Venitul pe luni', labels: h.map(function (m) { return monthShort(m.ym); }), mode: 'grouped', unit: cur(),
            tipTitle: function (i) { return monthName(h[i].ym); },
            series: [{ name: 'Realizat', color: C.COLORS[0], values: h.map(function (m) { return m.totals.income; }) },
              { name: 'Asteptat', color: C.COLORS[1], values: h.map(function (m) { return m.totals.expected; }) }] }),
          C.tableView(['Luna', 'Realizat', 'Asteptat', 'Diferenta'], h.map(function (m) {
            var d = round2(m.totals.income - m.totals.expected);
            return [monthName(m.ym), ctx.nf2.format(m.totals.income), ctx.nf2.format(m.totals.expected), (d > 0 ? '+' : '') + ctx.nf2.format(d)];
          }))));
      }

      return el('section', { class: 'card', id: 'grafice' }, el('details', { open: p.chartsOpen || null, ontoggle: function (ev) { p.chartsOpen = ev.target.open; } },
        el('summary', null, el('strong', null, 'Grafice')),
        el('p', { class: 'muted' }, 'Primul grafic arata luna aleasa in cardul „Luna”. Sumele din graficul de venit sunt rotunjite la leu; tabelele au valorile exacte.'),
        parts));
    }

    // ---------------------------------------------------------------- configurarea (perioade)
    function settingsCard() {
      var admin = isAdmin(), list = p.settings, u = cur();
      var rate = function (s) { return s.hourly_rate === null || s.hourly_rate === undefined ? '-' : ctx.nf2.format(Number(s.hourly_rate)) + ' ' + u; };
      var editing = p.editingSetting === 'new' ? null : list.filter(function (s) { return s.id === p.editingSetting; })[0] || null;
      var formNode = null;
      if (admin && p.editingSetting) {
        var last = list[list.length - 1] || {};
        var base = editing || last;
        var from = el('input', { type: 'date', required: true, value: editing ? editing.valid_from : ctx.today() });
        var normInput = el('input', { type: 'text', required: true, autocomplete: 'off', placeholder: 'ex. 4:00', value: base.day_minutes ? formatDuration(base.day_minutes) : '4:00' });
        var rateInput = el('input', { type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: 'optional',
          value: base.hourly_rate === null || base.hourly_rate === undefined ? null : Number(base.hourly_rate).toFixed(2).replace('.', ',') });
        var percent = el('input', { type: 'text', inputmode: 'decimal', required: true, autocomplete: 'off', value: String(Number(base.overtime_percent || 100)).replace('.', ',') });
        var start = el('input', { type: 'time', value: hhmm(base.start_time) || null });
        formNode = el('form', { class: 'form boxed', onsubmit: function (ev) {
          ev.preventDefault();
          var m = parseDuration(normInput.value);
          if (m === null || m < 1) return message('Norma pe zi nu este valida. Exemple: 4:00, 8:00, 6:30.', true);
          var r = rateInput.value.trim() ? ctx.parseAmount(rateInput.value) : null;
          if (rateInput.value.trim() && (r === null || r < 0)) return message('Tariful pe ora nu este valid. Exemplu: 50,00', true);
          var pc = ctx.parseAmount(percent.value);
          if (pc === null || pc < 100 || pc > 1000) return message('Sporul trebuie sa fie intre 100 si 1000 (100 = acelasi tarif).', true);
          rpc('save_time_settings', { p_wallet: state.wallet.id, p_id: editing ? editing.id : null, p_valid_from: from.value, p_day_minutes: m,
            p_hourly_rate: r, p_overtime_percent: pc, p_start_time: start.value || null },
          (editing ? 'Configurarea de la ' : 'Configurare noua de la ') + dayText(from.value) + ': norma ' + formatDuration(m) + '.', function () { p.editingSetting = null; });
        } },
          field('Valabila de la', from), field('Norma pe zi (ore:minute)', normInput), field('Tarif pe ora (' + u + ')', rateInput),
          field('Spor la suplimentare (%)', percent), field('Intervalul incepe la', start),
          el('button', { type: 'submit', class: 'primary' }, editing ? 'Salveaza configurarea' : 'Adauga perioada'),
          el('button', { type: 'button', onclick: function () { p.editingSetting = null; message(''); render(); } }, 'Renunta'));
      }
      return el('section', { class: 'card', id: 'configurare' }, el('details', { open: p.openSettings || null, ontoggle: function (ev) { p.openSettings = ev.target.open; } },
        el('summary', null, el('strong', null, 'Configurare'), ' (norma, tarif)'),
        el('p', { class: 'muted' }, 'Fiecare zi se calculeaza cu perioada in care cade data ei. Cand se schimba norma sau tariful, adauga o perioada noua ' +
          '„de la data”: zilele dinainte raman pe cea veche. Corectarea unei perioade schimba calculul tuturor zilelor din ea.'),
        el('div', { class: 'scroll' }, el('table', null,
          el('thead', null, el('tr', null, el('th', { scope: 'col' }, 'De la'), el('th', { scope: 'col', class: 'n' }, 'Norma pe zi'), el('th', { scope: 'col', class: 'n' }, 'Tarif pe ora'),
            el('th', { scope: 'col', class: 'n' }, 'Spor'), el('th', { scope: 'col' }, 'Interval'), el('th', { scope: 'col' }, ''))),
          el('tbody', null, list.map(function (s, i) {
            var a = timeToMin(s.start_time), label = dayText(s.valid_from);
            return el('tr', null,
              el('td', null, label, i === 0 ? el('div', { class: 'muted' }, 'si zilele dinainte') : null),
              el('td', { class: 'n' }, formatDuration(s.day_minutes)), el('td', { class: 'n' }, rate(s)),
              el('td', { class: 'n' }, String(Number(s.overtime_percent)).replace('.', ',') + '%'),
              el('td', null, a === null ? '-' : minToTime(a) + ' – ' + minToTime(a + s.day_minutes)),
              el('td', { class: 'actions' }, admin ? [
                el('button', { type: 'button', 'aria-label': 'Modifica configurarea de la ' + label, onclick: function () { p.editingSetting = s.id; p.openSettings = true; message(''); render(); } }, 'Modifica'),
                list.length > 1 ? el('button', { type: 'button', class: 'danger', 'aria-label': 'Sterge configurarea de la ' + label, onclick: function () {
                  if (!window.confirm('Stergi configurarea de la ' + label + '? Zilele din ea se vor calcula cu perioada dinainte.')) return;
                  rpc('delete_time_settings', { p_id: s.id }, 'Sters: configurarea de la ' + label + '.', function () { p.editingSetting = null; });
                } }, 'Sterge') : null] : null));
          })))),
        admin ? (formNode || el('p', null, el('button', { type: 'button', onclick: function () { p.editingSetting = 'new'; p.openSettings = true; message(''); render(); } }, '+ Perioada noua')))
          : el('p', { class: 'muted' }, 'Doar administratorul portofelului schimba configurarea.')));
    }

    // ---------------------------------------------------------------- export in xlsx (orice membru)
    function exportCard() {
      if (!B.timeExport) return null;
      var status = el('p', { class: 'muted', role: 'status' });
      async function doExport(ev) {
        if (state.busy) return;
        var button = ev.target;
        state.busy = true; button.disabled = true; message('');
        try {
          var v = B.version;
          var res = await B.timeExport.run(db, state.wallet, {
            isAdmin: isAdmin(),
            exportedBy: state.member ? state.member.display_name : '',
            version: v ? v.short + ' (' + v.message + ')' : null
          }, function (text) { status.textContent = text; });
          var url = URL.createObjectURL(res.blob);
          var a = el('a', { href: url, download: res.fileName });
          document.body.appendChild(a); a.click(); a.remove();
          setTimeout(function () { URL.revokeObjectURL(url); }, 60000);
          var d = res.data, gone = d.days.filter(function (x) { return x.deleted_at; }).length;
          status.textContent = 'Am descarcat „' + res.fileName + '”: ' + d.days.length + ' zile' + (gone ? ' (din care ' + gone + ' sterse)' : '') + ', ' +
            d.settings.length + (d.settings.length === 1 ? ' configurare, ' : ' configurari, ') + d.audit.length + ' linii de jurnal.';
        } catch (err) {
          status.textContent = '';
          message('Exportul nu a reusit: ' + explain(err), true);
        } finally { state.busy = false; button.disabled = false; }
      }
      return el('section', { class: 'card', id: 'export' }, el('details', null,
        el('summary', null, el('strong', null, 'Export in xlsx')),
        el('p', { class: 'muted' }, 'Descarca tot pontajul intr-un fisier Excel: zilele (cu norma, suplimentarul, lipsa si venitul fiecareia), lunile cu soldul cumulat, ' +
          'zilele nepontate, configurarile, membrii si jurnalul. Intra si pontajele sterse (marcate „Sters la”). Adresele de e-mail nu intra in fisier.'),
        el('p', null, el('button', { type: 'button', class: 'primary', onclick: doExport }, 'Descarca pontajul (.xlsx)')),
        status));
    }

    // ---------------------------------------------------------------- jurnal (js/jurnal.js), acelasi in orice fel de portofel
    function journalCard() {
      if (!B.jurnal) return null;
      return B.jurnal.card({ db: db, el: el, walletId: state.wallet.id, place: 'portofel', lookup: function () {
        var users = {};
        (state.members || []).forEach(function (m) { users[m.user_id] = m.display_name; });
        return { users: users, currency: cur() };
      } });
    }

    function dangerCard() {
      if (!isAdmin()) return null;
      return el('section', { class: 'card', id: 'sterge-portofel' }, el('details', null,
        el('summary', null, el('strong', null, 'Sterge portofelul de timp')),
        el('p', { class: 'muted' }, 'Sterge definitiv portofelul, cu toate zilele pontate si configurarile lui, pentru toti membrii. Jurnalul ramane in baza.'),
        el('button', { type: 'button', class: 'danger', onclick: async function () {
          var typed = window.prompt('Scrie numele portofelului („' + state.wallet.name + '”) ca sa confirmi stergerea:');
          if (typed === null) return;
          if (typed.trim() !== state.wallet.name) return message('Numele nu se potriveste; portofelul nu a fost sters.', true);
          if (state.busy) return;
          state.busy = true; message('');
          try {
            var res = await db.rpc('delete_time_wallet', { p_wallet: state.wallet.id });
            if (res.error) throw res.error;
            try { window.localStorage.removeItem(ctx.walletKey); } catch (e) { /* fara stocare locala */ }
            var gone = state.wallet.name;
            reset();
            await ctx.reload();
            message('Portofelul „' + gone + '” a fost sters.');
          } catch (err) { message(explain(err), true); } finally { state.busy = false; }
        } }, 'Sterge portofelul definitiv')));
    }

    function view() {
      return [ctx.walletBar(), state.showPassword ? ctx.passwordCard() : null, todayCard(), summaryCard(), monthCard(), monthsCard(), chartsCard(), settingsCard(), ctx.membersCard(), exportCard(), journalCard(), dangerCard()];
    }

    return { load: load, view: view, reset: reset };
  }

  B.pontaj = { parseDuration: parseDuration, formatDuration: formatDuration, signed: signed, timeToMin: timeToMin, minToTime: minToTime, hhmm: hhmm,
    easter: easter, holidays: holidays, dayInfo: dayInfo, settingsFor: settingsFor, calcDay: calcDay, unmarkedDays: unmarkedDays, monthView: monthView, monthStats: monthStats, history: history,
    addDays: addDays, reasonName: reasonName, DOW_LONG: DOW_LONG, MONTHS: MONTHS, OFF_REASONS: OFF_REASONS, screen: screen };
})(window.Buget = window.Buget || {});
