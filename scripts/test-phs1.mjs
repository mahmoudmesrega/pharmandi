// PH-S1: each in-app route carries its own document title, in the visitor's language.
//   node scripts/test-phs1.mjs            the tree in site/
//   node scripts/test-phs1.mjs --before   the file as it was (git show HEAD~1:site/index.html)
//
// Before: all fifteen routes served one title, so a tab, a bookmark and a share all said the home
// page. After: the route's own label, and og:title / twitter:title follow it.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const before = process.argv.includes('--before');
const PORT = 8205, DBG = 9525;
let DIR = 'dist';
if (before) {
  DIR = mkdtempSync(join(tmpdir(), 'phs1-before-'));
  writeFileSync(join(DIR, 'index.html'), execSync('git show HEAD~1:site/index.html', { maxBuffer: 1 << 28, cwd: process.cwd() }));
}
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('no');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable');
let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };

await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` }); await sl(3000);
const home = await ev("document.title");
const routes = ['marketplace', 'production', 'quality', 'supplies', 'companies', 'jobs', 'apis', 'cvs', 'plans', 'about', 'contact', 'privacy'];
const seen = new Map();
for (const v of routes) {
  await ev(`location.hash='#${v}'`); await sl(350);
  const got = JSON.parse(await ev("JSON.stringify({title:document.title, og:(document.querySelector('meta[property=\\\"og:title\\\"]')||{}).content, tw:(document.querySelector('meta[name=\\\"twitter:title\\\"]')||{}).content, nav:(function(){var a=document.querySelector('nav.main a[href=\\\"#"+v+"\\\"]');return a?String(a.textContent).trim():'';})()})"));
  seen.set(v, got.title);
  ok(`#${v} has its own title`, got.title !== home && got.title.length > 3, got.title);
  ok(`#${v} og:title and twitter:title follow it`, got.og === got.title && got.tw === got.title, got.og);
  if (got.nav) ok(`#${v} title carries its nav label`, got.title.indexOf(got.nav) === 0, got.nav + ' / ' + got.title);
}
ok('no two routes share a title', new Set([...seen.values()]).size === seen.size, seen.size + ' routes');
await ev("location.hash='#home'"); await sl(350);
ok('going home restores the home title', (await ev("document.title")) === home, await ev("document.title"));
await ev("pmChooseLang('ar')"); await sl(900);
await ev("location.hash='#marketplace'"); await sl(400);
const ar = await ev("document.title");
ok('the title is in Arabic when the page is', /[\u0600-\u06FF]/.test(ar), ar);
await ev("pmChooseLang('en')"); await sl(600);
ok('switching back to English titles in English', !/[\u0600-\u06FF]/.test(await ev("document.title")), await ev("document.title"));
console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
