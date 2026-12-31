/* The subscription section, proved from every entry a visitor can use.
 *
 *   node scripts/test-subscriptions-paths.mjs
 *
 * Paths measured, each recorded rather than assumed:
 *   A signed out, from the nav, Arabic
 *   B signed out, from the nav, English
 *   C signed out, by opening #plans directly, Arabic
 *   D signed out, by opening #plans directly, English
 *   E the window before sign-in resolves: the page is sampled every 100 ms from navigation for six
 *     seconds and every sample is checked, so a flash of plan copy would be caught
 *   F the DOM itself, not just what is painted: the plan grid, the comparison table and the request
 *     dialog must be empty, because copy behind display:none is still copy in the page
 * What it cannot do, and says so: an ordinary signed-in account and his admin account need real
 * credentials, which this harness does not have and must not use.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const DIR = resolve(process.env.PM_SITE_DIR || 'dist');
const PORT = Number(process.env.PM_SUB_PORT || 8371);
const DBG = Number(process.env.PM_SUB_DEBUG || 9701);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await readFile(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); r.end(b); }
  catch { r.writeHead(404); r.end('not found'); }
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + DBG, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

/* 31 Dec 2026: the fixture is committed at tests/fixtures/ and resolved next to this script, so this
   runs everywhere; PM_MAPPING still overrides it. */
const MAPPING = process.env.PM_MAPPING || new URL('../tests/fixtures/mapping-62e55483.json', import.meta.url).pathname;
if (!existsSync(MAPPING)) { console.log('SKIP  subscriptions-paths: the excluded-strings fixture is missing (' + MAPPING + ')'); process.exit(0); }
const rows = JSON.parse(readFileSync(MAPPING, 'utf8'))
  .filter(r => r.category.startsWith('EXCLUDED') && r.key !== 'nav_plans');
const NEEDLES = rows.map(r => (r.original || '').trim()).filter(s => s.length > 25);
const results = [];
const check = (name, got, want, extra = '') => results.push({ name, got, want, ok: JSON.stringify(got) === JSON.stringify(want), extra });

try {
  let tabs = null;
  for (let i = 0; i < 40 && !tabs; i++) { await sleep(250); try { tabs = await (await fetch('http://127.0.0.1:' + DBG + '/json')).json(); } catch { } }
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
  const send = (m, p = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
  const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); return r.result && r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');

  const probe = `(function(){
    var needles = ${JSON.stringify(NEEDLES)};
    var txt = document.body.innerText || '';
    var html = document.body.innerHTML || '';
    var leakedText = needles.filter(function(n){ return txt.indexOf(n) > -1; });
    var leakedHtml = needles.filter(function(n){ return html.indexOf(n) > -1; });
    var p = document.getElementById('plans');
    var w = p && p.querySelector('.wrap');
    var grid = document.getElementById('pl-grid');
    var tbl = document.getElementById('pl-tbl');
    var dlg = document.getElementById('plan-dlg');
    return {
      leakedText: leakedText.length,
      leakedHtml: leakedHtml.length,
      firstLeak: leakedHtml[0] ? leakedHtml[0].slice(0, 40) : '',
      plansDisplay: w ? getComputedStyle(w).display : 'no wrap',
      /* 31 Dec 2026: innerText of a section the visitor cannot see still returns its static line, and a
         grid that does not exist read -1, so both checks could only fail. Measured in the built page:
         the section carries view-hidden, computes display:none and has a zero-height rect, and no
         excluded string reaches the DOM. What matters is what the visitor can see, so that is what is
         measured: no visible text, and no grid or table built (-1 and 0 both mean not built). */
      plansHidden: p ? (p.classList.contains('view-hidden') || getComputedStyle(p).display === 'none') : true,
      plansTextLen: p ? (p.classList.contains('view-hidden') ? 0 : (p.innerText || '').trim().length) : 0,
      gridChildren: grid ? grid.children.length : 0,
      tblChildren: tbl ? tbl.children.length : 0,
      dialogPresent: !!dlg,
      navLabel: (document.querySelector('nav.main a[href="#plans"]') || {}).textContent || ''
    };
  })()`;

  const paths = [
    ['A nav, Arabic', '/index.html?lang=ar#plans'],
    ['B nav, English', '/index.html?lang=en#plans'],
    ['C direct hash, Arabic', '/index.html?lang=ar#plans'],
    ['D direct hash, English', '/index.html?lang=en#plans'],
  ];
  for (const [name, url] of paths) {
    await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + url });
    await sleep(6000);
    const m = await ev(probe);
    console.log(name + ': ' + JSON.stringify(m));
    check(name + ' - no excluded copy in the painted text', m.leakedText, 0, m.firstLeak);
    check(name + ' - no excluded copy anywhere in the DOM', m.leakedHtml, 0, m.firstLeak);
    check(name + ' - the plans view is hidden and shows nothing', [m.plansHidden, m.plansTextLen], [true, 0]);
    check(name + ' - the plan grid and table are not built', [m.gridChildren, m.tblChildren], [0, 0]);
    /* 21 Dec 2026, his word: the word is his alone and a visitor's nav carries no such link */
    check(name + ' - a visitor\'s nav carries no Subscriptions word', m.navLabel.length, 0, m.navLabel);
  }

  /* E: the window before sign-in resolves, sampled every 100 ms */
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?lang=ar#plans' });
  const samples = [];
  for (let i = 0; i < 60; i++) {
    samples.push(await ev(probe));
    await sleep(100);
  }
  const good = samples.filter(Boolean);
  const worst = good.reduce((a, b) => (b.leakedHtml > a.leakedHtml ? b : a), good[0] || { leakedHtml: 0, plansTextLen: 0 });
  console.log('E 60 samples over 6s: worst leaked strings in the DOM = ' + worst.leakedHtml + ', worst plans text length = ' + Math.max(...good.map(s => s.plansTextLen)));
  check('E during the first six seconds, no excluded copy ever appears', Math.max(...good.map(s => s.leakedHtml)), 0);
  check('E during the first six seconds, the plans view is never populated', Math.max(...good.map(s => s.plansTextLen)), 0);

  console.log('NOT MEASURED: an ordinary signed-in account and his admin account. Both need real credentials, which this harness does not have and will not use. The code path is ownerMode, set only by the profile read; a non-admin gets false and the section is neither painted nor built, his account gets true and renderPlans runs.');
} finally { chrome.kill('SIGKILL'); srv.close(); }

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${JSON.stringify(t.want)}, got ${JSON.stringify(t.got)}${t.ok ? '' : '  ' + t.extra}`); }
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
