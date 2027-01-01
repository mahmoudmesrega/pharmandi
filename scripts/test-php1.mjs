// PH-P1: the eight machine dictionaries (zh hi fr es tr ko ja ru) load on demand.
//
//   node scripts/test-php1.mjs            # the repaired tree in site/ - all checks must pass
//   node scripts/test-php1.mjs --before   # the file as it was before the change (git HEAD~, or
//                                         # --rev <rev>) - shows the failing case
//
// Before the change the page carried 8 dictionaries of 468 keys each in every visitor's download:
// ~1.1 MB of HTML, all of it parsed on a phone before anything could be used, and no way to switch
// to one of those languages without the whole file already being there.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const before = process.argv.includes('--before');
const revArg = process.argv.indexOf('--rev');
const rev = revArg > -1 ? process.argv[revArg + 1] : 'HEAD~1';
const PORT = 8195, DBG = 9515;

/* 31 Dec 2026: this measured dist, a scratch copy of the source that no longer exists, so it
   reported the 2.69 MB source file as the first visitor's download. What a visitor downloads is the
   build, so the default is dist; pass PM_SITE_DIR to point it somewhere else. */
let DIR = process.env.PM_SITE_DIR || 'dist';
if (before) {
  DIR = mkdtempSync(join(tmpdir(), 'php1-before-'));
  writeFileSync(join(DIR, 'index.html'), execSync(`git show ${rev}:site/index.html`, { maxBuffer: 1 << 28, cwd: process.cwd() }));
}
/* 31 Dec 2026, CodeQL (uncontrolled object index): the extension comes from the request, so it is
   looked up in a Map and never used as a property name on an ordinary object. */
const MIME = new Map(Object.entries({ '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.json': 'application/json', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' }));
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME.get(extname(p)) || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('not found');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = new Map(); let reqs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
  if (m.method === 'Network.requestWillBeSent' && /pack\.js/.test(m.params.request.url)) reqs.push(m.params.request.url.split('/').pop());
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 300); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
const URL = `http://127.0.0.1:${PORT}/index.html`;
const waitFor = async (expr, ms = 8000) => { const t0 = Date.now(); while (Date.now() - t0 < ms) { if (await ev(expr) === true) return true; await sl(120); } return false; };

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };

// ---------- 1. what the first visitor downloads ----------
await ev("localStorage.clear()").catch(() => {});
reqs = [];
await send('Page.navigate', { url: URL }); await sl(3500);
const nav = await ev("JSON.stringify({bytes:performance.getEntriesByType('navigation')[0].decodedBodySize, lang:LANG, zhAtBoot:!!(I18N.zh&&I18N.zh.reqs_empty), frKeys:Object.keys(I18N.fr||{}).length, bodyLen:document.body.innerText.length})");
const n = JSON.parse(nav);
if (before) {
  ok('BEFORE: the page carries the eight dictionaries inline', n.zhAtBoot === true, 'I18N.zh populated at boot=' + n.zhAtBoot);
  ok('BEFORE: the first visitor downloads over 1 MB of HTML', n.bytes > 1000000, n.bytes + ' bytes');
  ok('BEFORE: no separate language file is requested', reqs.length === 0, 'pack requests=' + reqs.length);
} else {
  ok('the first visitor downloads well under 1 MB of HTML', n.bytes < 900000, n.bytes + ' bytes');
  ok('no machine dictionary is in the page at boot', n.zhAtBoot === false && n.frKeys < 20, 'frKeys=' + n.frKeys);
  ok('an English visitor never requests lang/pack.js', reqs.length === 0, 'pack requests=' + reqs.length);
  ok('the English page renders', n.lang === 'en' && n.bodyLen > 500, 'bodyLen=' + n.bodyLen);
}

// ---------- 2. switching to French: no blank page while the dictionary arrives ----------
reqs = [];
await ev("document.querySelector('#lang-dd .comp-dd-btn').click()");
await sl(150);
await ev("document.querySelector('#lang-dd [data-lang=\\\"ar\\\"]').click()");
const mid = JSON.parse(await ev("JSON.stringify({lang:LANG, bodyLen:document.body.innerText.length, head:document.body.innerText.slice(0,40).replace(/\\s+/g,' ')})"));
ok('the page is not blank during the switch', mid.bodyLen > 500, 'bodyLen=' + mid.bodyLen);
const gotAr = await waitFor("LANG==='ar' && !!(I18N.ar&&I18N.ar.reqs_empty) && document.body.innerText.length>200");
ok('Arabic renders with no dictionary to wait for', gotAr === true);
ok('no dictionary file is requested', reqs.length === 0, 'pack requests=' + reqs.length);
ok('the choice is remembered', (await ev("localStorage.getItem('pm_lang')")) === '"ar"');

// ---------- 3. a returning French visitor ----------
await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__at=[];document.addEventListener('DOMContentLoaded',function(){window.__at.push({when:'DOMContentLoaded',lang:LANG,docLang:document.documentElement.lang,packInPlace:!!(window.I18N&&I18N.fr&&I18N.fr.reqs_empty)});});" });
await send('Page.reload'); await sl(3500);
const back = JSON.parse(await ev("JSON.stringify(window.__at[0]||{})"));
ok('a returning visitor renders in the remembered language', back.lang === 'ar' && back.docLang === 'ar', JSON.stringify(back));
ok('and it needs no dictionary file at all', back.packInPlace === false);

// ---------- 4. Arabic switches with no fetch, and every one of the eight renders ----------
reqs = [];
await ev("pmChooseLang('ar')"); await sl(900);
const ar = JSON.parse(await ev("JSON.stringify({lang:LANG, dir:document.documentElement.dir, txt:t('reqs_empty'), stored:localStorage.getItem('pm_lang')})"));
ok('Arabic switches with no dictionary fetch', reqs.length === 0 && ar.lang === 'ar' && ar.dir === 'rtl' && ar.stored === '"ar"', JSON.stringify(ar));
ok('Arabic is translated', /[\u0600-\u06FF]/.test(ar.txt), ar.txt.slice(0, 30));

/* 18 Dec 2026: the eight machine dictionaries are gone with the pack. A language the site does not
   offer cannot be selected, and selecting it fetches nothing. */
const en = 'No requests yet. Add items to your cart and tap Request a quote.';
const beforePick = await ev('LANG');
await ev(`pmChooseLang('fr')`); await sl(700);
const frPick = JSON.parse(await ev(`JSON.stringify({lang:LANG, txt:t('reqs_empty')})`));
ok('a language the site does not offer cannot be chosen', frPick.lang === beforePick && frPick.txt !== en, frPick.lang);
ok('and choosing it fetches no dictionary', reqs.length === 0, 'requests=' + reqs.length);

// ---------- 5. the dictionary file is gone ----------
if (!before) {
  let gone = true;
  try { readFileSync(join(DIR, 'lang/pack.js')); gone = false; } catch (e) { }
  ok('lang/pack.js is not shipped any more', gone);
}

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
