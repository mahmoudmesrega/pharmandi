#!/usr/bin/env node
/* PH-CLS: the header must not change size after the page loads.
 *
 * What went wrong on 12 Dec 2026: the language control (#lang-dd, inside .top-actions) was an empty
 * div in the static markup, filled only when the Firebase module ran. On a throttled phone the header
 * re-flowed when the button appeared (14 px taller, .top-actions 58 -> 199 px wide) and everything
 * below it moved: CLS 0.158, measured three times out of three. A second shift followed when
 * renderTicker() hid the empty news band (43 px). Both are fixed in the static markup.
 *
 * This test fails if either comes back. It needs a built site (dist) and a headless Chrome.
 *
 *   node scripts/test-cls-header.mjs                 # against dist/, the build of this tree
 *   PM_SITE_DIR=/tmp/dist-before node scripts/test-cls-header.mjs
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

// The page the site actually serves. dist/ is not in the repository, so defaulting to it made a
// fresh clone serve nothing.
const DIR = resolve(process.env.PM_SITE_DIR || 'dist'); // FE-13: the build of this tree, not a stale snapshot
const PORT = Number(process.env.PM_CLS_PORT || 8231);
const DEBUG_PORT = Number(process.env.PM_CLS_DEBUG_PORT || 9561);
const CLS_LIMIT = 0.1;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.jpg': 'image/jpeg',
  '.json': 'application/json', '.ico': 'image/x-icon', '.woff2': 'font/woff2' };

const fails = [];
const notes = [];
const ok = (cond, msg) => { if (!cond) fails.push(msg); else notes.push('ok  ' + msg); };

/* ---- 1. the static markup itself: no empty language control, no visible empty ticker band ---- */
const html = await readFile(join(DIR, 'index.html'), 'utf8');
const langBlock = (html.match(/<div class="comp-dd lang-dd" id="lang-dd"[\s\S]{0,1200}?<\/div><\/div>/) || [''])[0];
ok(/id="lang-dd"[^>]*>\s*<button/.test(langBlock), 'static markup: #lang-dd contains its button (not filled later by the module)');
ok(/aria-label="Language: /.test(langBlock), 'static markup: the language button carries a language aria-label');
const tickerTag = (html.match(/<div class="ticker"[^>]*>/) || [''])[0];
ok(/display:\s*none/.test(tickerTag), 'static markup: the empty news band starts hidden (display:none)');
ok(/aria-hidden="true"/.test(tickerTag), 'static markup: the hidden news band is aria-hidden');

/* ---- 2. the loaded page: geometry must be the same at first paint and after everything settles ---- */
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  try {
    const b = await readFile(join(DIR, p));
    r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
    r.end(b);
  } catch { r.writeHead(404); r.end('not found'); }
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));

const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--remote-debugging-port=' + DEBUG_PORT, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
const sleep = ms => new Promise(r => setTimeout(r, ms));

try {
  let tabs = null;
  for (let i = 0; i < 40 && !tabs; i++) {
    await sleep(250);
    try { tabs = await (await fetch('http://127.0.0.1:' + DEBUG_PORT + '/json')).json(); } catch { }
  }
  if (!tabs) throw new Error('headless Chrome did not start on port ' + DEBUG_PORT);
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map();
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); } };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const evaluate = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) throw new Error('page eval failed: ' + JSON.stringify(r.exceptionDetails).slice(0, 200));
    return r.result && r.result.value;
  };

  await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1.75, mobile: true });
  await send('Emulation.setCPUThrottlingRate', { rate: 4 });
  await send('Network.emulateNetworkConditions', { offline: false, latency: 150,
    downloadThroughput: 1.6 * 1024 * 1024 / 8, uploadThroughput: 750 * 1024 / 8 });
  /* 31 Dec 2026: "first paint" was a fixed 1400 ms after navigate, which on a throttled phone is the
     middle of the document still arriving - the header's later buttons and the tiles section had simply
     not been parsed yet, and the test read that as a reflow. The snapshot is taken at DOMContentLoaded,
     when the whole static document is parsed and before anything has settled, which is what this check
     means: nothing that is in the markup moves once the scripts start work. */
  await send('Page.addScriptToEvaluateOnNewDocument', { source:
    "window.__shifts=[];new PerformanceObserver(function(l){l.getEntries().forEach(function(e){" +
    "if(e.hadRecentInput)return;window.__shifts.push({v:+e.value.toFixed(4),t:Math.round(e.startTime)});});}).observe({type:'layout-shift',buffered:true});" +
    "document.addEventListener('DOMContentLoaded',function(){function box(sel){var e=document.querySelector(sel);if(!e)return null;var b=e.getBoundingClientRect();return {top:Math.round(b.top),h:Math.round(b.height),w:Math.round(b.width)};}window.__domGeo=JSON.stringify({header:box('header.top'),actions:box('.top-actions'),lang:box('#lang-dd'),search:box('.searchbox'),tiles:box('.tiles')});});" });

  const GEO = `(function(){
    function box(sel){var e=document.querySelector(sel);if(!e)return null;var b=e.getBoundingClientRect();
      return {top:Math.round(b.top),h:Math.round(b.height),w:Math.round(b.width)};}
    return JSON.stringify({header:box('header.top'),actions:box('.top-actions'),lang:box('#lang-dd'),
      search:box('.searchbox'),tiles:box('.tiles')});})()`;

  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  for (let i = 0; i < 60 && !(await evaluate('!!window.__domGeo')); i++) await sleep(250);
  const early = JSON.parse(await evaluate('window.__domGeo'));
  await sleep(5200);
  const late = JSON.parse(await evaluate(GEO));
  const cls = Number(await evaluate('window.__shifts.reduce(function(a,b){return a+b.v;},0).toFixed(3)'));
  const shifts = JSON.parse(await evaluate('JSON.stringify(window.__shifts.slice(0,5))'));

  console.log('  header.top   at DOMContentLoaded ' + JSON.stringify(early.header) + '   settled ' + JSON.stringify(late.header));
  console.log('  .top-actions first paint ' + JSON.stringify(early.actions) + '   settled ' + JSON.stringify(late.actions));
  console.log('  #lang-dd     first paint ' + JSON.stringify(early.lang) + '   settled ' + JSON.stringify(late.lang));
  console.log('  .tiles top   at DOMContentLoaded ' + (early.tiles && early.tiles.top) + '   settled ' + (late.tiles && late.tiles.top));
  console.log('  layout shifts ' + JSON.stringify(shifts) + '   total ' + cls);

  ok(!!early.lang && early.lang.w > 0 && early.lang.h > 0, '#lang-dd is already laid out at first paint (not 0x0)');
  ok(!!early.header && !!late.header && early.header.h === late.header.h,
    'header.top height does not change after load (' + (early.header && early.header.h) + ' -> ' + (late.header && late.header.h) + ')');
  ok(!!early.actions && !!late.actions && early.actions.w === late.actions.w,
    '.top-actions width does not change after load (' + (early.actions && early.actions.w) + ' -> ' + (late.actions && late.actions.w) + ')');
  ok(!!early.tiles && !!late.tiles && early.tiles.top === late.tiles.top,
    'the tiles below the header do not move (' + (early.tiles && early.tiles.top) + ' -> ' + (late.tiles && late.tiles.top) + ')');
  ok(cls < CLS_LIMIT, 'cumulative layout shift on a throttled phone is under ' + CLS_LIMIT + ' (measured ' + cls + ')');
} finally {
  chrome.kill('SIGKILL');
  srv.close();
}

for (const n of notes) console.log('  ' + n);
if (fails.length) {
  console.error('\nFAILED ' + fails.length + ' check(s):');
  for (const f of fails) console.error('  FAIL ' + f);
  process.exit(1);
}
console.log('\nPASS: the header and everything below it hold still from first paint to settled load.');
