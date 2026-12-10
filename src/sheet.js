'use strict';

/*
 * Reads the first sheet of an uploaded Excel .xlsx or .csv file into rows of cells.
 * The reading itself is in sheet-core.js (shared with the preview page); this adds unzipping with zlib.
 */

const zlib = require('zlib');
const core = require('./sheet-core');

const utf8 = new TextDecoder('utf-8');

/** `name` is only used to tell an old .xls file from the rest. */
function readSheet(buf, name = '') {
  core.checkFile(buf, name);
  if (!core.isZip(buf)) return core.tidy(core.csvRows(core.decodeText(buf)));
  const files = core.zipEntries(buf);
  let total = 0;
  const get = (path) => {
    const f = files.get(path);
    if (!f) return null;
    let out = f.data;
    if (f.method === 8) {
      try {
        out = zlib.inflateRawSync(f.data, { maxOutputLength: Math.max(1, core.MAX_UNZIPPED - total) });
      } catch {
        throw core.bad('The Excel file is damaged or too large.');
      }
    }
    total += out.length;
    return utf8.decode(out);
  };
  return core.tidy(core.xlsxRows(get));
}

module.exports = { readSheet, serialToDate: core.serialToDate, MAX_ROWS: core.MAX_ROWS };
