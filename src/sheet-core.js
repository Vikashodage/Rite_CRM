/*
 * Reading spreadsheets, shared by the server (src/sheet.js) and the preview page, so it
 * needs nothing from Node: no Buffer methods, no zlib. Unzipping is left to the caller,
 * because Node does it with zlib and a browser with DecompressionStream.
 *
 * An .xlsx file is a zip of XML files. Cells come back as strings, except numbers (as numbers)
 * and date cells (as "YYYY-MM-DD").
 */
(function (root) {
  'use strict';

  const MAX_ROWS = 5000;
  const MAX_COLS = 60;
  const MAX_UNZIPPED = 60 * 1024 * 1024; // a small file that unzips to gigabytes is refused

  const bad = (message) => Object.assign(new Error(message), { status: 400 });
  const u16 = (b, i) => b[i] | (b[i + 1] << 8);
  const u32 = (b, i) => (b[i] | (b[i + 1] << 8) | (b[i + 2] << 16)) + b[i + 3] * 0x1000000;
  const utf8 = new TextDecoder('utf-8');

  const isZip = (b) => b.length >= 4 && u32(b, 0) === 0x04034b50;

  function checkFile(b, name) {
    if (!b || !b.length) throw bad('The file is empty.');
    if (/\.xls$/i.test(name || '') && !isZip(b)) {
      throw bad('This is an old .xls file. In Excel choose File → Save As → Excel Workbook (.xlsx), then upload that.');
    }
  }

  /** The files inside a zip: name -> { method (0 stored, 8 deflate), data }. */
  function zipEntries(b) {
    let end = -1;
    for (let i = b.length - 22; i >= Math.max(0, b.length - 65557); i--) {
      if (u32(b, i) === 0x06054b50) {
        end = i;
        break;
      }
    }
    if (end < 0) throw bad("This doesn't look like an Excel file. Save it as .xlsx or .csv and try again.");
    const count = u16(b, end + 10);
    let p = u32(b, end + 16);
    const files = new Map();
    for (let n = 0; n < count; n++) {
      if (p + 46 > b.length || u32(b, p) !== 0x02014b50) break;
      const method = u16(b, p + 10);
      const size = u32(b, p + 20);
      const nameLen = u16(b, p + 28);
      const local = u32(b, p + 42);
      const name = utf8.decode(b.subarray(p + 46, p + 46 + nameLen));
      p += 46 + nameLen + u16(b, p + 30) + u16(b, p + 32);
      if (local + 30 > b.length || u32(b, local) !== 0x04034b50) throw bad('The Excel file is damaged.');
      const start = local + 30 + u16(b, local + 26) + u16(b, local + 28);
      if (method !== 0 && method !== 8) throw bad('This Excel file uses compression the app cannot read. Save it again as .xlsx.');
      files.set(name.replace(/^\//, ''), { method, data: b.subarray(start, start + size) });
    }
    return files;
  }

  // ---------- xml ----------

  const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
  const unxml = (s) =>
    s.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (m, e) => {
      if (e[0] === '#') {
        const code = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
        return Number.isFinite(code) && code <= 0x10ffff ? String.fromCodePoint(code) : '';
      }
      return ENT[e.toLowerCase()];
    });
  const attr = (tag, name) => {
    const m = tag.match(new RegExp(`\\s${name}="([^"]*)"`));
    return m ? unxml(m[1]) : null;
  };
  // Text of every <t> inside, skipping phonetic guides (<rPh>).
  const textOf = (xml) =>
    [...xml.replace(/<rPh\b[\s\S]*?<\/rPh>/g, '').matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>|<t\b[^>]*\/>/g)]
      .map((m) => unxml(m[1] || ''))
      .join('');
  const colIndex = (ref) => {
    let n = 0;
    for (const ch of ref.replace(/\d+$/, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
    return n - 1;
  };

  // Built-in Excel number formats that show a date.
  const DATE_FORMATS = new Set([14, 15, 16, 17, 22, 27, 30, 36, 50, 57]);
  function isDateFormat(code) {
    if (!code) return false;
    const bare = code.replace(/"[^"]*"|\[[^\]]*\]|\\./g, '');
    return /[dy]/i.test(bare) || /m{3,}/i.test(bare);
  }
  function serialToDate(n, date1904) {
    const days = Math.floor(n) + (date1904 ? 1462 : 0);
    return new Date(Date.UTC(1899, 11, 30) + days * 864e5).toISOString().slice(0, 10);
  }

  /** The first visible sheet. `get(path)` returns a file's text from the zip, or null. */
  function xlsxRows(get) {
    const workbook = get('xl/workbook.xml');
    if (!workbook) throw bad("This doesn't look like an Excel .xlsx file. Save it as .xlsx or .csv and try again.");
    const date1904 = /<workbookPr\b[^>]*date1904="(1|true)"/.test(workbook);
    const sheets = [...workbook.matchAll(/<sheet\b[^>]*>/g)].map((m) => m[0]);
    const first = sheets.find((s) => !/state="(hidden|veryHidden)"/.test(s)) || sheets[0];
    if (!first) throw bad('The Excel file has no sheets.');
    const rid = attr(first, 'r:id');
    const rels = get('xl/_rels/workbook.xml.rels') || '';
    const rel = [...rels.matchAll(/<Relationship\b[^>]*>/g)].map((m) => m[0]).find((r) => attr(r, 'Id') === rid);
    let target = rel ? attr(rel, 'Target') : 'worksheets/sheet1.xml';
    target = target.startsWith('/') ? target.slice(1) : 'xl/' + target.replace(/^\.\//, '');
    const sheet = get(target);
    if (!sheet) throw bad('Could not find the first sheet in the Excel file.');

    const shared = [...(get('xl/sharedStrings.xml') || '').matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>|<si\b[^>]*\/>/g)].map((m) => textOf(m[1] || ''));
    const styles = get('xl/styles.xml') || '';
    const custom = new Map([...styles.matchAll(/<numFmt\b[^>]*>/g)].map((m) => [Number(attr(m[0], 'numFmtId')), attr(m[0], 'formatCode')]));
    const xfs = (styles.match(/<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/) || [])[1] || '';
    const dateStyle = [...xfs.matchAll(/<xf\b[^>]*>/g)].map((m) => {
      const id = Number(attr(m[0], 'numFmtId') || 0);
      return DATE_FORMATS.has(id) || (custom.has(id) && isDateFormat(custom.get(id)));
    });

    const rows = [];
    for (const m of sheet.matchAll(/<row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/row>)/g)) {
      const r = Number(attr(m[0].slice(0, m[0].indexOf('>') + 1), 'r')) || rows.length + 1;
      if (r - 1 > MAX_ROWS + 50) break;
      const cells = [];
      for (const c of (m[2] || '').matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g)) {
        const open = '<c' + c[1] + '>';
        const ref = attr(open, 'r');
        const i = ref ? colIndex(ref) : cells.length;
        if (i >= MAX_COLS) continue;
        const t = attr(open, 't');
        const inner = c[2] || '';
        const v = (inner.match(/<v\b[^>]*>([\s\S]*?)<\/v>/) || [])[1];
        let value = '';
        if (t === 's') value = shared[Number(v)] ?? '';
        else if (t === 'inlineStr') value = textOf(inner);
        else if (t === 'str' || t === 'e') value = v != null ? unxml(v) : '';
        else if (t === 'b') value = v === '1' ? 'TRUE' : 'FALSE';
        else if (t === 'd') value = v ? unxml(v).slice(0, 10) : '';
        else if (v != null && v !== '') {
          const n = Number(v);
          const s = Number(attr(open, 's') || 0);
          value = Number.isFinite(n) ? (dateStyle[s] && n > 0 && n < 2958466 ? serialToDate(n, date1904) : n) : unxml(v);
        }
        cells[i] = value;
      }
      rows[r - 1] = Array.from(cells, (x) => (x === undefined ? '' : x));
    }
    return Array.from(rows, (x) => x || []);
  }

  // ---------- csv ----------

  function decodeText(b) {
    if (b[0] === 0xff && b[1] === 0xfe) return new TextDecoder('utf-16le').decode(b.subarray(2));
    try {
      return new TextDecoder('utf-8', { fatal: true }).decode(b).replace(/^﻿/, '');
    } catch {
      return new TextDecoder('windows-1252').decode(b); // older Excel "CSV" saves
    }
  }

  function csvRows(text) {
    const firstLine = text.slice(0, text.search(/\r?\n|$/));
    const delim = [',', ';', '\t'].map((d) => [d, firstLine.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
    const rows = [];
    let row = [];
    let cell = '';
    let quoted = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (quoted) {
        if (ch === '"' && text[i + 1] === '"') {
          cell += '"';
          i++;
        } else if (ch === '"') quoted = false;
        else cell += ch;
      } else if (ch === '"' && cell === '') quoted = true;
      else if (ch === delim) {
        row.push(cell);
        cell = '';
      } else if (ch === '\n' || ch === '\r') {
        if (ch === '\r' && text[i + 1] === '\n') i++;
        row.push(cell);
        rows.push(row.slice(0, MAX_COLS));
        row = [];
        cell = '';
        if (rows.length > MAX_ROWS + 50) break;
      } else cell += ch;
    }
    if (cell !== '' || row.length) {
      row.push(cell);
      rows.push(row.slice(0, MAX_COLS));
    }
    return rows;
  }

  const tidy = (rows) => rows.map((r) => r.map((v) => (typeof v === 'string' ? v.replace(/ /g, ' ').trim() : v)));

  const api = { MAX_ROWS, MAX_UNZIPPED, bad, isZip, checkFile, zipEntries, xlsxRows, decodeText, csvRows, tidy, serialToDate };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RiteSheet = api;
})(typeof window !== 'undefined' ? window : globalThis);
