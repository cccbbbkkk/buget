// Pastreaza ultimul fisier incarcat in browser (IndexedDB), ca pagina sa poata fi redeschisa fara reincarcare.
// Nimic nu pleaca de pe dispozitiv. „Sterge datele” goleste tot.
(function (B) {
  'use strict';
  var DB = 'buget-analiza', STORE = 'fisier', KEY = 'curent';

  function open() {
    return new Promise(function (resolve, reject) {
      if (!window.indexedDB) return reject(new Error('fara IndexedDB'));
      var req = indexedDB.open(DB, 1);
      req.onupgradeneeded = function () { req.result.createObjectStore(STORE); };
      req.onsuccess = function () { resolve(req.result); };
      req.onerror = function () { reject(req.error); };
    });
  }
  function run(mode, fn) {
    return open().then(function (db) {
      return new Promise(function (resolve, reject) {
        var tx = db.transaction(STORE, mode);
        var req = fn(tx.objectStore(STORE));
        tx.oncomplete = function () { db.close(); resolve(req ? req.result : undefined); };
        tx.onerror = tx.onabort = function () { db.close(); reject(tx.error); };
      });
    });
  }

  B.store = {
    // record: { kind: 'file' | 'demo', name, buffer (doar pentru 'file'), savedAt }
    save: function (record) { return run('readwrite', function (s) { return s.put(record, KEY); }).catch(function () {}); },
    load: function () { return run('readonly', function (s) { return s.get(KEY); }).catch(function () { return null; }); },
    clear: function () { return run('readwrite', function (s) { return s.clear(); }).catch(function () {}); }
  };
})(window.Buget = window.Buget || {});
