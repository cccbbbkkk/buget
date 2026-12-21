// Exportul complet al unui portofel intr-un fisier .xlsx (backup / mutare pe alta infrastructura).
// Cate o foaie pe tabel, cu toate randurile (si cele sterse logic, marcate in coloana „Sters la”), numele in clar si,
// la sfarsitul fiecarei foi, id-urile din baza, ca datele sa poata fi refacute oriunde.
(function (B) {
  'use strict';

  var PAGE = 1000;
  var KIND = { expense: 'Cheltuiala', income: 'Venit', transfer: 'Transfer' };
  var ACCOUNT_TYPE = { current: 'Cont curent', cash: 'Numerar', credit_card: 'Card de credit', meal_vouchers: 'Bonuri de masa',
    savings: 'Economii', deposit: 'Depozit', fx_cash: 'Valuta numerar', crypto: 'Crypto', other: 'Altul' };
  var SNAPSHOT = { account: 'Sold rand de cont', eur_rate: 'Curs EUR', cash_eur: 'Numerar in EUR', saved_eur: 'Economii in EUR',
    net_worth_eur: 'Avere totala in EUR', expected_total: 'Ar trebui sa fie', remaining_total: 'Ar ramane', actual_total: 'Sunt' };
  var SOURCE = { manual: 'manual', import: 'import', migration: 'migrare', auto: 'automat', bank: 'extras bancar' };
  var ROLE = { admin: 'administrator', member: 'membru' };

  // Citeste toate randurile unui tabel, in pagini (serverul da cel mult 1000 de randuri pe cerere).
  async function all(make, what, onPage, size) {
    var out = [];
    size = size || PAGE;
    for (var from = 0; ; from += size) {
      var res = await make().range(from, from + size - 1);
      if (res.error) throw new Error(what + ': ' + res.error.message);
      out = out.concat(res.data);
      if (onPage) onPage(what, out.length);
      if (res.data.length < size) return out;
    }
  }

  // Citeste tot portofelul. onProgress(text) primeste ce se citeste acum; pageSize doar pentru teste.
  async function collect(db, walletId, onProgress, pageSize) {
    var tell = function (what, n) { if (onProgress) onProgress('Citesc ' + what + ': ' + n + ' randuri...'); };
    var w = walletId, data = {};
    data.members = await all(function () { return db.from('wallet_members').select('user_id, display_name, role, created_at').eq('wallet_id', w).order('created_at').order('user_id'); }, 'membrii', tell, pageSize);
    data.accounts = await all(function () { return db.from('accounts').select('*').eq('wallet_id', w).order('sort_order').order('name').order('id'); }, 'conturile', tell, pageSize);
    data.balances = await all(function () { return db.from('account_balances').select('account_id, balance').eq('wallet_id', w).order('account_id'); }, 'soldurile', tell, pageSize);
    data.categories = await all(function () { return db.from('categories').select('*').eq('wallet_id', w).order('kind').order('sort_order').order('id'); }, 'categoriile', tell, pageSize);
    data.tags = await all(function () { return db.from('tags').select('*').eq('wallet_id', w).order('name').order('id'); }, 'etichetele', tell, pageSize);
    data.transactions = await all(function () { return db.from('transactions').select('*').eq('wallet_id', w).order('date').order('created_at').order('id'); }, 'miscarile', tell, pageSize);
    data.transactionTags = await all(function () { return db.from('transaction_tags').select('transaction_id, tag_id').eq('wallet_id', w).order('transaction_id').order('tag_id'); }, 'etichetele miscarilor', tell, pageSize);
    data.snapshots = await all(function () { return db.from('balance_snapshots').select('*').eq('wallet_id', w).order('month').order('sort_order').order('id'); }, 'constatarile lunare', tell, pageSize);
    data.audit = await all(function () { return db.from('audit_log').select('*').eq('wallet_id', w).order('id'); }, 'jurnalul', tell, pageSize);
    return data;
  }

  function yesNo(v) { return v ? 'Da' : 'Nu'; }
  function json(v) { return v === null || v === undefined ? '' : JSON.stringify(v); }

  // data (din collect) + meta { walletName, exportedAt, exportedBy, version } -> foile fisierului
  function sheets(data, meta) {
    var byId = function (list) { var m = {}; list.forEach(function (x) { m[x.id] = x; }); return m; };
    var acc = byId(data.accounts), cat = byId(data.categories), tag = byId(data.tags);
    var who = {};
    data.members.forEach(function (m) { who[m.user_id] = m.display_name; });
    var person = function (id) { return id ? who[id] || 'fost membru' : ''; };
    var accName = function (id) { return id ? (acc[id] ? acc[id].name : '?') : ''; };
    var balance = {};
    data.balances.forEach(function (b) { balance[b.account_id] = b.balance; });
    var tagsOf = {}, tagUse = {};
    data.transactionTags.forEach(function (t) {
      (tagsOf[t.transaction_id] = tagsOf[t.transaction_id] || []).push(tag[t.tag_id] ? tag[t.tag_id].name : '?');
      tagUse[t.tag_id] = (tagUse[t.tag_id] || 0) + 1;
    });
    var live = function (list) { return list.filter(function (x) { return !x.deleted_at; }).length; };

    var miscari = {
      name: 'Miscari',
      columns: [
        { title: 'Data', type: 'date', width: 11 }, { title: 'Fel', width: 11 }, { title: 'Suma', type: 'num', width: 12 },
        { title: 'Bacsis', type: 'num', width: 9 }, { title: 'Total', type: 'num', width: 12 }, { title: 'Moneda', width: 8 },
        { title: 'Cont', width: 22 }, { title: 'In contul', width: 22 }, { title: 'Suma in destinatie', type: 'num', width: 12 },
        { title: 'Categorie', width: 20 }, { title: 'Comerciant', width: 22 }, { title: 'Nota', width: 34 }, { title: 'Etichete', width: 22 },
        { title: 'Sursa', width: 9 }, { title: 'Celula din foaie', width: 16 }, { title: 'Adaugat de', width: 14 },
        { title: 'Adaugat la', type: 'datetime', width: 16 }, { title: 'Modificat la', type: 'datetime', width: 16 }, { title: 'Sters la', type: 'datetime', width: 16 },
        { title: 'id', width: 38 }, { title: 'id cont', width: 38 }, { title: 'id cont destinatie', width: 38 }, { title: 'id categorie', width: 38 }
      ],
      rows: data.transactions.map(function (t) {
        var a = acc[t.account_id];
        return [t.date, KIND[t.kind] || t.kind, t.amount, Number(t.tip) || null, Number(t.amount) + Number(t.tip || 0), a ? a.currency : '',
          accName(t.account_id), accName(t.to_account_id), t.to_amount, t.category_id ? (cat[t.category_id] ? cat[t.category_id].name : '?') : '',
          t.merchant, t.note, (tagsOf[t.id] || []).join(', '), SOURCE[t.source] || t.source, t.import_ref, person(t.created_by),
          t.created_at, t.updated_at, t.deleted_at, t.id, t.account_id, t.to_account_id, t.category_id];
      })
    };
    var conturi = {
      name: 'Conturi',
      columns: [
        { title: 'Nume', width: 26 }, { title: 'Fel', width: 16 }, { title: 'Moneda', width: 8 }, { title: 'Al cui', width: 14 },
        { title: 'Sold de pornire', type: 'num', width: 14 }, { title: 'Data soldului de pornire', type: 'date', width: 12 },
        { title: 'Sold la export', type: 'num', width: 14 }, { title: 'Activ', width: 7 }, { title: 'Ordine', type: 'int', width: 8 },
        { title: 'Creat la', type: 'datetime', width: 16 }, { title: 'Sters la', type: 'datetime', width: 16 }, { title: 'id', width: 38 }
      ],
      rows: data.accounts.map(function (a) {
        return [a.name, ACCOUNT_TYPE[a.type] || a.type, a.currency, a.owner_user_id ? person(a.owner_user_id) : 'comun', a.initial_balance,
          a.initial_balance_date, a.deleted_at ? null : balance[a.id], yesNo(a.active), a.sort_order, a.created_at, a.deleted_at, a.id];
      })
    };
    var categorii = {
      name: 'Categorii',
      columns: [{ title: 'Nume', width: 26 }, { title: 'Fel', width: 11 }, { title: 'Ordine', type: 'int', width: 8 }, { title: 'Activa', width: 7 },
        { title: 'Miscari', type: 'int', width: 9 }, { title: 'id', width: 38 }],
      rows: data.categories.map(function (c) {
        var n = data.transactions.filter(function (t) { return t.category_id === c.id && !t.deleted_at; }).length;
        return [c.name, KIND[c.kind] || c.kind, c.sort_order, yesNo(c.active), n, c.id];
      })
    };
    var etichete = {
      name: 'Etichete',
      columns: [{ title: 'Nume', width: 26 }, { title: 'Activa', width: 7 }, { title: 'Folosita pe miscari', type: 'int', width: 10 }, { title: 'id', width: 38 }],
      rows: data.tags.map(function (t) { return [t.name, yesNo(t.active), tagUse[t.id] || 0, t.id]; })
    };
    var constatari = {
      name: 'Constatari lunare',
      columns: [
        { title: 'Luna', type: 'date', width: 11 }, { title: 'Fel', width: 20 }, { title: 'Rand', width: 24 }, { title: 'Cont', width: 22 },
        { title: 'Suma', type: 'num', width: 13 }, { title: 'Asteptat', type: 'num', width: 13 }, { title: 'Ordine', type: 'int', width: 8 },
        { title: 'Sursa', width: 9 }, { title: 'Celula din foaie', width: 16 }, { title: 'id', width: 38 }
      ],
      rows: data.snapshots.map(function (s) {
        return [s.month, SNAPSHOT[s.kind] || s.kind, s.label, accName(s.account_id), s.amount, s.expected, s.sort_order,
          SOURCE[s.source] || s.source, s.import_ref, s.id];
      })
    };
    var membri = {
      name: 'Membri',
      columns: [{ title: 'Nume', width: 20 }, { title: 'Rol', width: 14 }, { title: 'Membru din', type: 'datetime', width: 16 }, { title: 'id utilizator', width: 38 }],
      rows: data.members.map(function (m) { return [m.display_name, ROLE[m.role] || m.role, m.created_at, m.user_id]; })
    };
    var jurnal = {
      name: 'Jurnal',
      columns: [{ title: 'Cand', type: 'datetime', width: 16 }, { title: 'Cine', width: 14 }, { title: 'Tabel', width: 16 }, { title: 'Actiune', width: 13 },
        { title: 'id rand', width: 38 }, { title: 'Inainte', width: 50 }, { title: 'Dupa', width: 50 }, { title: 'id', type: 'int', width: 9 }],
      rows: data.audit.map(function (l) { return [l.at, person(l.user_id), l.table_name, l.action, l.row_id, json(l.old_row), json(l.new_row), l.id]; })
    };
    var despre = {
      name: 'Despre',
      columns: [{ title: 'Ce', width: 34 }, { title: 'Valoare', width: 60 }],
      rows: [
        ['Portofel', meta.walletName],
        ['Exportat la', new Date(meta.exportedAt).toLocaleString('ro-RO')],
        ['Exportat de', meta.exportedBy || ''],
        ['Versiunea aplicatiei', meta.version || 'locala'],
        ['Miscari (din care sterse)', data.transactions.length + ' (' + (data.transactions.length - live(data.transactions)) + ')'],
        ['Conturi (din care sterse)', data.accounts.length + ' (' + (data.accounts.length - live(data.accounts)) + ')'],
        ['Categorii', String(data.categories.length)],
        ['Etichete', String(data.tags.length)],
        ['Constatari lunare', String(data.snapshots.length)],
        ['Membri', String(data.members.length)],
        ['Linii in jurnal', String(data.audit.length)],
        ['Despre sume', 'Suma este fara bacsis; Total = suma + bacsis. La transfer, „Suma in destinatie” apare doar cand monedele difera.'],
        ['Despre stergeri', 'Randurile sterse din aplicatie raman in fisier, cu data in coloana „Sters la”. Soldurile nu le includ.'],
        ['Despre sold', 'Soldul unui cont = soldul de pornire + veniturile si transferurile primite - cheltuielile si transferurile plecate, din data soldului de pornire.'],
        ['Despre id', 'Coloanele „id” sunt cheile din baza de date si leaga foile intre ele (de exemplu miscare -> cont).']
      ]
    };
    return [despre, miscari, conturi, categorii, etichete, constatari, membri, jurnal];
  }

  function fileName(walletName, when, prefix) {
    var d = new Date(when);
    var slug = String(walletName || 'portofel').normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'portofel';
    return (prefix || 'buget') + '-' + slug + '-' + d.getFullYear() + '-' + ('0' + (d.getMonth() + 1)).slice(-2) + '-' + ('0' + d.getDate()).slice(-2) + '.xlsx';
  }

  // Intoarce { blob, fileName, data }
  async function run(db, wallet, meta, onProgress) {
    var data = await collect(db, wallet.id, onProgress);
    if (onProgress) onProgress('Scriu fisierul...');
    var info = { walletName: wallet.name, exportedAt: Date.now(), exportedBy: meta && meta.exportedBy, version: meta && meta.version };
    var blob = await B.xlsxWrite.build(sheets(data, info));
    return { blob: blob, fileName: fileName(wallet.name, info.exportedAt), data: data };
  }

  B.exporter = { collect: collect, sheets: sheets, run: run, fileName: fileName, all: all, json: json, yesNo: yesNo, ACCOUNT_TYPE: ACCOUNT_TYPE, SNAPSHOT: SNAPSHOT };
})(window.Buget = window.Buget || {});
