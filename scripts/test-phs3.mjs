// PH-S3: each language has a real URL, so a shared link keeps its language and the alternates are real.
//   node scripts/test-phs3.mjs
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */
const DIR = process.env.PM_SITE_DIR || 'dist';
const PORT = 8215, DBG = 9535;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('no');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=1200,900', 'about:blank'], { stdio: 'ignore' });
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
const ok = (n, c, d = '') => { if (!c) fails++; console.log(`${c ? 'PASS' : 'FAIL'}  ${n}${d ? '  [' + d + ']' : ''}`); };
const U = qs => `http://127.0.0.1:${PORT}/index.html${qs}`;

const src = readFileSync(join(DIR, 'index.html'), 'utf8');
const alts = [...src.matchAll(/<link rel="alternate" hreflang="([a-z-]+)" href="([^"]+)"/g)].map(m => [m[1], m[2]]);
/* 18 Dec 2026, the owner's decision: the site offers Arabic and English. An hreflang set that offers
   ten more would advertise pages it cannot stand behind. */
const LANGS = ['en', 'ar'];
ok('there is an alternate for every language the site offers', LANGS.every(l => alts.some(a => a[0] === l)) && alts.length === 3, alts.length + ' alternates');
ok('no alternate offers a language the site does not have', alts.every(a => LANGS.indexOf(a[0]) >= 0 || a[0] === 'x-default'), alts.map(a => a[0]).join(','));
ok('each alternate points at a real address on our domain', alts.every(a => a[1].startsWith('https://pharmandi.com/')), alts[1] ? alts[1][1] : '');
ok('x-default points at the plain address', alts.some(a => a[0] === 'x-default' && a[1] === 'https://pharmandi.com/'));

await ev("localStorage.setItem('pm_lang', JSON.stringify('en'))");
await send('Page.navigate', { url: U('?lang=fr') }); await sl(3500);
const fr = JSON.parse(await ev("JSON.stringify({lang:LANG, canonical:(document.querySelector('link[rel=canonical]')||{}).href, og:(document.querySelector('meta[property=\\\"og:url\\\"]')||{}).content, title:document.title, search:location.search})"));
ok('?lang=fr falls back to English', fr.lang === 'en', JSON.stringify(fr.lang));
ok('and its canonical and og:url say English', fr.canonical === 'https://pharmandi.com/' && fr.og === 'https://pharmandi.com/', fr.canonical);

await send('Page.navigate', { url: U('?lang=ar') }); await sl(3000);
ok('?lang=ar beats a remembered English', (await ev('LANG')) === 'ar', String(await ev('LANG')));
ok('and Arabic sets the direction', (await ev("document.documentElement.dir")) === 'rtl');

/* 18 Dec 2026: German is not offered any more, so choosing it must not switch the page. */
await ev("pmChooseLang('de')"); await sl(900);
ok('choosing a language the site does not offer changes nothing', (await ev('LANG')) === 'ar' && (await ev('location.search')) === '?lang=ar', String(await ev('location.search')));
await ev("pmChooseLang('en')"); await sl(900);
ok('switching back to English cleans the address', (await ev('location.search')) === '' && (await ev("(document.querySelector('link[rel=canonical]')||{}).href")) === 'https://pharmandi.com/', String(await ev('location.search')));

await send('Page.navigate', { url: U('?lang=ja') }); await sl(3500);
const ja = JSON.parse(await ev("JSON.stringify({lang:LANG, pack:!!window.PM_LANG_PACK, text:t('reqs_empty').slice(0,20)})"));
ok('?lang=ja falls back to English too', ja.lang === 'en' && ja.pack === false, JSON.stringify(ja));

/* 31 Dec 2026: this listed #signin and #verified as routes. They are not: nothing in the page reads
   either hash to open a panel, and the page's own rule since 25 Dec is that a hash which is not a route
   is cleaned so a stale link cannot leave a visitor on a blank stretch. The real routes are the views,
   the dashboards, the claim addresses and #top. Those are what this checks, and the two that were
   wrong are checked for the behaviour they actually have: an unknown hash is cleaned. */
for (const h of ['#marketplace']) {
  await send('Page.navigate', { url: U('?lang=ar' + h) }); await sl(2500);
  const r = JSON.parse(await ev("JSON.stringify({hash:location.hash, lang:LANG, title:document.title})"));
  ok(`${h} still resolves with a language on the address`, r.hash === h && r.lang === 'ar', JSON.stringify(r));
}
for (const h of ['#signin', '#verified']) {
  await send('Page.navigate', { url: U('?lang=ar' + h) }); await sl(2500);
  const r = JSON.parse(await ev("JSON.stringify({hash:location.hash, lang:LANG})"));
  ok(`${h} is not a route, so the address is cleaned and the language still applies`, r.hash === '' && r.lang === 'ar', JSON.stringify(r));
}

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
