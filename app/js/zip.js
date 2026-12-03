// Cititor minimal de arhive ZIP (xlsx este un ZIP), fara biblioteci externe.
// Foloseste DecompressionStream('deflate-raw') din browser.
(function (B) {
  'use strict';

  function findEndOfCentralDirectory(view) {
    var min = Math.max(0, view.byteLength - 65557);
    for (var i = view.byteLength - 22; i >= min; i--) {
      if (view.getUint32(i, true) === 0x06054b50) return i;
    }
    throw new Error('Fisierul nu este o arhiva ZIP valida (nu pare un .xlsx).');
  }

  async function inflateRaw(bytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error('Browserul nu poate dezarhiva fisierul (lipseste DecompressionStream). Foloseste un browser actualizat.');
    }
    var stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  }

  // Intoarce { names, has(name), bytes(name), text(name) }.
  function openZip(buffer) {
    var view = new DataView(buffer);
    var eocd = findEndOfCentralDirectory(view);
    var count = view.getUint16(eocd + 10, true);
    var offset = view.getUint32(eocd + 16, true);
    var decoder = new TextDecoder('utf-8');
    var entries = {};
    var names = [];
    for (var n = 0; n < count; n++) {
      if (view.getUint32(offset, true) !== 0x02014b50) throw new Error('Director ZIP corupt.');
      var method = view.getUint16(offset + 10, true);
      var compSize = view.getUint32(offset + 20, true);
      var nameLen = view.getUint16(offset + 28, true);
      var extraLen = view.getUint16(offset + 30, true);
      var commentLen = view.getUint16(offset + 32, true);
      var localOffset = view.getUint32(offset + 42, true);
      var name = decoder.decode(new Uint8Array(buffer, offset + 46, nameLen));
      entries[name] = { method: method, compSize: compSize, localOffset: localOffset };
      names.push(name);
      offset += 46 + nameLen + extraLen + commentLen;
    }

    async function bytes(name) {
      var e = entries[name];
      if (!e) throw new Error('Lipseste din arhiva: ' + name);
      var lo = e.localOffset;
      if (view.getUint32(lo, true) !== 0x04034b50) throw new Error('Antet local ZIP corupt: ' + name);
      var start = lo + 30 + view.getUint16(lo + 26, true) + view.getUint16(lo + 28, true);
      var data = new Uint8Array(buffer, start, e.compSize);
      if (e.method === 0) return data;
      if (e.method === 8) return inflateRaw(data);
      throw new Error('Metoda de compresie nesuportata (' + e.method + '): ' + name);
    }

    return {
      names: names,
      has: function (name) { return Object.prototype.hasOwnProperty.call(entries, name); },
      bytes: bytes,
      text: async function (name) { return decoder.decode(await bytes(name)); }
    };
  }

  B.openZip = openZip;
})(window.Buget = window.Buget || {});
