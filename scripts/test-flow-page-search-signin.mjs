#!/usr/bin/env node
/* Section 7 flows that live in the page and need no account: the header search, and the
 * sign-in dialog's signed-out behaviour.
 *
 *   node scripts/test-flow-page-search-signin.mjs                  against dist/, the build of this tree
 *   PM_SITE_DIR=/path/to/built/site node scripts/test-flow-page-search-signin.mjs   against a build
 *
 * What this cannot do, and does not pretend to: a real sign-in, sign-out and email verification
 * need the live Firebase project and a real account. Those are named at the end of the output as
 * NOT TESTED rather than counted as passes.
 */
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

// The page the site actually serves. Defaulting to dist/ was wrong: dist/ is not in the repo, so a
// fresh clone served nothing and every check failed for the wrong reason.
const DIR = resolve(process.env.PM_SITE_DIR || 'dist'); // FE-13: the build of this tree, not a stale snapshot
const PORT = Number(process.env.PM_PAGE_PORT || 8271);
const DBG = Number(process.env.PM_PAGE_DEBUG || 9601);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  try { const b = await readFile(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); r.end(b); }
  catch { r.writeHead(404); r.end('not found'); }
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sleep = ms => new Promise(r => setTimeout(r, ms));
const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
  '--remote-debugging-port=' + DBG, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });

const results = [];
const check = (name, got, want, extra = '') => results.push({ name, got, want, ok: got === want, extra });
const notes = [];
try {
  let tabs = null;
  for (let i = 0; i < 40 && !tabs; i++) { await sleep(250); try { tabs = await (await fetch('http://127.0.0.1:' + DBG + '/json')).json(); } catch { } }
  if (!tabs) throw new Error('headless Chrome did not start');
  const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); const errors = [];
  ws.onmessage = e => {
    const m = JSON.parse(e.data);
    if (m.method === 'Runtime.exceptionThrown') errors.push(JSON.stringify(m.params.exceptionDetails).slice(0, 160));
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); }
  };
  const send = (method, params = {}) => new Promise(res => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  const ev = async expr => {
    const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
    if (r && r.exceptionDetails) return 'EXC:' + JSON.stringify(r.exceptionDetails).slice(0, 200);
    return r.result && r.result.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html' });
  await sleep(6000);

  /* ---- the header search ---- */
  /* 31 Dec 2026: the home page hides the header search box on purpose - the hero carries the search
     there (site/index.html line 2201, html header.top .searchbox{display:none}) - and the hero form
     copies its word into the header box, opens the section and runs the same search. This test used to
     type into the hidden header box and read a box nobody can see, so it measured nothing. It drives
     the hero search now, and it asserts the header box stays hidden on the home page. */
  check('the home page carries the search in the hero, and the header box stays hidden there',
    await ev(`(function(){
      var hq=document.getElementById('hp-q'), form=document.getElementById('hp-search');
      var hb=document.getElementById('search'); if(!hq||!form||!hb) return 'missing';
      var box=hb.closest('.searchbox');
      return getComputedStyle(box).display==='none';
    })()`), true);
  check('typing a word in the hero search and searching shows results',
    await ev(`(function(){
      var q=document.getElementById('hp-q'); q.value='tablet';
      document.getElementById('hp-search').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      return new Promise(function(r){setTimeout(function(){
        var b=document.getElementById('search-results');
        r(!!b&&b.offsetHeight>0&&(b.innerText||'').trim().length>0);},1600);});})()`), true);
  const hit = await ev("(document.getElementById('search-results')||{}).innerText||''");
  check('  and the results name what was searched for', /tablet/i.test(hit), true, hit.slice(0, 120));
  check('a word that matches nothing says so rather than showing an empty box',
    await ev(`(function(){
      var q=document.getElementById('hp-q'); q.value='zzzqqqxyz';
      document.getElementById('hp-search').dispatchEvent(new Event('submit',{bubbles:true,cancelable:true}));
      return new Promise(function(r){setTimeout(function(){
        var b=document.getElementById('search-results');
        r(!!b&&(b.innerText||'').trim().length>0);},1600);});})()`), true);

  /* ---- the sign-in dialog, signed out ---- */
  check('the account button opens the sign-in dialog',
    await ev(`(function(){var i=document.getElementById('search'); if(i){ i.value=''; i.dispatchEvent(new Event('input',{bubbles:true})); }
      var r=document.getElementById('search-results'); if(r) r.innerHTML='';
      var b=document.getElementById('signin-btn'); if(!b) return 'no button';
      b.click(); return document.getElementById('signin-dlg').open;})()`), true);
  check('the dialog offers Google and an email form',
    await ev("!!document.getElementById('google-btn') && !!document.getElementById('email-form')"), true);
  check('submitting an empty form does not sign anyone in and keeps the dialog open',
    await ev(`(function(){document.getElementById('auth-submit').click();
      return new Promise(function(r){setTimeout(function(){r(document.getElementById('signin-dlg').open && !document.getElementById('owner-bell').offsetParent);},400);});})()`), true);
  check('the page never shows the admin bell to a signed-out visitor',
    await ev("!document.getElementById('owner-bell').offsetParent"), true);
  check('no page error was raised during either flow', errors.length, 0, JSON.stringify(errors.slice(0, 2)));

  notes.push('NOT TESTED here: a real sign-in, sign-out, and email verification. They need the live Firebase project and a real account, and the standing rules forbid using one.');
  notes.push('NOT TESTED here: the admin approve/reject flow as its own flow test; firebase/security-tests.mjs covers it in the CI.');
} finally {
  chrome.kill('SIGKILL');
  srv.close();
}

let pass = 0;
for (const t of results) { if (t.ok) pass++; console.log(`${t.ok ? 'PASS' : 'FAIL'}  ${t.name}  expected ${t.want}, got ${t.got}${t.ok ? '' : '  ' + t.extra}`); }
for (const n of notes) console.log('  ' + n);
console.log(`${pass}/${results.length} passed`);
process.exit(pass === results.length ? 0 : 1);
