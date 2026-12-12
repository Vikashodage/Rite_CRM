'use strict';
/* Builds demo/rite-crm-preview.html: the real web app plus demo/mock-api.js in one
   self-contained page (no server), for showing the app to people before it is hosted.
   Usage: node scripts/build-demo.js */
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const font = (file) =>
  `url("data:font/woff2;base64,${fs.readFileSync(path.join(root, 'public/fonts', file)).toString('base64')}")`;

let css = read('public/app.css').replace(/url\("\/fonts\/([^"]+)"\)/g, (_, f) => font(f));
// The logo goes in as a data URL: the preview page has no server to fetch /icons/ from.
const logo = `data:image/svg+xml;base64,${fs.readFileSync(path.join(root, 'public/icons/icon.svg')).toString('base64')}`;
const js = read('public/app.js').split('"/icons/icon.svg"').join(`"${logo}"`);
if (js.includes('/icons/icon.svg')) throw new Error('Logo path left in the preview');
const sample = read('demo/sample-data.js');
const mock = read('demo/mock-api.js');
// The import page reads sheets in the browser with the same code the server uses.
const shared = read('src/sheet-core.js') + '\n' + read('src/import-core.js');
const inlineSafe = (s) => s.replace(/<\/script/gi, '<\\/script');

const demoCss = `
.demo-hint { margin-top: 20px; padding-top: 16px; border-top: 1px solid var(--rule); }
.demo-hint p { margin: 0 0 10px; color: var(--text); }
.demo-btns { display: flex; flex-wrap: wrap; gap: 8px; margin-bottom: 10px; }
.demo-btns .btn { flex: 1 1 140px; margin-top: 0; }
.demo-net {
  display: flex; align-items: center; justify-content: center; flex-wrap: wrap; gap: 4px 12px;
  padding: 6px 12px; background: var(--desk); border-bottom: 1px solid var(--rule);
  font-size: .9rem; color: var(--muted);
}
.demo-net.is-off { background: #fef7e0; color: var(--text); }
.demo-net button {
  font: inherit; font-weight: 600; color: var(--ink); background: none; border: 0;
  padding: 6px 4px; min-height: 32px; cursor: pointer; text-decoration: underline;
}
`;

const html = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<meta name="theme-color" content="#ffffff">
<title>Rite CRM preview</title>
<meta name="claude:search" content="Clickable preview of a field sales CRM for selling to restaurants, hotels, cafes, gyms, salons and spas, running on sample data. Log in as the admin or a salesperson, see overdue, today and tomorrow follow-ups and the sales pipeline, add a visit, log calls and plan the next two weeks. Looks like a phone app with blue ink, ruled lists and rubber-stamp dates.">
<style>
/* VOICE: plain, practical, for salespeople between shop visits.
   IDEA: a salesperson's duplicate order book and daybook.
   PICTURE: the working app itself; follow-up dates as rubber stamps.
   COLOUR and TYPE: ballpoint blue ink on white ruled paper; Atkinson Hyperlegible, Barlow Condensed for dates.
   LAYOUT: phone first, bottom tabs; sidebar from 900px. */
${css}
${demoCss}
</style>
</head>
<body>
<div id="app" class="boot">Loading…</div>
<div id="toast" role="status" aria-live="polite"></div>
<script>
${inlineSafe(sample)}
</script>
<script>
${inlineSafe(shared)}
</script>
<script>
${inlineSafe(mock)}
</script>
<script>
${inlineSafe(js)}
</script>
</body>
</html>
`;

const out = path.join(root, 'demo', 'rite-crm-preview.html');
fs.writeFileSync(out, html);
console.log(`Wrote ${out} (${Math.round(html.length / 1024)} KB)`);
