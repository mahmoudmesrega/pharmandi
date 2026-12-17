// Measures every shipped logo and writes company-pages/assets-logo-surface.json, the file the company
// page build reads to decide the tile surface.
//
// Run it by hand when logos change: it needs a browser to decode SVG and webp, so it is not part of the
// build. Nothing here is hand-labelled - the numbers come from the files themselves.
//
//   node scripts/logo-surface.mjs            (needs google-chrome and a static server on 8899 over dist/)
//
// What it records per logo file:
//   lum       mean relative luminance of the artwork, i.e. the pixels that differ from mid grey
//   cover     the artwork's share of the image box, which tells a baked background from a mark
//   white_ink whether the mark all but disappears on white
//   surface   "dark" when the mark is light artwork and belongs on the navy tile, else "light"
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const root = new URL('../', import.meta.url).pathname;
const logos = readdirSync(root + 'site/companies')
  .filter((f) => /\.(svg|webp|png|jpg)$/i.test(f))
  .map((f) => '/companies/' + f)
  .sort();

const page = `<!doctype html><meta charset=utf-8><title>lum</title><script>
const L=${JSON.stringify(logos)};
const load=(u)=>new Promise(r=>{const i=new Image();i.onload=()=>r(i);i.onerror=()=>r(null);i.src=u;});
const lin=(c)=>{c/=255;return c<=0.04045?c/12.92:Math.pow((c+0.055)/1.055,2.4);};
const meas=(img,bg)=>{const S=240;const c=document.createElement('canvas');c.width=S;c.height=S;const x=c.getContext('2d');
 x.fillStyle=bg;x.fillRect(0,0,S,S);
 const s=Math.min(S/img.width,S/img.height);const w=img.width*s,h=img.height*s;
 x.drawImage(img,(S-w)/2,(S-h)/2,w,h);
 const d=x.getImageData(0,0,S,S).data;const b=bg==='#808080'?[128,128,128]:[255,255,255];
 let art=0,sumL=0,light=0;
 for(let i=0;i<d.length;i+=4){
   if(Math.max(Math.abs(d[i]-b[0]),Math.abs(d[i+1]-b[1]),Math.abs(d[i+2]-b[2]))>12){
     art++;sumL+=0.2126*lin(d[i])+0.7152*lin(d[i+1])+0.0722*lin(d[i+2]);
     if(d[i]>245&&d[i+1]>245&&d[i+2]>245)light++;}}
 return {cover:art/(S*S)*100, lum:art?sumL/art:null, white:art?100*light/art:0};};
(async()=>{const out={};
 for(const u of L){const img=await load(u); if(!img){out[u]={err:1};continue;}
   const g=meas(img,'#808080'), w=meas(img,'#ffffff');
   out[u]={lum:g.lum===null?null:+g.lum.toFixed(3), cover:+g.cover.toFixed(1),
           white_ink:+(w.cover<0.2), surface:null};}
 window.__R=out; document.title='done';})();
</script>`;

// 17 Dec 2026: three marks measure as light artwork but read worse on white than on the navy tile,
// so they are kept on the navy tile by name. Without this list a re-run silently moved them to white.
const KEEP_DARK = {
  '/companies/arab-drug-company-for-pharmaceuticals-and-chemical-industries-adco-logo.webp': 'white wordmark, render contrast on white under 1.5',
  '/companies/globalpharma-logo.webp': 'white wordmark, render contrast on white under 1.5',
  '/companies/iol-chemicals-logo.webp': 'coloured mark that carries its own white background',
};

const DIR = '/tmp/logo-surface-profile-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox',
  '--disable-dev-shm-usage', '--user-data-dir=' + DIR, '--remote-debugging-port=9481', 'about:blank'], { stdio: 'ignore' });
for (let i = 0; i < 40; i++) { await sleep(250); try { const r = await fetch('http://127.0.0.1:9481/json/version'); if (r.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9481/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl); let id = 0; const pending = new Map();
const send = (m, p = {}) => new Promise((r) => { const mid = ++id; pending.set(mid, r); ws.send(JSON.stringify({ id: mid, method: m, params: p })); });
await new Promise((r, j) => { ws.onopen = r; ws.onerror = j; });
ws.onmessage = (ev) => { const m = JSON.parse(ev.data); if (m.id && pending.get(m.id)) { pending.get(m.id)(m.result); pending.delete(m.id); } };
await send('Page.enable');
const ev = async (e) => (await send('Runtime.evaluate', { expression: e, returnByValue: true, awaitPromise: true })).result.value;
writeFileSync(root + 'dist/_logo-surface.html', page);
await send('Page.navigate', { url: 'http://127.0.0.1:8899/_logo-surface.html' });
for (let i = 0; i < 80; i++) { await sleep(500); if (await ev('document.title') === 'done') break; }
const out = JSON.parse(await ev('JSON.stringify(window.__R||{})'));
for (const [k, v] of Object.entries(out)) {
  if (v.lum === null) continue;
  // light artwork, with no baked background, belongs on the navy tile; a mark that vanishes on white does too
  v.surface = (v.lum > 0.7 && v.cover <= 60) || v.white_ink ? 'dark' : 'light';
  if (KEEP_DARK[k]) { v.surface = 'dark'; v.flipped_by = KEEP_DARK[k]; }
}
writeFileSync(root + 'company-pages/assets-logo-surface.json', JSON.stringify(out, null, 1) + '\n');
console.log('logos measured', Object.keys(out).length,
  'dark', Object.values(out).filter((v) => v.surface === 'dark').length);
chrome.kill('SIGKILL');
