// A picture of the notice surface, and a check that it does not move the layout.
//   node /tmp/notice.mjs
const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
import os from 'node:os';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { createServer } from 'node:http';
import { writeFileSync, mkdirSync } from 'node:fs';
import { readFile as rf } from 'node:fs/promises';
import { extname, join } from 'node:path';

const DIR = REPO + '/site', OUT = path.join(os.tmpdir(), 'pm-ux');
mkdirSync(OUT, { recursive: true });
const MIME = { '.html': 'text/html; charset=utf-8', '.json': 'application/json', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp' };
const srv = createServer(async (q, r) => {
  let p = decodeURIComponent(q.url.split('?')[0]); if (p === '/') p = '/index.html';
  try { const b = await rf(join(DIR, p)); r.writeHead(200, { 'Content-Type': MIME[extname(p)] || 'application/octet-stream', 'Cache-Control': 'no-store' }); r.end(b); return; } catch { }
  r.writeHead(404); r.end('nope');
});
await new Promise(r => srv.listen(8191, '127.0.0.1', r));
const sl = ms => new Promise(r => setTimeout(r, ms));
const ch = spawn('google-chrome', ['--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars', '--remote-debugging-port=9511', '--window-size=1400,900', 'about:blank'], { stdio: 'ignore' });
await sl(5000);
const tabs = await (await fetch('http://127.0.0.1:9511/json')).json();
const ws = new WebSocket(tabs.find(t => t.type === 'page').webSocketDebuggerUrl);
await new Promise(r => ws.onopen = r);
let id = 0; const pend = {};
ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id && pend[m.id]) { pend[m.id](m.result); delete pend[m.id]; } };
const send = (m, p = {}) => new Promise(r => { const i = ++id; pend[i] = r; ws.send(JSON.stringify({ id: i, method: m, params: p })); });
const ev = async x => { const r = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (r && r.exceptionDetails) return 'EXC:' + String((r.exceptionDetails.exception || {}).description || '').slice(0, 200); return r.result && r.result.value; };
await send('Page.enable'); await send('Runtime.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:8191/index.html' });
await sl(4000);
const before = await ev("JSON.stringify({h:document.body.scrollHeight, y:window.scrollY})");
console.log('layout before:', before);
console.log('say:', await ev("pmSay(t('pm_action_failed')); 'shown'"));
await sl(600);
const after = await ev("JSON.stringify({h:document.body.scrollHeight, y:window.scrollY, text:document.getElementById('pm-notice').textContent, hidden:document.getElementById('pm-notice').hidden})");
console.log('layout after:', after);
const s = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 520, width: 1400, height: 380, scale: 1 } });
writeFileSync(join(OUT, 'notice-en.png'), Buffer.from(s.data, 'base64'));
console.log('saved', join(OUT, 'notice-en.png'));
console.log('ar:', await ev("LANG='ar'; applyLang(); pmSay(t('pm_action_failed')); 'ok'"));
await sl(600);
const s2 = await send('Page.captureScreenshot', { format: 'png', clip: { x: 0, y: 520, width: 1400, height: 380, scale: 1 } });
writeFileSync(join(OUT, 'notice-ar.png'), Buffer.from(s2.data, 'base64'));
console.log('saved', join(OUT, 'notice-ar.png'));
ch.kill('SIGKILL'); srv.close();
process.exit(0);
