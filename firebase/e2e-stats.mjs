import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('/downloads/rv',{recursive:true});
const base='http://127.0.0.1:8124/';
const P='pharmandi-test', AUTH='http://127.0.0.1:9099', FS='http://127.0.0.1:8085';
const srv=spawn('python3',['-m','http.server','8124','--bind','127.0.0.1'],{cwd:'/tmp/mainrepo/dist',stdio:'ignore'});
const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9372','--window-size=1280,800','about:blank'],{stdio:'ignore'});
await new Promise(r=>setTimeout(r,8000));
const tabs=await (await fetch('http://127.0.0.1:9372/json')).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
const sl=ms=>new Promise(r=>setTimeout(r,ms));
let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m.result);delete pend[m.id]}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}))});
const ev=async x=>{for(let i=0;i<5;i++){const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r&&!r.exceptionDetails)return r.result?.value;if(r&&r.exceptionDetails&&i>=1)return 'EXC:'+JSON.stringify(r.exceptionDetails.exception?.description||'').slice(0,200);await sl(800)}};

const shot=async n=>{const s=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`/downloads/rv/${n}.png`,Buffer.from(s.data,'base64'))};
await send('Page.enable');
const cfg={config:{apiKey:'fake-key',projectId:P,authDomain:'localhost'},emulator:{auth:AUTH,fs:['127.0.0.1',8085]},sendVerification:true,statsHosts:['127.0.0.1']};
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.PM_FB_CONFIG=${JSON.stringify(cfg)};`});
const nav=async u=>{await send('Page.navigate',{url:u});await sl(1500);for(let i=0;i<40&&!(await ev('!!window.BE'));i++)await sl(500);};
let pass=0,fail=0; const res=[];
const check=(n,ok,d='')=>{(ok?pass++:fail++);res.push((ok?'PASS ':'FAIL ')+n+(d?' | '+d:''));};
const tryp=async code=>await ev(`(async()=>{try{const r=await (${code});return 'OK:'+String(JSON.stringify(r)).slice(0,120)}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
const denied=s=>/permission-denied|Missing or insufficient/.test(s);
await nav(base+'?menu=b');
check('BE adapter loads with emulator config',await ev('!!window.BE'));
// UI sign-up Alice
const signup=async(n,e,p)=>{await ev(`document.getElementById('signin-btn').click()`);await sl(400);const t=await ev(`document.getElementById('auth-toggle')&&document.getElementById('su-name').offsetParent!==null`);if(!t){await ev(`document.getElementById('auth-toggle').click()`);await sl(300)}
 await ev(`document.getElementById('su-name').value=${JSON.stringify(n)};document.getElementById('em').value='${e}';document.getElementById('pw').value='${p}';document.getElementById('pw2').value='${p}';document.getElementById('email-form').requestSubmit()`);await sl(3000);};
const LOC='http://localhost:8124/', HOST='http://127.0.0.1:8124/';
const stats=async()=>{const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/stats`,{headers:{Authorization:'Bearer owner'}});const j=await r.json();return j.documents||[];};
// 1. admin set up on localhost (hostname not allowed => nothing counted)
await nav(LOC+'#news');
await ev(`window.location.hash='#jobs'`);await sl(800);
check('localhost visits are not counted',(await stats()).length===0);
await signup('Pharmandi Admin','admin@example.com','adminpass123');
const mUid=await ev('window.BE.uid()');
await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/admins/${mUid}`,{method:'PATCH',headers:{Authorization:'Bearer owner','content-type':'application/json'},body:JSON.stringify({fields:{email:{stringValue:'admin@example.com'}}})});
const oob=await (await fetch(`${AUTH}/emulator/v1/projects/${P}/oobCodes`)).json();
const vc=oob.oobCodes.filter(o=>o.email==='admin@example.com'&&o.requestType==='VERIFY_EMAIL').pop();await fetch(vc.oobLink);
await ev(`signOut()`);await sl(1000);await ev(`window.BE.signIn('admin@example.com','adminpass123')`);await sl(2500);
check('admin recognised',(await ev(`window.BE.isAdmin(window.BE.uid())`))===true);
await ev(`openOwnerDrawer(true)`);await sl(1200);
const empty=await ev(`document.getElementById('stats-box').innerText`);
check('empty state shown, no zeros',/No data yet/.test(empty)&&/pharmandi\.com/.test(empty)&&!/Page views/.test(empty),empty.slice(0,90));
await shot('an1-empty-state');
check('still nothing counted after admin session on localhost',(await stats()).length===0);
// 2. visits on an allowed host
await nav(HOST+'#news');await ev(`window.location.hash='#jobs'`);await sl(700);await ev(`window.location.hash='#news'`);await sl(1200);
const docs=await stats();
const f=docs[0]&&docs[0].fields;
check('stats doc created for today (UTC)',docs.length===1&&docs[0].name.endsWith(new Date().toISOString().slice(0,10)));
check('3 views, 1 visit counted',f&&f.views.integerValue==='3'&&f.visits.integerValue==='1',JSON.stringify(f&&{v:f.views,vi:f.visits}));
check('pages: news 2, jobs 1',f&&f.pages.mapValue.fields.news.integerValue==='2'&&f.pages.mapValue.fields.jobs.integerValue==='1');
check('source recorded as direct',f&&f.src.mapValue.fields.direct.integerValue==='1');
check('no personal fields stored',JSON.stringify(Object.keys(f).sort())==='["day","pages","src","views","visits"]');
// 3. admin sees numbers
await ev(`signOut()`);await sl(800);await ev(`window.BE.signIn('admin@example.com','adminpass123')`);await sl(2500);
await ev(`openOwnerDrawer(false);openOwnerDrawer(true)`);await sl(1500);
const dash=await ev(`document.getElementById('stats-box').innerText`);
check('dashboard shows visits/views/pages/sources',/Visits/.test(dash)&&/Page views/.test(dash)&&/news/.test(dash)&&/direct/.test(dash),dash.replace(/\n/g,' | ').slice(0,200));
await ev(`document.getElementById('stats-box').scrollIntoView()`);await sl(400);
await shot('an2-dashboard');
// 4. normal user cannot read
await ev(`signOut()`);await sl(800);
check('visitor cannot read stats',denied(await tryp(`window.BE.loadStats('2020-01-01')`)));
writeFileSync('/tmp/mainrepo/firebase/e2e-stats-results.txt',res.join('\n')+`\n\n${pass} pass, ${fail} fail\n`);
console.log(res.join('\n')+`\n${pass} pass, ${fail} fail`);
ch.kill();srv.kill();process.exit(0);
