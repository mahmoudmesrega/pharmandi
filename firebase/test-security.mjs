import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, openSync } from 'node:fs';
mkdirSync('/downloads/rv3',{recursive:true});
const sl=ms=>new Promise(r=>setTimeout(r,ms));
const P='pharmandi-sec', AUTH='http://127.0.0.1:9099', FS='http://127.0.0.1:8085';
const out=[]; const log=(...a)=>{const s=a.join(' ');out.push(s);console.log(s);};
const fails=[]; let oks=0; const expect=(label,actual,want)=>{const ok=String(actual)===String(want); if(ok) oks++; else fails.push(label+' -> '+actual+' (want '+want+')'); console.log((ok?'PASS ':'FAIL ')+label+': '+actual+(ok?'':' (want '+want+')'));};
const H={'Content-Type':'application/json'};
const emu=spawn('npx',['--yes','firebase-tools@13','emulators:start','--config','firebase.emulator.json','--project',P,'--only','firestore,auth','--debug'],{cwd:'/home/sandbox/pharmandi/firebase',stdio:['ignore',openSync('/downloads/rv3/emu.log','w'),openSync('/downloads/rv3/emu.log','a')]});
let up=false;
for(let i=0;i<100;i++){ try{ const a=await fetch(FS); const b=await fetch(AUTH); if(a.status<500&&b.status<500){up=true;break;} }catch(e){} await sl(1000); }
log('emulator up:',up); if(!up) process.exit(1);
const admin={'Authorization':'Bearer owner','Content-Type':'application/json'};
const put=async(coll,id,fields)=>{ const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${coll}?documentId=${id}`,{method:'POST',headers:admin,body:JSON.stringify({fields})}); return r.status; };
const signin=async(email)=>{ const r=await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=fake`,{method:'POST',headers:H,body:JSON.stringify({email,password:'TestPass-123',returnSecureToken:true})})).json(); return {uid:r.localId,tok:r.idToken}; };
const patch=async(coll,id,fields)=>{ const mask=Object.keys(fields).map(k=>'updateMask.fieldPaths='+k).join('&'); const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${coll}/${id}?${mask}`,{method:'PATCH',headers:admin,body:JSON.stringify({fields})}); return r.status; };
const signup=async(email)=>{ const r=await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake`,{method:'POST',headers:H,body:JSON.stringify({email,password:'TestPass-123',returnSecureToken:true})})).json(); return {uid:r.localId,tok:r.idToken}; };
const verify=async(uid)=>{ const r=await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${P}/accounts:update`,{method:'POST',headers:{Authorization:'Bearer owner','Content-Type':'application/json'},body:JSON.stringify({localId:uid,emailVerified:true})}); return r.status; };
const commit=async(tok,writes)=>{ const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents:commit`,{method:'POST',headers:{Authorization:`Bearer ${tok}`,'Content-Type':'application/json'},body:JSON.stringify({writes})}); const j=await r.json().catch(()=>({})); return {status:r.status,err:j.error&&j.error.status}; };
const doc=(coll,id,fields)=>({name:`projects/${P}/databases/(default)/documents/${coll}/${id}`,fields});
const S=(v)=>({stringValue:v}), N=(v)=>({integerValue:String(v)}), B=(v)=>({booleanValue:v});
const UPLOAD='https://pharmandi-upload.pharmandi9.workers.dev';

const applier=await signup('applicant@example.com');
// Wave 1, PHM-003 part 2: every write now needs a verified email. Verify the poster and take a
// fresh token, the same state the site is in after the candidate clicks the link we send them.
await verify(applier.uid); applier.tok=(await signin('applicant@example.com')).tok;
const company=await signup('company@example.com');
const boss=await signup('admin@example.com'); log('admin verify:', await verify(boss.uid)); const boss2=await signin('admin@example.com');
await put('admins',boss.uid,{});
await put('accounts',company.uid,{verified:B(true),company:S('Verified Co'),plan:S('free')});
log('accounts seeded');

// 1. applications
const poisoned=await commit(applier.tok,[{update:doc('applications','a1',{applicantUid:S(applier.uid),applicantName:S('A'),applicantEmail:S('a@example.com'),job:S('Job'),co:S('Co'),cv:S('cv.pdf'),cvUrl:S('https://evil.example/x.pdf'),ts:N(Date.now())})}]);
expect('1a application with foreign cvUrl', poisoned.status, 403);
const own=await commit(applier.tok,[{update:doc('applications','a2',{applicantUid:S(applier.uid),applicantName:S('A'),applicantEmail:S('a@example.com'),job:S('Job'),co:S('Co'),cv:S('cv.pdf'),cvUrl:S(`${UPLOAD}/file/cv/${applier.uid}/1234-abcd.pdf`),ts:N(Date.now())})}]);
expect('1b application with own worker cvUrl', own.status, 200);

// 2. cvs create
const cvId='cv1';
const pubOk={applicantUid:S(applier.uid),name:S('Preview Candidate'),gov:S('cairo'),city:S('Cairo'),qual:S('medicine'),qualOther:S(''),exp:S('1'),role:S('Production pharmacist'),expText:S('x'),hasCv:B(true),cvUrl:S(`${UPLOAD}/file/cv/${applier.uid}/cv1.pdf`),status:S('pending'),ts:N(Date.now())};
const priv={applicantUid:S(applier.uid),email:S('a@example.com'),phone:S('0100'),cvName:S('cv.pdf'),cvUrl:S(`${UPLOAD}/file/cv/${applier.uid}/cv1.pdf`),ts:N(Date.now())};
const cvsOk=await commit(applier.tok,[{update:doc('cvs',cvId,pubOk)},{update:doc('cvs_private',cvId,priv)},{update:doc('cv_stats','medicine',{n:N(1),via:S(cvId)})}]);
expect('2a CV create with exact keys + counter', cvsOk.status, 200);
const extra=Object.assign({},pubOk,{sneaky:S('x')});
const cvsExtra=await commit(applier.tok,[{update:doc('cvs','cv2',extra)}]);
expect('2b CV create with an extra field', cvsExtra.status, 403);
const badUrl=Object.assign({},pubOk,{cvUrl:S('https://evil.example/cv.pdf')});
const cvsBad=await commit(applier.tok,[{update:doc('cvs','cv3',badUrl)}]);
expect('2c CV create with a foreign cvUrl', cvsBad.status, 403);

// 3. requests
const reqOk=await commit(applier.tok,[{update:doc('requests','r1',{requesterUid:S(applier.uid),requesterName:S('A'),requesterEmail:S('a@example.com'),items:{arrayValue:{values:[S('item 1'),S('item 2')]}},ts:N(Date.now())})}]);
expect('3a quote request', reqOk.status, 200);

// 4. ads
const day=new Date().toISOString().slice(0,10);
await put('counters','pendingGlobal',{count:N(0)});
const jobAd={kind:S('job'),company:S('Co'),companyKey:S('co'),contact:S('c@example.com'),title:S('Production pharmacist'),desc:S('Full description'),location:S('Cairo'),cat:S('pharma'),emp:S('full'),logo:{nullValue:null},cond:{nullValue:null},price:{nullValue:null},status:S('pending'),owner:S('a@example.com'),ownerUid:S(applier.uid),day:S(day)};
const adBatch=(adId,ad,ck,pending,dayN)=>[
  {update:doc('ads',adId,ad)},
  {update:doc('counters','pendingGlobal',{count:N(pending)})},
  {update:doc('counters','adDay_'+ck+'_'+day,{count:N(dayN)})},
  {transform:{document:`projects/${P}/databases/(default)/documents/counters/lastAd_${ck}`,fieldTransforms:[{fieldPath:'ts',setToServerValue:'REQUEST_TIME'}]}},
];
const adOk=await commit(applier.tok,adBatch('ad1',jobAd,'co',1,1));
expect('4a normal job ad', adOk.status, 200);
const adExtra=Object.assign({},jobAd,{sneaky:S('x')});
const adBad=await commit(applier.tok,adBatch('ad2',adExtra,'co',2,2));
expect('4b job ad with an extra field', adBad.status, 403);
const machAd={kind:S('machine'),section:S('production'),cat:S('machines'),cond:S('used'),company:S('Co'),companyKey:S('co2'),contact:S('c@example.com'),title:S('Fette press'),desc:S('Used press'),location:S('Cairo'),price:{integerValue:'1000'},cur:S('USD'),images:{arrayValue:{values:[S(`${UPLOAD}/file/photo/2026/12/a.png`),S(`${UPLOAD}/file/photo/2026/12/b.png`),S(`${UPLOAD}/file/photo/2026/12/c.png`)]}},status:S('pending'),owner:S('a@example.com'),ownerUid:S(applier.uid),day:S(day)};
const machOk=await commit(applier.tok,adBatch('ad3',machAd,'co2',2,1));
expect('4c machine ad with 3 images', machOk.status, 200);
const adLogo=Object.assign({},jobAd,{logo:S('data:image/png;base64,'+'A'.repeat(400))});
const logoBad=await commit(applier.tok,adBatch('ad4',adLogo,'co3',3,1));
expect('4d job ad with an inline data-URL logo', logoBad.status, 403);

// 5. CV read path
const readDoc=async(tok,coll,id)=>{ const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/${coll}/${id}`,{headers:{Authorization:`Bearer ${tok}`}}); return r.status; };
expect('5a company reads a PENDING cv', await readDoc(company.tok,'cvs','cv1'), 403);
expect('5b company reads its private half while pending', await readDoc(company.tok,'cvs_private','cv1'), 403);
expect('approve cv1', await patch('cvs','cv1',{status:S('approved')}), 200);
expect('5c company reads the APPROVED cv', await readDoc(company.tok,'cvs','cv1'), 200);
expect('5d company reads the APPROVED private half', await readDoc(company.tok,'cvs_private','cv1'), 200);
const stranger=await signup('stranger@example.com');
expect('5e unverified signed-in user reads it', await readDoc(stranger.tok,'cvs','cv1'), 403);
expect('5f admin reads it', await readDoc(boss2.tok,'cvs','cv1'), 200);
expect('5g owner reads own pending CV', await readDoc(applier.tok,'cvs','cv1'), 200);

// 6. counters
const inflate=await commit(applier.tok,[{update:doc('cv_stats','pharmacy',{n:N(999),via:S('cv1')})}]);
expect('6a counter inflation', inflate.status, 403);
const pubRead=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/cv_stats/medicine`);
expect('6b public read of a counter', pubRead.status, 200);

// 7. cv_stats exactly as the page writes it: setDoc merge + FieldValue.increment(1)
const incWrite=(qual,cvId)=>({update:{name:`projects/${P}/databases/(default)/documents/cv_stats/${qual}`,fields:{via:S(cvId)}},updateMask:{fieldPaths:['via']},updateTransforms:[{fieldPath:'n',increment:{integerValue:'1'}}]});
const privFor=(via)=>Object.assign({},priv,{cvUrl:S(`${UPLOAD}/file/cv/${applier.uid}/${via}.pdf`)});
const cvFor=(via,qual,name)=>[ {update:doc('cvs',via,Object.assign({},pubOk,{name:S(name),qual:S(qual)}))}, {update:doc('cvs_private',via,privFor(via))} ];
const counterN=async(qual)=>{ const d=await (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/cv_stats/${qual}`)).json(); return (d.fields&&d.fields.n&&d.fields.n.integerValue)||'missing'; };

// 7a a genuinely new CV plus an increment on a counter that does not exist yet
expect('7a new CV + increment on an EMPTY counter', (await commit(applier.tok,[...cvFor('cv7a','pharmacy','Candidate P'),incWrite('pharmacy','cv7a')])).status, 200);
expect('7a pharmacy counter after', await counterN('pharmacy'), '1');
// 7b a genuinely new CV plus an increment on an EXISTING counter (medicine is at 1 from 2a)
expect('7b new CV + increment on an EXISTING counter', (await commit(applier.tok,[...cvFor('cv7b','medicine','Candidate M'),incWrite('medicine','cv7b')])).status, 200);
expect('7b medicine counter after', await counterN('medicine'), '2');
// 7c increment alone, reusing a CV that already exists (cv1) - the inflation hole
expect('7c increment alone on an existing own CV', (await commit(applier.tok,[incWrite('medicine','cv1')])).status, 403);
// 7d replay against a CV created by an earlier batch (cv7a)
expect('7d replay on a CV from an earlier batch', (await commit(applier.tok,[incWrite('pharmacy','cv7a')])).status, 403);
// 7e a genuinely new CV still moves its own counter (science is empty)
expect('7e genuine new CV increments', (await commit(applier.tok,[...cvFor('cv7e','science','Candidate S'),incWrite('science','cv7e')])).status, 200);
// 7f a new CV of one qualification against another qualification's counter
expect('7f new CV with a mismatched counter', (await commit(applier.tok,[...cvFor('cv7f','technical','Candidate T'),incWrite('science','cv7f')])).status, 403);
// 7g a second genuine new CV moves the existing science counter from 1 to 2
expect('7g second genuine new CV increments', (await commit(applier.tok,[...cvFor('cv7g','science','Candidate S2'),incWrite('science','cv7g')])).status, 200);
expect('7g science counter after', await counterN('science'), '2');
// 7h the counter cannot be moved twice by the same batch-less CV: a second increment for cv7g
expect('7h second increment for the same CV', (await commit(applier.tok,[incWrite('science','cv7g')])).status, 403);

// 11. Wave 1 gates: a verified email is required for every write, and the visit counter is no
// longer writable by an anonymous client (PHM-002, PHM-003 part 2).
const anonCommit=async(writes)=>{ const r=await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents:commit`,{method:'POST',headers:H,body:JSON.stringify({writes})}); return r.status; };
const statsDoc=(v)=>({update:doc('stats',day,{day:S(day),views:N(v),visits:N(0),pages:{mapValue:{fields:{home:{integerValue:'1'}}}}})});
const strangerAd=Object.assign({},jobAd,{ownerUid:S(stranger.uid)});
const strangerCv=[{update:doc('cvs','cv11b',Object.assign({},pubOk,{applicantUid:S(stranger.uid),cvUrl:S(`${UPLOAD}/file/cv/${stranger.uid}/cv11b.pdf`)}))}];
expect('11a unverified account posts a job ad', (await commit(stranger.tok,adBatch('ad11',strangerAd,'cx',1,1))).status, 403);
expect('11b unverified account creates a CV', (await commit(stranger.tok,strangerCv)).status, 403);
expect('11c unverified account writes the visit counter', (await commit(stranger.tok,[statsDoc(1)])).status, 403);
expect('11d anonymous write to the visit counter', await anonCommit([statsDoc(1)]), 403);
expect('11e verified account writes the visit counter', (await commit(applier.tok,[statsDoc(1)])).status, 200);
expect('11f verified account cannot jump the view count', (await commit(applier.tok,[statsDoc(5)])).status, 403);
expect('11g anonymous read of a visit counter still refused', (await fetch(`${FS}/v1/projects/${P}/databases/(default)/documents/stats/${day}`)).status, 403);

// ---- screenshots of the two bar variants ----
for(const [k,v] of Object.entries({pharmacy:34,medicine:14,science:9,technical:6,engineering:3,commerce:4,other:1})) log('seed',k,await patch('cv_stats',k,{n:N(v)}));
const srv=spawn('python3',['-m','http.server','8125','--bind','127.0.0.1'],{cwd:'/home/sandbox/pharmandi/dist',stdio:['ignore',openSync('/downloads/rv3/srv.log','w'),openSync('/downloads/rv3/srv.log','a')]});
const ch=spawn('google-chrome',['--headless=new','--no-sandbox','--disable-gpu','--remote-debugging-port=9373','--window-size=1280,800','about:blank'],{stdio:['ignore',openSync('/downloads/rv3/chrome.log','w'),openSync('/downloads/rv3/chrome.log','a')]});
await sl(5000);
const tabs=await (await fetch('http://127.0.0.1:9373/json')).json();
const ws=new WebSocket(tabs.find(t=>t.type==='page').webSocketDebuggerUrl); await new Promise(r=>ws.onopen=r);
let id=0;const pend={};ws.onmessage=e=>{const m=JSON.parse(e.data);if(m.id&&pend[m.id]){pend[m.id](m.result);delete pend[m.id]}};
const send=(m,p={})=>new Promise(r=>{const i=++id;pend[i]=r;ws.send(JSON.stringify({id:i,method:m,params:p}))});
const ev=async x=>{for(let i=0;i<5;i++){const r=await send('Runtime.evaluate',{expression:x,returnByValue:true,awaitPromise:true});if(r&&!r.exceptionDetails)return r.result?.value;await sl(600)}};
const shot=async n=>{const s=await send('Page.captureScreenshot',{format:'png'});writeFileSync(`/downloads/rv3/${n}.png`,Buffer.from(s.data,'base64'));log('shot',n);};
const size=async(w,h)=>{await send('Emulation.setDeviceMetricsOverride',{width:w,height:h,deviceScaleFactor:1,mobile:w<600});};
await send('Page.enable');
const cfg={config:{apiKey:'fake-key',projectId:P,authDomain:'localhost'},emulator:{auth:AUTH,fs:['127.0.0.1',8085]},sendVerification:false};
await send('Page.addScriptToEvaluateOnNewDocument',{source:`window.PM_FB_CONFIG=${JSON.stringify(cfg)};`});
const nav=async u=>{await send('Page.navigate',{url:u});await sl(1800);for(let i=0;i<30&&!(await ev('!!window.BE'));i++)await sl(400);};
for(const variant of ['a','b']){
  await size(1280,800);
  await nav(`http://127.0.0.1:8125/?cvbars=${variant}#cvs`); await sl(2200);
  log(`variant ${variant} numbers:`, await ev('(document.getElementById("cv-stats")||{}).innerText||""'));
  await shot(`bars-${variant}-en`);
  await size(390,844); await sl(1000);
  await shot(`bars-${variant}-phone`);
}
log('SUMMARY: '+oks+' passed, '+fails.length+' failed');
if(fails.length){ log('FAILED: '+fails.join(' | ')); process.exitCode=1; }
writeFileSync('/downloads/rv3/log.txt',out.join('\n'));
try{ws.close()}catch(e){}
srv.kill(); ch.kill(); emu.kill('SIGTERM');
await sl(1200);
process.exit(0);
