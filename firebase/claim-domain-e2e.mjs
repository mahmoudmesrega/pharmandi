// 28 Dec 2026: the claim's domain rule and the admin override, end to end, on throwaway emulators.
//
// A: a company the directory holds a website for (egyptiangroup.net). The claimant's work address is on
//    that domain, the claim records the match, the address confirms, and the approval needs nothing else.
// B: a company on another domain (evapharma.com) claimed with an address elsewhere. The claim records the
//    mismatch, Approve is refused, the rules refuse an approval without a recorded reason, and the admin
//    override with a reason approves it and leaves the reason on the claim.
//
//   node firebase/claim-domain-e2e.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { setTimeout as sleep } from 'node:timers/promises';

const FS = 'http://127.0.0.1:8085';
const AUTH = 'http://127.0.0.1:9099';
const PROJECT = 'demo-pharmandi';
const A = { slug: 'egpi-egyptian-group-for-pharmaceutical-industries', name: 'EGPI Egyptian Group for Pharmaceutical Industries', work: 'qa@egyptiangroup.net', domain: 'egyptiangroup.net' };
const B = { slug: 'eva-pharma', name: 'EVA Pharma', work: 'qa@other-pharma.com', domain: 'evapharma.com' };
const SHOTS = '/tmp/shots';
mkdirSync(SHOTS, { recursive: true });
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok, d }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

mkdirSync('/tmp/emu', { recursive: true });
copyFileSync('firebase/firestore.rules', '/tmp/emu/firestore.rules');
writeFileSync('/tmp/emu/firebase.json', JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { auth: { port: 9099 }, firestore: { port: 8085 }, ui: { enabled: false } }, projectId: PROJECT }));

const emu = spawn(process.env.FIREBASE_BIN || `${process.env.HOME}/.npm-global/bin/firebase`,
  ['emulators:start', '--only', 'firestore,auth', '--project', PROJECT, '--config', '/tmp/emu/firebase.json'],
  { cwd: '/tmp/emu', stdio: ['ignore', 'pipe', 'pipe'] });
let emuLog = '';
emu.stdout.on('data', (d) => { emuLog += d; }); emu.stderr.on('data', (d) => { emuLog += d; });
const up = async (u) => { try { const r = await fetch(u); return !!r.status; } catch (e) { return false; } };
let ready = false;
for (let i = 0; i < 40; i++) { await sleep(500); if (await up(FS) && await up(AUTH)) { ready = true; break; } }
if (!ready) { console.log('EMULATORS DID NOT START\n' + emuLog.slice(-1500)); process.exit(1); }
await sleep(600);

const srv = spawn('python3', ['-m', 'http.server', '8123', '--bind', '127.0.0.1', '--directory', 'dist'], { stdio: 'ignore' });
await sleep(1200);

const mails = [];
const mail = createServer((req, res) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  if (req.method === 'OPTIONS') { res.writeHead(204); res.end(); return; }
  let b = '';
  req.on('data', (c) => { b += c; });
  req.on('end', () => { res.setHeader('Content-Type', 'application/json'); try { mails.push(JSON.parse(b)); } catch (e) { mails.push({ raw: b }); } res.end(JSON.stringify({ ok: true })); });
});
mail.listen(8124, '127.0.0.1');
await sleep(300);

const docUrl = (p) => `${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${p}`;
const seed = async (p, fields) => { const r = await fetch(docUrl(p), { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }); if (!r.ok) throw new Error('seed ' + p + ' ' + (await r.text()).slice(0, 160)); };
const readDoc = async (p) => { const r = await fetch(docUrl(p), { headers: { Authorization: 'Bearer owner' } }); return r.ok ? (await r.json()) : null; };
const field = (d, k) => (d && d.fields && d.fields[k]) ? Object.values(d.fields[k])[0] : undefined;
const s = (v) => ({ stringValue: v });

await seed(`companies/${A.slug}`, { name: s(A.name) });
await seed(`companies/${B.slug}`, { name: s(B.name) });

const mkUser = async (email, pw) => {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=fake-key`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password: pw, returnSecureToken: true }) });
  const j = await r.json();
  await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:update`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' }, body: JSON.stringify({ localId: j.localId, emailVerified: true }) });
  return j.localId;
};
const PW = 'claimpass123Aa!';
const uidA = await mkUser('claimant.a@example.org', PW);
const uidB = await mkUser('claimant.b@example.org', PW);
const adminUid = await mkUser('owner@pharmandi.com', 'ownerpass123Aa!');
await seed(`admins/${adminUid}`, { admin: { booleanValue: true } });

const prof = '/tmp/shots/prof-dom-' + Date.now();
const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', '--hide-scrollbars', '--window-size=1440,1200', '--user-data-dir=' + prof, '--remote-debugging-port=9547', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9547/json/version'); if (t.ok) break; } catch (e) {} }
const tab = await (await fetch('http://127.0.0.1:9547/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
let id = 0; const pend = new Map();
const send = (m, p = {}) => new Promise((res) => { const k = ++id; pend.set(k, res); ws.send(JSON.stringify({ id: k, method: m, params: p })); });
await new Promise((res, rej) => { ws.onopen = res; ws.onerror = rej; });
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  if (m.id && pend.get(m.id)) { pend.get(m.id)(m.result); pend.delete(m.id); return; }
  if (m.method === 'Page.javascriptDialogOpening') { send('Page.handleJavaScriptDialog', { accept: true }); }
};
await send('Page.enable');
const ev = async (x) => { const rr = await send('Runtime.evaluate', { expression: x, returnByValue: true, awaitPromise: true }); if (!rr || rr.exceptionDetails) return 'EXC:' + JSON.stringify(rr && rr.exceptionDetails).slice(0, 300); return rr.result.value; };
const shot = async (n) => { const rr = await send('Page.captureScreenshot', { format: 'png' }); if (rr && rr.data) writeFileSync(`${SHOTS}/${n}.png`, Buffer.from(rr.data, 'base64')); };
const scrollTo = async (sel, extra = 120) => { await ev(`(function(){var e=document.querySelector(${JSON.stringify(sel)}); if(e){var r=e.getBoundingClientRect(); window.scrollTo(0, r.top+window.scrollY-${extra});} return 1})()`); await sleep(900); };
let navN = 0;
const go = async (url, wait = 5000) => {
  // a different hash on the same document is not a reload, so the page would keep the old claim's slug
  const u = url.includes('#')
    ? url.replace('#', (url.includes('?') ? '&' : '?') + '_r=' + (++navN) + '#')
    : url + (url.includes('?') ? '&' : '?') + '_r=' + (++navN);
  await send('Page.navigate', { url: u });
  await sleep(wait);
};
const signIn = async (email, pw) => ev(`(async()=>{try{await window.BE.signIn(${JSON.stringify(email)},${JSON.stringify(pw)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`);
const signOut = async () => { await ev(`(async()=>{try{await window.BE.signOut()}catch(e){}; return 1})()`); await sleep(900); };
const fillAndSend = async (name, role, work) => ev(`(function(){
  var n=document.getElementById('cp-name'), r=document.getElementById('cp-role'), m=document.getElementById('cp-mail');
  if(!n||!r||!m) return 'no-fields';
  n.value=${JSON.stringify(name)}; r.value=${JSON.stringify(role)}; m.value=${JSON.stringify(work)};
  ['cp-name','cp-role','cp-mail'].forEach(function(id){var e=document.getElementById(id); e.dispatchEvent(new Event('input',{bubbles:true}));});
  var b=document.getElementById('cp-send'); if(!b) return 'no-button'; if(b.disabled) return 'disabled'; b.click(); return 'clicked';
})()`);
const waitHead = async (id, notThis) => { for (let i = 0; i < 20; i++) { const t = await ev(`(function(){var h=document.getElementById(${JSON.stringify(id)}); return h?h.textContent.trim():''})()`); if (t && !new RegExp(notThis).test(String(t))) return t; await sleep(1000); } return ''; };
const queueRow = async () => { await sleep(3500); return ev(`(function(){
  var r=document.querySelector('#co-claim-list [data-claimrow]'); if(!r) return {rows:0};
  var ap=r.querySelector('[data-claim-approve]');
  return {rows:document.querySelectorAll('#co-claim-list [data-claimrow]').length,
    text:r.innerText.replace(/\\s+/g,' ').trim().slice(0,600),
    disabled:!!(ap&&ap.disabled), cursor:ap?getComputedStyle(ap).cursor:'',
    overrideBox:!!r.querySelector('[data-override-box]')};
})()`); };

const cfg = { config: { apiKey: 'fake-key', projectId: PROJECT, authDomain: 'localhost' }, emulator: { auth: AUTH, fs: ['127.0.0.1', 8085] }, sendVerification: false };
await send('Page.addScriptToEvaluateOnNewDocument', { source: `window.PM_FB_CONFIG=${JSON.stringify(cfg)}; window.PM_MAIL_ENDPOINT='http://127.0.0.1:8124/claim-mail';` });

// ---------- A: the address is on the company's own domain -------------------------------------
await go(`http://127.0.0.1:8123/?lang=en#claim-${A.slug}`);
check('A: the claimant signs in', String(await signIn('claimant.a@example.org', PW)).startsWith('OK'));
await sleep(2000);
check('A: the claim is sent with an address on the company domain', (await fillAndSend('Sam Claimant', 'Regulatory affairs', A.work)) === 'clicked');
await sleep(6000);
const claimA = `${uidA}__${A.slug}`;
const docA = await readDoc(`companyClaims/${claimA}`);
check('A: the claim records the company domain from the directory', field(docA, 'companyDomain') === A.domain, String(field(docA, 'companyDomain')));
check('A: the address is recorded as on that domain', field(docA, 'domainMatch') === true, String(field(docA, 'domainMatch')));
const mailA = mails[0] || {};
check('A: the confirmation mail went to that address', mailA.to === A.work, JSON.stringify({ to: mailA.to }).slice(0, 120));
await go(`http://127.0.0.1:8123/?confirm=${mailA.token}`);
check('A: the link confirms the address', /confirmed/i.test(String(await waitHead('cp-cf-h-en', 'Confirming'))) );
await signOut();
check('A: the owner signs in', String(await signIn('owner@pharmandi.com', 'ownerpass123Aa!')).startsWith('OK'));
await go(`http://127.0.0.1:8123/?lang=en#owner`, 9000);
const rowA = await queueRow();
check('A: the row shows the domain matched and Approve is live', /Domain match No/i.test(String(rowA.text)) === false && rowA.disabled === false, JSON.stringify(rowA).slice(0, 400));
await scrollTo('#co-claim-list'); await shot('domain-A-row-matched');
check('A: the approval goes through', String(await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(claimA)});return 'OK'}catch(e){return 'ERR:'+(e.code||e.message)}})()`)) === 'OK');
check('A: the company carries the yellow badge', field(await readDoc(`companies/${A.slug}`), 'badge') === 'yellow');

// ---------- B: an address on another domain ----------------------------------------------------
await signOut();
await go(`http://127.0.0.1:8123/?lang=en#claim-${B.slug}`);
check('B: the second claimant signs in', String(await signIn('claimant.b@example.org', PW)).startsWith('OK'));
await sleep(2000);
check('B: the claim is sent with an address on another domain', (await fillAndSend('Nour Claimant', 'Commercial', B.work)) === 'clicked');
await sleep(6000);
const claimB = `${uidB}__${B.slug}`;
const docB = await readDoc(`companyClaims/${claimB}`);
check('B: the claim records the company domain from the directory', field(docB, 'companyDomain') === B.domain, String(field(docB, 'companyDomain')));
check('B: the address is recorded as not on that domain', field(docB, 'domainMatch') === false, String(field(docB, 'domainMatch')));
const mailB = mails[1] || {};
check('B: the confirmation mail went to that address', mailB.to === B.work, JSON.stringify({ to: mailB.to }).slice(0, 120));
await go(`http://127.0.0.1:8123/?confirm=${mailB.token}`);
check('B: the link confirms the address', /confirmed/i.test(String(await waitHead('cp-cf-h-en', 'Confirming'))));
await signOut();
await signIn('owner@pharmandi.com', 'ownerpass123Aa!');
await go(`http://127.0.0.1:8123/?lang=en#owner`, 9000);
const rowB = await queueRow();
check('B: the row says the domain does not match', /Domain match No/i.test(String(rowB.text)), JSON.stringify(rowB).slice(0, 500));
check('B: Approve is dead and the override box is offered', rowB.disabled === true && rowB.overrideBox === true, JSON.stringify({ disabled: rowB.disabled, box: rowB.overrideBox }));
await scrollTo('#co-claim-list'); await shot('domain-B-row-mismatch');
const noReason = await ev(`(async()=>{try{await window.BE.claimApprove(${JSON.stringify(claimB)});return 'APPROVED'}catch(e){return 'REFUSED:'+(e.code||e.message)}})()`);
check('B: the rules refuse an approval on a mismatched address without a reason', /REFUSED:.*permission-denied/i.test(String(noReason)), String(noReason).slice(0, 140));
const stillB = await readDoc(`companyClaims/${claimB}`);
check('B: the claim is still pending after that refusal', field(stillB, 'status') === 'pending', String(field(stillB, 'status')));
const ovr = await ev(`(async()=>{
  var box=document.querySelector('[data-override-box]'); if(!box) return 'no-box';
  var inp=box.querySelector('[data-override-reason]'); inp.value='Called the company switchboard; they confirmed Nour works there and gave this address.';
  inp.dispatchEvent(new Event('input',{bubbles:true}));
  box.querySelector('[data-claim-override]').click();
  return 'clicked';
})()`);
check('B: the override button takes the reason', ovr === 'clicked', String(ovr));
await sleep(7000);
const afterB = await readDoc(`companyClaims/${claimB}`);
check('B: the override approves the claim', field(afterB, 'status') === 'approved', String(field(afterB, 'status')));
check('B: the reason is recorded on the claim', String(field(afterB, 'reviewNote') || '').length >= 8 && field(afterB, 'domainOverride') === true, JSON.stringify({ note: String(field(afterB, 'reviewNote') || '').slice(0, 60), ov: field(afterB, 'domainOverride') }).slice(0, 200));
check('B: the company carries the yellow badge', field(await readDoc(`companies/${B.slug}`), 'badge') === 'yellow');
await go(`http://127.0.0.1:8123/?lang=en#owner`, 9000);
await scrollTo('#co-claim-list'); await shot('domain-B-approved');

console.log('\nSUMMARY ' + JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
writeFileSync('/tmp/shots/domain-mails.json', JSON.stringify(mails, null, 1));
try { chrome.kill(); } catch (e) {}
try { srv.kill(); } catch (e) {}
try { mail.close(); } catch (e) {}
try { emu.kill('SIGINT'); } catch (e) {}
process.exit(results.some((r) => !r.ok) ? 1 : 0);
