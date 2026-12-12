// PH-P4: is the Firestore SDK needed on a visit that never reads the database?
//   node scripts/test-php4.mjs [--label before|after]
//
// Three measurements, taken the same way each time, against the build in dist/:
//   1. a visit that never signs in and never opens a data view: is firebase-firestore.js fetched,
//      is a Firestore instance created, is an IndexedDB database opened
//   2. when does window.BE appear, so a signed-in visitor's header is not delayed (proxy: no test
//      account is used, so this measures the SDK boot, not the signed-in header itself)
//   3. a cold data view: from a fresh page, open #apis and time it until the first supplier row is
//      on screen - the number a deferral must not make worse
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';

const label = process.argv.includes('--label') ? process.argv[process.argv.indexOf('--label') + 1] : 'build';
const DIR = process.env.PM_SITE_DIR || '/tmp/rep/dist';
const PORT = 8204, DBG = 9524;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.json': 'application/json' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('no');
});
await new Promise(r => srv.listen(PORT, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', `--remote-debugging-port=${DBG}`, '--window-size=390,844', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch(`http://127.0.0.1:${DBG}/json`)).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {}; let reqs = [];
ws.onmessage = e => {
  const m = JSON.parse(e.data);
  if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; return; }
  if (m.method === 'Network.requestWillBeSent') reqs.push(m.params.request.url);
};
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable'); await send('Network.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 1.75, mobile: true });
const URL = `http://127.0.0.1:${PORT}/index.html`;

// ---- 1. a plain visit ----
reqs = [];
await send('Page.navigate', { url: URL }); await sl(6000);
const sdk = reqs.filter(u => /firebasejs/.test(u)).map(u => u.split('/').pop());
const state = JSON.parse(await ev("JSON.stringify({be:typeof window.BE, pmfs:!!window.PM_FS, dbs:(window.indexedDB&&indexedDB.databases)?'checked':'na'})"));
let dbs = [];
if (state.dbs === 'checked') dbs = await ev("indexedDB.databases().then(function(d){return JSON.stringify(d.map(function(x){return x.name;}))})");
console.log(`[${label}] 1. plain visit: firebase files fetched = ${sdk.join(', ') || 'none'}; window.PM_FS = ${state.pmfs}; BE = ${state.be}; indexedDB = ${typeof dbs === 'string' ? dbs : 'n/a'}`);

// ---- 2. when does BE appear (a signed-in visitor's header depends on it) ----
const t = await ev("JSON.stringify(window.__beAt||null)");
await send('Page.addScriptToEvaluateOnNewDocument', { source: "window.__beAt=null;(function w(){if(window.BE){window.__beAt=Math.round(performance.now());return;}setTimeout(w,10);})();" });
reqs = [];
const t0 = Date.now();
await send('Page.reload'); await sl(6000);
const beAt = await ev("window.__beAt");
console.log(`[${label}] 2. window.BE ready at ${beAt} ms after navigation start (measured from a cold reload)`);

// ---- 3. a cold data view ----
await send('Page.navigate', { url: URL }); await sl(2500);
const view = await ev(`(async function(){
  var t0=performance.now();
  location.hash='#apis';
  for(var i=0;i<200;i++){
    var g=document.getElementById('api-grid');
    if(g && g.children.length>0) return JSON.stringify({ms:Math.round(performance.now()-t0), rows:g.children.length});
    await new Promise(function(r){setTimeout(r,25);});
  }
  return JSON.stringify({ms:-1, rows:0});
})()`);
console.log(`[${label}] 3. cold #apis: first supplier row after ${view}`);
ch.kill('SIGKILL'); srv.close(); process.exit(0);
