// PH-A1: three accessibility items that a Lighthouse 100 does not cover.
//   node scripts/test-pha1.mjs
//   1. the language selector's label is in the reader's language, not always English
//   2. a dialog takes focus when it opens and gives it back when it closes
//   3. a form error is announced and tied to the fields it is about
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */
const DIR = process.env.PM_SITE_DIR || 'dist';
const PORT = 8213, DBG = 9533;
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
await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html` }); await sl(3000);

const en = await ev("document.querySelector('#lang-dd .comp-dd-btn').getAttribute('aria-label')");
ok('the language selector is labelled in English for an English reader', /Language:/.test(String(en)), String(en));
await ev("pmChooseLang('ar')"); await sl(900);
const ar = await ev("document.querySelector('#lang-dd .comp-dd-btn').getAttribute('aria-label')");
ok('and in Arabic for an Arabic reader', /[\u0600-\u06FF]/.test(String(ar)), String(ar));
await ev("pmChooseLang('en')"); await sl(700);

await ev(`(function(){
  var t=document.querySelector('#lang-dd .comp-dd-btn');
  window.__trig=t; if(t&&t.focus) t.focus();
  openSignin('signin');
  window.__inside=!!(document.getElementById('signin-dlg').contains(document.activeElement));
  document.getElementById('signin-dlg').close();
  return 'done';
})()`);
await sl(400);
const inside = await ev("window.__inside");
const back = await ev("document.activeElement===window.__trig");
ok('a dialog takes focus when it opens', inside === true, String(inside));
ok('focus returns to what opened it when it closes', back === true, String(back));

const err = JSON.parse(await ev(`JSON.stringify((function(){
  openSignin('signup');
  authMsg('pw_min',false);
  var d=document.getElementById('signin-done');
  var form=document.querySelector('#signin-dlg form');
  var ins=[].slice.call(form.querySelectorAll('input'));
  var bad={live:d.getAttribute('aria-live'), role:d.getAttribute('role'), invalid:ins.map(function(i){return i.getAttribute('aria-invalid');}), desc:ins.map(function(i){return i.getAttribute('aria-describedby');})};
  authMsg('welco',true);
  var cleared={invalid:ins.map(function(i){return i.getAttribute('aria-invalid');}), live:d.getAttribute('aria-live')};
  document.getElementById('signin-dlg').close();
  return {bad:bad, cleared:cleared};
})())`));
ok('a failure is announced assertively', err.bad.live === 'assertive' && err.bad.role === 'status', String(err.bad.live));
ok('the fields the failure is about are marked invalid', err.bad.invalid.length > 0 && err.bad.invalid.every(v => v === 'true'), JSON.stringify(err.bad.invalid));
ok('the fields point at the message', err.bad.desc.every(v => v === 'signin-done'), JSON.stringify(err.bad.desc));
ok('a success clears the invalid state', err.cleared.invalid.every(v => v === null) && err.cleared.live === 'polite', JSON.stringify(err.cleared));

console.log(fails ? `\n${fails} check(s) failed` : '\nall checks passed');
ch.kill('SIGKILL'); srv.close(); process.exit(fails ? 1 : 0);
