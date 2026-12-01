import { spawn } from 'node:child_process';
import { writeFileSync } from 'node:fs';
const base='http://127.0.0.1:8123/';
async function run(W,H,mobile,port,steps){
  const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--hide-scrollbars','--remote-debugging-port='+port,`--window-size=${W},${H}`,'about:blank'],{stdio:'ignore'});
  await new Promise(r=>setTimeout(r,8000));
  const tabs=await (await fetch(`http://127.0.0.1:${port}/json`)).json();
  const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
  let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m.result);delete pend[m.id]}};
  const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}))});
  const ev=async x=>(await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true})).result?.value;
  const sl=ms=>new Promise(r=>setTimeout(r,ms));
  const shot=async n=>{const s=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`/downloads/rv/${n}.png`,Buffer.from(s.data,'base64'))};
  await send('Page.enable');await send('Emulation.setDeviceMetricsOverride',{width:W,height:H,deviceScaleFactor:mobile?2:1,mobile});
  await steps({send,ev,sl,shot,nav:async u=>{await send('Page.navigate',{url:u});await sl(2500);}});
  ch.kill();
}
const out=[];
await run(1280,900,false,9381,async({ev,sl,shot,nav})=>{
  await nav(base+'#news'); await sl(1500); await shot('n1-news-en-d');
  out.push('cards: '+await ev(`document.querySelectorAll('.news-card').length`)+', with <img>: '+await ev(`document.querySelectorAll('.news-card .nimg img').length`)+', loaded ok: '+await ev(`[...document.querySelectorAll('.news-card .nimg img')].filter(i=>i.complete&&i.naturalWidth>0).length`)+', placeholders: '+await ev(`document.querySelectorAll('.news-card .nph').length`));
  await ev(`document.querySelector('.news-card').click()`); await sl(1200); await shot('n2-dialog-en-d');
  out.push('dialog open: '+await ev(`document.getElementById('news-dlg').open`)+' link: '+await ev(`document.getElementById('news-dlg-link').href`));
  await ev(`document.querySelector('#news-dlg [data-close]').click()`); await sl(300);
  out.push('closed: '+!(await ev(`document.getElementById('news-dlg').open`)));
  await ev(`document.querySelectorAll('.news-card')[1].click()`); await sl(800); await shot('n3-dialog-noimg-en-d');
});
await run(390,844,true,9382,async({ev,sl,shot,nav})=>{
  await nav(base+'#news'); await ev(`document.querySelector('[data-lang=ar]').click()`); await sl(1500); await shot('n4-news-ar-m');
  await ev(`document.querySelector('.news-card').click()`); await sl(1200); await shot('n5-dialog-ar-m');
});
console.log(out.join('\n'));
