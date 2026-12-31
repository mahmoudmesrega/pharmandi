// PH-27: the offline banner must not accuse a visitor whose connection is fine.
//   node scripts/test-ph27.mjs
//
// The finding: on first load the page could say "You are offline" while the connection was fine,
// because a Firestore read that came from the local cache - which is what every first paint does -
// was taken as proof that the device was cut off.
//
// The page keeps the answer in PMNET and decides in pmNetEval(). This test drives the real
// functions in the page, with a stubbed Firestore that hands it a cached snapshot and then a server
// one, and reads the DOM for the banner. It runs twice: once against site/, once against a copy of
// the page with the grace window taken out, which is the behaviour the finding describes - so the
// case is proved to fail without the fix, not only to pass with it.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf, writeFile, mkdir, mkdtemp } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { extname, join } from 'node:path';
import { tmpdir } from 'node:os';
import { WebSocket } from './lib/ws.mjs'; /* Node 20 has no WebSocket global; see the file */

/* 31 Dec 2026: this one drives the page's own functions in a browser, so it reads the source tree,
   which is what its second half has always done. It defaulted to /tmp/rep/site, a scratch copy that
   only ever existed on one machine. */
const DIR = process.env.PM_SITE_DIR || 'site';
const PORT = 8237, OLD_PORT = 8238, DBG = 9537;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };

// the page as the finding describes it: a cached read is taken as proof, with no grace window
const TMP = await mkdtemp(join(tmpdir(), 'ph27-'));
await mkdir(join(TMP, 'site'), { recursive: true });
const now = readFileSync(join(DIR, 'index.html'), 'utf8');
const old = now.replace(
  /      if\(!PMNET\.cacheTimer && !PMNET\.cacheOnly\)\{[\s\S]*?\},PMNET_GRACE\);\n      \}/,
  '      PMNET.cacheOnly=1; pmNetEval();\n');
if (old === now) { console.log('FAIL  the grace window PH-27 relies on is not in the page'); process.exit(1); }
await writeFile(join(TMP, 'site', 'index.html'), old);

const serve = (dir, port) => new Promise((res) => {
  const s = createServer(async (q, r) => {
    let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
    try { const b = await rf(join(dir, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
    r.writeHead(404); r.end('no');
  });
  s.listen(port, '127.0.0.1', () => res(s));
});
const s1 = await serve(DIR, PORT), s2 = await serve(join(TMP, 'site'), OLD_PORT);

const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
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

const setup = `(function(){
  window.BE = window.BE || {};
  window.PM_FB_CONFIG = window.PM_FB_CONFIG || {apiKey:'x'};
  window.PM_FS = { fs: {
    doc: function(){ return {}; },
    onSnapshot: function(ref, opts, cb){ window.__cb = cb; return function(){}; },
    onSnapshotsInSync: function(db, cb){ window.__sync = cb; return function(){}; }
  }, db: {} };
  PMNET = {seen:false, off:false, cacheOnly:0, cacheTimer:null};
  try{ pmNetWatch(); }catch(e){ return 'threw: '+e.message; }
  return 'ok';
})()`;
const banner = `(function(){
  var t=document.body.innerText||'';
  return JSON.stringify({ banner: /You are offline/.test(t), text: (t.match(/You are offline[^\\n]*/)||[''])[0].slice(0,80) });
})()`;

async function run(port, label) {
  await send('Page.navigate', { url: `http://127.0.0.1:${port}/index.html?t=${Date.now()}` });
  await sl(2200);
  const set = await ev(setup);
  if (set !== 'ok') return { error: set };
  // a cached snapshot arrives at first paint, then the listeners report they are in sync
  await ev(`window.__cb({metadata:{fromCache:true}}); window.__sync(); 1`);
  await sl(300);
  const early = JSON.parse(await ev(banner));
  // the server answers a moment later, well inside the grace window
  await ev(`window.__cb({metadata:{fromCache:false}}); 1`);
  await sl(300);
  const later = JSON.parse(await ev(banner));
  return { early, later, label };
}

// 1. the page we ship
{
  const r = await run(PORT, 'shipped');
  ok('a cached first read does not put the banner up', r.early && r.early.banner === false, JSON.stringify(r.early));
  ok('and the server answering afterwards keeps it down', r.later && r.later.banner === false, JSON.stringify(r.later));
}

// 2. the same page with the grace window removed - the behaviour the finding describes
{
  const r = await run(OLD_PORT, 'no-grace');
  ok('without the grace window the same cached read does put it up, so this case can fail',
    r.early && r.early.banner === true, JSON.stringify(r.early));
}

// 3. the honest other direction: a device that really is offline still gets told
{
  await send('Page.navigate', { url: `http://127.0.0.1:${PORT}/index.html?t=${Date.now()}2` });
  await sl(2200);
  await ev(setup);
  await ev(`PMNET.seen=true; PMNET.cacheOnly=1; pmNetEval(); 1`);
  await sl(200);
  const off = JSON.parse(await ev(banner));
  ok('a device that really is offline is told so', off.banner === true, JSON.stringify(off));
  await ev(`PMNET.cacheOnly=0; pmNetEval(); 1`);
  await sl(200);
  const back = JSON.parse(await ev(banner));
  ok('and the banner goes when the connection is back', back.banner === false, JSON.stringify(back));
}

// 4. the grace window is long enough to cover a slow first paint
{
  const src = readFileSync(join(DIR, 'index.html'), 'utf8');
  const m = src.match(/var PMNET_GRACE\s*=\s*(\d+)/);
  ok('the grace window is at least three seconds', !!m && Number(m[1]) >= 3000, m ? m[1] + 'ms' : 'not found');
}

console.log(fails ? `\n${fails} FAILED` : '\nall PH-27 checks passed');
try { ch.kill('SIGKILL'); } catch { }
s1.close(); s2.close();
process.exit(fails ? 1 : 0);
