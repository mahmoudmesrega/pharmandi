import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync } from 'node:fs';
mkdirSync('/downloads/rv2',{recursive:true});
const sl=ms=>new Promise(r=>setTimeout(r,ms));
const P='pharmandi-preview', AUTH='http://127.0.0.1:9099', FS='http://127.0.0.1:8085';
const H={'Content-Type':'application/json'};
const out=[];
const log=(...a)=>{const s=a.join(' ');out.push(s);console.log(s);};

const emu=spawn('npx',['--yes','firebase-tools@13','emulators:start','--config','firebase.emulator.json','--project',P,'--only','firestore,auth'],{cwd:'/home/sandbox/pharmandi/firebase',stdio:'ignore'});
let up=false;
for(let i=0;i<100;i++){
  try{ const a=await fetch(FS); const b=await fetch(AUTH); if(a.status<500 && b.status<500){up=true;break;} }catch(e){}
  await sl(1000);
}
log('emulator up:',up);
if(!up){ console.log(out.join('\n')); process.exit(1); }

const admin={'Authorization':'Bearer owner','Content-Type':'application/json'};
const put=async(coll,id,fields)=>{ const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${coll}?documentId=${id}`,{method:'POST',headers:admin,body:JSON.stringify({fields})}); return r.status; };

// seed the aggregate counters
const seed={pharmacy:34,medicine:12,science:9,technical:6,engineering:3,commerce:4,other:1};
for(const [k,v] of Object.entries(seed)) await put('cv_stats',k,{n:{integerValue:String(v)}});

// ---- rules test: a signed-in user submitting a CV bumps only its own qualification ----
const email=`p${Date.now()}@example.com`, pw='TestPass-123';
const su=await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`,{method:'POST',headers:H,body:JSON.stringify({email,password:pw,returnSecureToken:true})})).json();
const uid=su.localId, tok=su.idToken;
log('signed up:', !!uid);
const authH={'Authorization':`Bearer ${tok}`,'Content-Type':'application/json'};
const commit=async(writes)=>{ const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents:commit`,{method:'POST',headers:authH,body:JSON.stringify({writes})}); const j=await r.json().catch(()=>({})); return {status:r.status,err:j.error&&j.error.status}; };
const cvId='cv_'+Date.now();
const pub={fields:{applicantUid:{stringValue:uid},name:{stringValue:'Preview Candidate'},gov:{stringValue:'cairo'},city:{stringValue:'Cairo'},qual:{stringValue:'medicine'},exp:{stringValue:'1'},role:{stringValue:'Production pharmacist'},expText:{stringValue:'Preview record for the counters test.'},status:{stringValue:'pending'},ts:{integerValue:String(Date.now())}}};
const priv={fields:{applicantUid:{stringValue:uid},email:{stringValue:email},phone:{stringValue:'01000000000'},cvName:{stringValue:'x.pdf'},cvUrl:{stringValue:''},ts:{integerValue:String(Date.now())}}};
const docPath=c=>`projects/${P}/databases/(default)/documents/${c}`;
const full=(coll,id,f)=>({name:docPath(coll)+'/'+id,fields:f});
const before=await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/cv_stats/medicine`,{headers:admin})).json();
const n0=Number(before.fields.n.integerValue);
const okBatch=await commit([
  {update:full('cvs',cvId,pub.fields)},
  {update:full('cvs_private',cvId,priv.fields)},
  {update:full('cv_stats','medicine',{n:{integerValue:String(n0+1)},via:{stringValue:cvId}})},
]);
log('CV submit batch (cvs + private + counter):', okBatch.status, okBatch.err||'');
const after=await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/cv_stats/medicine`,{headers:admin})).json();
log('counter medicine', n0, '->', Number(after.fields.n.integerValue));
const inflate=await commit([{update:full('cv_stats','pharmacy',{n:{integerValue:'999'},via:{stringValue:cvId}})}]);
log('inflation attempt (should be 403):', inflate.status, inflate.err||'');
const noCv=await commit([{update:full('cv_stats','science',{n:{integerValue:'10'},via:{stringValue:'cv_not_mine'}})}]);
log('counter with no CV of mine (should be 403):', noCv.status, noCv.err||'');
const pubRead=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/cv_stats/pharmacy`);
log('public read of a counter doc (should be 200):', pubRead.status);
const cvRead=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/cvs/${cvId}`);
log('anonymous read of a CV (should be 403):', cvRead.status);

// ---- browser screenshots ----
const srv=spawn('python3',['-m','http.server','8124','--bind','127.0.0.1'],{cwd:'/home/sandbox/pharmandi/dist',stdio:'ignore'});
const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9372','--window-size=1280,800','about:blank'],{stdio:'ignore'});
await sl(8000);
const tabs=await (await fetch('http://127.0.0.1:9372/json')).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m.result);delete pend[m.id]}};
const send=(method,params={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method,params}))});
const ev=async x=>{for(let i=0;i<5;i++){const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r&&!r.exceptionDetails)return r.result?.value;await sl(700)}};
const shot=async n=>{const s=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`/downloads/rv2/${n}.png`,Buffer.from(s.data,'base64'));log('shot',n);};
const size=async(w,h)=>{await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<600});};
await send('Page.enable');
const cfg={config:{apiKey:'fake-key',projectId:P,authDomain:'localhost'},emulator:{auth:AUTH,fs:['127.0.0.1',8085]},sendVerification:false};
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.PM_FB_CONFIG=${JSON.stringify(cfg)};`});
const nav=async u=>{await send('Page.navigate',{url:u});await sl(2000);for(let i=0;i<40&&!(await ev('!!window.BE'));i++)await sl(500);};

await size(1280,800);
await nav('http://127.0.0.1:8124/#cvs'); await sl(2500);
log('BE ready:', await ev('!!window.BE'));
log('cv stats cells:', await ev('document.querySelectorAll("#cv-stats .cv-stat").length'));
log('cv stats text:', await ev('(document.getElementById("cv-stats")||{}).innerText||""'));
await shot('cv-counters-en');
await size(390,844); await sl(1200);
await shot('cv-counters-phone');

await size(1280,800);
await nav('http://127.0.0.1:8124/medicine-data.html'); await sl(3500);
log('medicine title:', await ev('document.title'));
log('medicine cards:', await ev('document.querySelectorAll("#dd-out article").length'));
log('medicine source:', await ev('(document.getElementById("dd-src")||{}).innerText||""'));
await shot('medicine-page-en');
await ev('document.getElementById("lang-btn").click()'); await sl(2000);
log('after AR toggle dir:', await ev('document.documentElement.dir'), 'cards:', await ev('document.querySelectorAll("#dd-out article").length'));
await shot('medicine-page-ar');
await ev('document.getElementById("lang-btn").click()'); await sl(1500);
await ev('(function(){var b=[].slice.call(document.querySelectorAll("[data-dd-tab]")).filter(function(x){return x.getAttribute("data-dd-tab")==="recalls"})[0]; b.click(); return 1})()'); await sl(3000);
log('recalls cards:', await ev('document.querySelectorAll("#dd-out article").length'));
await shot('medicine-page-recalls');
await size(390,844); await sl(1200);
await shot('medicine-page-phone');

await size(1280,800);
await nav('http://127.0.0.1:8124/'); await sl(1500);
log('home nav medicine href:', await ev('(function(){var a=[].slice.call(document.querySelectorAll("#mainnav a")).filter(function(x){return /Medicine/.test(x.textContent)})[0]; return a?a.getAttribute("href"):"none"})()'));
log('home has drugdata section:', await ev('!!document.getElementById("drugdata")'));

writeFileSync('/downloads/rv2/log.txt',out.join('\n'));
try{ws.close()}catch(e){}
srv.kill(); ch.kill(); emu.kill('SIGTERM');
await sl(1500);
process.exit(0);
