// Proves the page survives a missing or half-arrived script, and that nothing changes when all of them load.
//
//   node scripts/test-script-load.mjs
//
// The fault this covers is the one the independent auditor hit on 18 Dec: one script file (p5, which holds
// I18N, t and itInit) did not arrive whole on a cold deep-link load, four ReferenceErrors followed, and the
// APIs section rendered with no message at all. Three loads are driven here against the build in dist/:
// a clean one, one where the file is refused, and one where it is served truncated - the last is the
// auditor's exact case, because a truncated script fires load and no error event.
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, join, resolve } from 'node:path';

const DIST = resolve(process.env.DIST_DIR || 'dist');
const PORT = 8391;
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.woff2': 'font/woff2', '.xml': 'application/xml', '.txt': 'text/plain' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/') p = '/index.html';
  try { const b = await readFile(join(DIST, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream' }); r.end(b); }
  catch { r.writeHead(404); r.end('not found'); }
});
await new Promise((r) => srv.listen(PORT, '127.0.0.1', r));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const page = await readFile(join(DIST, 'index.html'), 'utf8');
const scriptTag = page.match(/src="(\/js\/p5(?:\.[a-f0-9]+)?\.js)"/);
if (!scriptTag) { console.error('FAIL: the page has no p5 script tag'); process.exit(1); }
const P5 = scriptTag[1];
const p5bytes = await readFile(join(DIST, P5));

const AR = 'لم يُحمَّل جزء من الصفحة. حدّث الصفحة.';
const EN = 'Part of the page did not load. Reload to try again.';

async function load({ mode, lang = 'ar' }) {
  const DBG = 9800 + Math.floor(Math.random() * 150);
  const chrome = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=' + DBG, '--window-size=1280,900', 'about:blank'], { stdio: 'ignore' });
  let tabs = null;
  for (let i = 0; i < 60 && !tabs; i++) { await sleep(250); try { tabs = await (await fetch('http://127.0.0.1:' + DBG + '/json')).json(); } catch { } }
  const ws = new WebSocket(tabs.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
  let id = 0; const pend = new Map(); const errors = [];
  const send = (method, params = {}) => new Promise((res) => { const i = ++id; pend.set(i, res); ws.send(JSON.stringify({ id: i, method, params })); });
  ws.onmessage = async (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
    if (m.method === 'Runtime.exceptionThrown') { const d = m.params.exceptionDetails; errors.push((d.exception && (d.exception.description || d.exception.value)) || d.text); }
    if (m.method === 'Fetch.requestPaused') {
      const p = m.params;
      if (mode === 'block') await send('Fetch.failRequest', { requestId: p.requestId, errorReason: 'Failed' });
      else if (mode === 'truncate') {
        const half = p5bytes.subarray(0, Math.floor(p5bytes.length * 0.45));
        await send('Fetch.fulfillRequest', { requestId: p.requestId, responseCode: 200, responseHeaders: [{ name: 'Content-Type', value: 'text/javascript' }], body: half.toString('base64') });
      } else await send('Fetch.continueRequest', { requestId: p.requestId });
    }
  };
  const ev = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); return r.result && r.result.value; };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Fetch.enable', { patterns: [{ urlPattern: '*' + P5, requestStage: 'Request' }] });
  await send('Page.navigate', { url: 'http://127.0.0.1:' + PORT + '/index.html?lang=' + lang + '#apis' });
  await sleep(9000);
  const out = {
    mode,
    notice: await ev("(()=>{const n=document.getElementById('pm-notice'); if(!n) return null; const cs=getComputedStyle(n); return {hidden:n.hidden, display:cs.display, visible:cs.display!=='none'&&!n.hidden, text:(n.textContent||'').trim()};})()"),
    companies: await ev("document.querySelectorAll('article.cocard').length"),
    grid: await ev("(document.querySelector('#api-grid')||{}).innerText||''"),
    lang: await ev('document.documentElement.lang'),
    errors,
  };
  ws.close(); chrome.kill();
  return out;
}

let fails = 0;
const check = (name, ok, detail) => { console.log((ok ? 'PASS ' : 'FAIL ') + name + (detail ? ' :: ' + detail : '')); if (!ok) fails++; };

const clean = await load({ mode: 'clean' });
check('clean load shows no notice', clean.notice && clean.notice.visible === false, JSON.stringify(clean.notice));
check('clean load has no uncaught error', clean.errors.length === 0, clean.errors.join(' | ').slice(0, 300));
check('clean load renders the directory', clean.companies === 160, 'cards=' + clean.companies);
check('clean load renders the APIs section', clean.grid.length > 20, JSON.stringify(clean.grid.slice(0, 80)));

const blocked = await load({ mode: 'block' });
check('blocked script shows the notice', !!(blocked.notice && blocked.notice.visible), JSON.stringify(blocked.notice));
check('blocked script notice is in the page language', !!(blocked.notice && blocked.notice.text === AR), JSON.stringify(blocked.notice && blocked.notice.text));
check('blocked script leaves the rest of the page working', blocked.companies === 160, 'cards=' + blocked.companies);

const truncated = await load({ mode: 'truncate' });
check('truncated script shows the notice (the auditor case)', !!(truncated.notice && truncated.notice.visible), JSON.stringify(truncated.notice));
check('truncated script notice is in the page language', !!(truncated.notice && truncated.notice.text === AR), JSON.stringify(truncated.notice && truncated.notice.text));

const english = await load({ mode: 'truncate', lang: 'en' });
check('english page gets the english notice', !!(english.notice && english.notice.text === EN), JSON.stringify(english.notice && english.notice.text));

console.log('');
console.log(fails === 0 ? 'ALL PASS' : fails + ' FAILED');
srv.close();
process.exit(fails === 0 ? 0 : 1);
