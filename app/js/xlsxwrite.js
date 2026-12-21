// Scriitor minimal de fisiere .xlsx, fara biblioteci externe: foi cu antet ingrosat si fixat, filtru, latimi de
// coloana, numere, date calendaristice si date cu ora. Textul se scrie in celule (inlineStr), fara sharedStrings.
// Arhiva ZIP se comprima cu CompressionStream('deflate-raw') cand browserul il are; altfel fisierele intra necomprimate.
(function (B) {
  'use strict';

  // ---------------------------------------------------------------- ZIP
  var CRC_TABLE = (function () {
    var t = new Uint32Array(256);
    for (var n = 0; n < 256; n++) {
      var c = n;
      for (var k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  function crc32(bytes) {
    var c = 0xffffffff;
    for (var i = 0; i < bytes.length; i++) c = CRC_TABLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  }
  async function deflateRaw(bytes) {
    if (typeof CompressionStream === 'undefined') return null;
    try {
      var stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      return new Uint8Array(await new Response(stream).arrayBuffer());
    } catch (e) { return null; }
  }

  // files: [{ name, text }] -> Blob (application/zip)
  async function zip(files) {
    var enc = new TextEncoder(), parts = [], central = [], offset = 0;
    var now = new Date();
    var dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
    var dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
    for (var i = 0; i < files.length; i++) {
      var name = enc.encode(files[i].name), data = enc.encode(files[i].text);
      var crc = crc32(data), packed = await deflateRaw(data);
      var method = packed && packed.length < data.length ? 8 : 0;
      var body = method === 8 ? packed : data;
      var local = new DataView(new ArrayBuffer(30));
      local.setUint32(0, 0x04034b50, true); local.setUint16(4, 20, true); local.setUint16(6, 0x0800, true);
      local.setUint16(8, method, true); local.setUint16(10, dosTime, true); local.setUint16(12, dosDate, true);
      local.setUint32(14, crc, true); local.setUint32(18, body.length, true); local.setUint32(22, data.length, true);
      local.setUint16(26, name.length, true); local.setUint16(28, 0, true);
      parts.push(local.buffer, name, body);
      var cd = new DataView(new ArrayBuffer(46));
      cd.setUint32(0, 0x02014b50, true); cd.setUint16(4, 20, true); cd.setUint16(6, 20, true); cd.setUint16(8, 0x0800, true);
      cd.setUint16(10, method, true); cd.setUint16(12, dosTime, true); cd.setUint16(14, dosDate, true);
      cd.setUint32(16, crc, true); cd.setUint32(20, body.length, true); cd.setUint32(24, data.length, true);
      cd.setUint16(28, name.length, true); cd.setUint32(42, offset, true);
      central.push(cd.buffer, name);
      offset += 30 + name.length + body.length;
    }
    var size = central.reduce(function (s, p) { return s + p.byteLength; }, 0);
    var end = new DataView(new ArrayBuffer(22));
    end.setUint32(0, 0x06054b50, true); end.setUint16(8, files.length, true); end.setUint16(10, files.length, true);
    end.setUint32(12, size, true); end.setUint32(16, offset, true);
    return new Blob(parts.concat(central, [end.buffer]), { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
  }

  // ---------------------------------------------------------------- foaie
  function esc(s) {
    // caracterele de control nu sunt permise in XML; Excel accepta maxim 32767 caractere intr-o celula
    return String(s).replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f￾￿]/g, '').slice(0, 32767)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }
  function col(n) { var s = ''; n++; while (n > 0) { var m = (n - 1) % 26; s = String.fromCharCode(65 + m) + s; n = (n - m - 1) / 26; } return s; }

  // 'AAAA-LL-ZZ' -> numarul de zile Excel; data cu ora (ISO) -> zile + fractiune, in ora locala a browserului
  function excelDate(v) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(v));
    if (m) return Date.UTC(+m[1], +m[2] - 1, +m[3]) / 86400000 + 25569;
    return null;
  }
  function excelDateTime(v) {
    var d = new Date(v);
    if (isNaN(d)) return null;
    return (d.getTime() - d.getTimezoneOffset() * 60000) / 86400000 + 25569;
  }
  // stilurile din styles.xml (vezi STYLES): 1 antet, 2 data, 3 data cu ora, 4 suma, 5 numar intreg, 6 durata ([h]:mm),
  // 7 ora din zi (hh:mm)
  var STYLE = { date: 2, datetime: 3, num: 4, int: 5, duration: 6, time: 7 };
  // durata: minute (numar) -> fractiune de zi. O durata negativa ar aparea in Excel ca ##### si se scrie ca text („−1:30”).
  function excelDuration(min) { return Number(min) / 1440; }
  // ora din zi: „10:00” sau „10:00:00” -> fractiune de zi
  function excelTime(v) {
    var m = /^(\d{1,2}):(\d{2})(?::(\d{2}))?$/.exec(String(v));
    return m ? (Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3] || 0)) / 86400 : null;
  }
  function durationText(min) { var a = Math.abs(Math.round(min)); return (min < 0 ? '−' : '') + Math.floor(a / 60) + ':' + ('0' + a % 60).slice(-2); }

  function cell(ref, type, v) {
    if (v === null || v === undefined || v === '') return '';
    if (type === 'date' || type === 'datetime') {
      var serial = type === 'date' ? excelDate(v) : excelDateTime(v);
      if (serial === null) return cell(ref, 'text', v);
      return '<c r="' + ref + '" s="' + STYLE[type] + '"><v>' + serial + '</v></c>';
    }
    if (type === 'duration' && isFinite(Number(v))) {
      if (Number(v) < 0) return cell(ref, 'text', durationText(Number(v)));
      return '<c r="' + ref + '" s="' + STYLE.duration + '"><v>' + excelDuration(v) + '</v></c>';
    }
    if (type === 'time') {
      var t = excelTime(v);
      if (t === null) return cell(ref, 'text', v);
      return '<c r="' + ref + '" s="' + STYLE.time + '"><v>' + t + '</v></c>';
    }
    if ((type === 'num' || type === 'int') && v !== '' && isFinite(Number(v))) {
      return '<c r="' + ref + '" s="' + STYLE[type] + '"><v>' + Number(v) + '</v></c>';
    }
    return '<c r="' + ref + '" t="inlineStr"><is><t xml:space="preserve">' + esc(v) + '</t></is></c>';
  }

  // sheet: { name, columns: [{ title, type: text|num|int|date|datetime|duration|time, width }], rows: [[...]] }
  function sheetXml(sheet) {
    var cols = sheet.columns, out = [];
    out.push('<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
      '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
      '<sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>',
      '<sheetFormatPr defaultRowHeight="15"/><cols>');
    cols.forEach(function (c, i) { out.push('<col min="' + (i + 1) + '" max="' + (i + 1) + '" width="' + (c.width || 14) + '" customWidth="1"/>'); });
    out.push('</cols><sheetData><row r="1">');
    cols.forEach(function (c, i) { out.push('<c r="' + col(i) + '1" s="1" t="inlineStr"><is><t xml:space="preserve">' + esc(c.title) + '</t></is></c>'); });
    out.push('</row>');
    sheet.rows.forEach(function (row, r) {
      var n = r + 2, cells = [];
      for (var i = 0; i < cols.length; i++) cells.push(cell(col(i) + n, cols[i].type || 'text', row[i]));
      out.push('<row r="' + n + '">' + cells.join('') + '</row>');
    });
    out.push('</sheetData>');
    if (cols.length) out.push('<autoFilter ref="' + filterRange(sheet) + '"/>');
    out.push('</worksheet>');
    return out.join('');
  }
  function filterRange(sheet) { return 'A1:' + col(sheet.columns.length - 1) + (sheet.rows.length + 1); }
  function absRange(sheet) { return '$A$1:$' + col(sheet.columns.length - 1) + '$' + (sheet.rows.length + 1); }

  var STYLES = '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
    '<numFmts count="4"><numFmt numFmtId="164" formatCode="dd.mm.yyyy"/><numFmt numFmtId="165" formatCode="dd.mm.yyyy hh:mm"/>' +
    '<numFmt numFmtId="166" formatCode="[h]:mm"/><numFmt numFmtId="167" formatCode="hh:mm"/></numFmts>' +
    '<fonts count="2"><font><sz val="11"/><name val="Calibri"/><family val="2"/></font><font><b/><sz val="11"/><name val="Calibri"/><family val="2"/></font></fonts>' +
    '<fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills>' +
    '<borders count="1"><border><left/><right/><top/><bottom/><diagonal/></border></borders>' +
    '<cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>' +
    '<cellXfs count="8">' +
    '<xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>' +
    '<xf numFmtId="0" fontId="1" fillId="0" borderId="0" xfId="0" applyFont="1"/>' +
    '<xf numFmtId="164" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="165" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="4" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="1" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="166" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '<xf numFmtId="167" fontId="0" fillId="0" borderId="0" xfId="0" applyNumberFormat="1"/>' +
    '</cellXfs>' +
    '<cellStyles count="1"><cellStyle name="Normal" xfId="0" builtinId="0"/></cellStyles>' +
    '</styleSheet>';

  // Numele foii: maxim 31 de caractere, fara : \ / ? * [ ]
  function sheetName(s) { return String(s).replace(/[:\\\/?*\[\]]/g, ' ').slice(0, 31) || 'Foaie'; }

  // sheets -> Promise<Blob>
  async function build(sheets) {
    var names = sheets.map(function (s) { return sheetName(s.name); });
    var files = [
      { name: '[Content_Types].xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Default Extension="xml" ContentType="application/xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
        sheets.map(function (s, i) { return '<Override PartName="/xl/worksheets/sheet' + (i + 1) + '.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>'; }).join('') +
        '</Types>' },
      { name: '_rels/.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
        '</Relationships>' },
      { name: 'xl/workbook.xml', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">' +
        '<sheets>' + names.map(function (n, i) { return '<sheet name="' + esc(n) + '" sheetId="' + (i + 1) + '" r:id="rId' + (i + 1) + '"/>'; }).join('') + '</sheets>' +
        '<definedNames>' + sheets.map(function (s, i) {
          return s.columns.length ? '<definedName name="_xlnm._FilterDatabase" localSheetId="' + i + '" hidden="1">\'' + esc(names[i].replace(/'/g, "''")) + '\'!' + absRange(s) + '</definedName>' : '';
        }).join('') + '</definedNames>' +
        '</workbook>' },
      { name: 'xl/_rels/workbook.xml.rels', text: '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
        '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
        sheets.map(function (s, i) { return '<Relationship Id="rId' + (i + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet' + (i + 1) + '.xml"/>'; }).join('') +
        '<Relationship Id="rId' + (sheets.length + 1) + '" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>' +
        '</Relationships>' },
      { name: 'xl/styles.xml', text: STYLES }
    ];
    sheets.forEach(function (s, i) { files.push({ name: 'xl/worksheets/sheet' + (i + 1) + '.xml', text: sheetXml(s) }); });
    return zip(files);
  }

  B.xlsxWrite = { build: build, zip: zip, excelDate: excelDate, excelDateTime: excelDateTime, excelDuration: excelDuration, excelTime: excelTime };
})(window.Buget = window.Buget || {});
