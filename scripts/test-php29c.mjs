// PH-29c: the verification and reset mail follow the language the visitor reads the site in.
//   node scripts/test-php29c.mjs            the tree in site/
//   node scripts/test-php29c.mjs --before   the file as it was (git show HEAD~1:site/index.html)
//
// Firebase picks the mail template from auth.languageCode. The page never set it, so the SDK fell back
// to the browser's language: a person reading the site in Arabic with an English browser got English
// mail. This checks the value actually set on the real auth instance, in a real page.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { execSync } from 'node:child_process';
import { tmpdir } from 'node:os';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

const before = process.argv.includes('--before');
const PORT = 8210, DBG = 9530;
/* 31 Dec 2026: this drives the page and then reads its text for the shipped-code checks, and the build
   minifies that text into js/*.js, so it reads the source. */
let DIR = 'site';
if (before) {
  DIR = mkdtempSync(join(tmpdir(), 'php29c-before-'));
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
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=420,900', 'about:blank'], { stdio: 'ignore' });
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
const URL = `http://127.0.0.1:${PORT}/index.html`;
const waitBE = async () => { for (let i = 0; i < 60; i++) { if (await ev("typeof window.PM_MAIL_LANG==='function'")) return true; await sl(200); } return false; };

// ---- 1. no stored language: English ----
await send('Page.navigate', { url: URL }); await sl(3000);
await ev("localStorage.removeItem('pm_lang')");
await send('Page.reload'); await sl(4000);
const ready = await waitBE();
ok('the page exposes the language it will send mail in', ready === true);
ok('with no language chosen, mail goes out in English', ready === true && (await ev("window.PM_MAIL_LANG()")) === 'en', String(await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")));

// ---- 2. an Arabic reader ----
await ev("pmChooseLang('ar')"); await sl(900);
ok('switching to Arabic sets the mail language immediately', (await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")) === 'ar', String(await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")));
await send('Page.reload'); await sl(4000); await waitBE();
ok('a returning Arabic reader gets Arabic mail without switching again', (await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")) === 'ar', String(await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")));

// ---- 3. a language the site does not offer is refused, and the mail language stays put ----
/* 31 Dec 2026: this asked for German, which the site stopped offering - PM_LANG_CODES and LANGS are
   English and Arabic only. pmChooseLang('de') correctly does nothing, so the check was asserting a
   language the menu cannot produce. It now proves the refusal, which is the behaviour that matters. */
await ev("pmChooseLang('de')"); await sl(800);
ok('a language the site does not offer cannot change the mail language',
  (await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")) === 'ar',
  String(await ev("window.PM_MAIL_LANG && window.PM_MAIL_LANG()")) + ' | offered: ' + String(await ev("JSON.stringify(window.PM_LANG_CODES||null)")));
await ev("pmChooseLang('en')"); await sl(600);

// ---- 4. every send path refreshes it ----
const src = readFileSync(join(DIR, 'index.html'), 'utf8');
const sends = (src.match(/pmSyncMailLang\(\)/g) || []).length;
ok('all three send paths refresh the language before sending', sends >= 4, sends + ' call sites (helper, signUp, reset, resend)');
ok('the language follows the visitor\'s stored choice', /localStorage\.getItem\('pm_lang'\)/.test(src));

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
