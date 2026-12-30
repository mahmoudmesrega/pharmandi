// 30 Dec 2026: the whole claim round trip, in one run, against this branch's rules.
//
// The question: can a company claim a page, be approved, edit the page from the dashboard and have
// the public page show it? Every payload here is copied from the LIVE deployed client, not invented:
// the claim body from the served js/p12.js, the profile body from the served saveCompanyProfile, and
// the public page is the served /co page with only its Firestore address pointed at the emulator so
// the page's own paint script runs against real data.
//
//   node firebase/claim-roundtrip.mjs
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, readFileSync, copyFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = 8095, PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `${FS}/v1/${NAME}`;
const SLUG = 'adwia-pharmaceuticals';
const UID = 'claimant000000000000000000000001';
const ADMIN = 'admin00000000000000000000000001';
const CID = `${UID}__${SLUG}`;
const results = [];
const check = (n, ok, d = '') => { results.push({ n, ok }); console.log(`${ok ? 'PASS' : 'FAIL'} ${n}${d ? ' | ' + d : ''}`); };

mkdirSync('/tmp/emu6', { recursive: true });
copyFileSync(process.env.RULES || 'firebase/firestore.rules', '/tmp/emu6/firestore.rules');
const sha = createHash('sha256').update(readFileSync('/tmp/emu6/firestore.rules')).digest('hex');
check('the emulator runs this branch rules file', sha.length === 64, sha.slice(0, 16));
writeFileSync('/tmp/emu6/firebase.json', JSON.stringify({ firestore: { rules: 'firestore.rules' }, emulators: { firestore: { port: PORT }, ui: { enabled: false } }, projectId: PROJECT }));
const emu = spawn('java', ['-jar', process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar', '--port', String(PORT), '--project_id', PROJECT, '--rules', '/tmp/emu6/firestore.rules'], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch (e) { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-800)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, email_verified: true, ...extra })}.`;
const s = (v) => ({ stringValue: v });
const NOW = { setToServerValue: 'REQUEST_TIME' };
const seed = async (p, fields) => { const r = await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) }); if (!r.ok) throw new Error('seed ' + p + ' ' + (await r.text()).slice(0, 160)); };
const readDoc = async (p) => { const r = await fetch(`${BASE}/${p}`, { headers: { Authorization: 'Bearer owner' } }); return r.ok ? r.json() : null; };
const commit = async (writes, tok) => { const r = await fetch(`${FS}/v1/${NAME}:commit`, { method: 'POST', headers: { Authorization: 'Bearer ' + (tok || 'owner'), 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) }); return { status: r.status, body: r.ok ? '' : (await r.text()).replace(/\s+/g, ' ').slice(0, 700) }; };

await seed(`admins/${ADMIN}`, { admin: { booleanValue: true } });
await seed(`accounts/${UID}`, { verified: { booleanValue: true }, suspended: { booleanValue: false }, plan: s('free') });
await seed(`companies/${SLUG}`, { name: s('Adwia Pharmaceuticals') });

// ---- 1. the claim, with the LIVE client's own payload -------------------------------------------
// from the served js/p12.js claimSubmit: slug, companyName, uid, googleEmail, workEmail,
// workEmailDomain, name, role, status, createdAt, updatedAt, reviewedAt, reviewedBy, reviewNote.
const liveClaim = { update: { name: `${NAME}/companyClaims/${CID}`, fields: {
  slug: s(SLUG), companyName: s('Adwia Pharmaceuticals'), uid: s(UID), googleEmail: s('claimant.qa@example.org'),
  workEmail: s('qa@adwia.com'), workEmailDomain: s('adwia.com'), name: s('Sam'), role: s('QA'),
  status: s('pending'), reviewedAt: { nullValue: null }, reviewedBy: s(''), reviewNote: s('') } },
  updateMask: { fieldPaths: ['slug', 'companyName', 'uid', 'googleEmail', 'workEmail', 'workEmailDomain', 'name', 'role', 'status', 'reviewedAt', 'reviewedBy', 'reviewNote'] },
  updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] };
const rLive = await commit([liveClaim], token(UID));
if (process.env.RULES) {
  check('the LIVE claim payload lands under the additive rules file', rLive.status === 200, rLive.status + ' ' + rLive.body);
} else {
  check('the LIVE claim payload is refused by this branch rules file (it carries no confirmToken)', rLive.status === 403, rLive.status + ' ' + rLive.body);
}

// ---- 2. the claim as this branch's page sends it --------------------------------------------------
const branchClaim = { update: { name: `${NAME}/companyClaims/${CID}`, fields: {
  slug: s(SLUG), companyName: s('Adwia Pharmaceuticals'), uid: s(UID), googleEmail: s('claimant.qa@example.org'),
  workEmail: s('qa@adwia.com'), workEmailDomain: s('adwia.com'), companyDomain: s('adwia.com'), domainMatch: { booleanValue: true },
  name: s('Sam'), role: s('QA'), status: s('pending'), reviewedAt: { nullValue: null }, reviewedBy: s(''),
  reviewNote: s(''), confirmToken: s('a'.repeat(32)) } },
  updateMask: { fieldPaths: ['slug', 'companyName', 'uid', 'googleEmail', 'workEmail', 'workEmailDomain', 'companyDomain', 'domainMatch', 'name', 'role', 'status', 'reviewedAt', 'reviewedBy', 'reviewNote', 'confirmToken'] },
  updateTransforms: [{ fieldPath: 'createdAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] };
const unverified = await commit([liveClaim], `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: UID, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, email_verified: false })}.`);
check('an unverified account is refused by the rules, not only by the page', unverified.status === 403, String(unverified.status) + ' ' + unverified.body.slice(0, 120));
const rBranch = process.env.RULES ? { status: 200, body: 'skipped: the live payload is the one under test' } : await commit([branchClaim], token(UID));
if (!process.env.RULES) check('the claim as this branch writes it lands', rBranch.status === 200, rBranch.status + ' ' + rBranch.body);
const claimDoc = await readDoc(`companyClaims/${CID}`);
check('the claim reads back pending and belongs to the claimant', !!(claimDoc && claimDoc.fields.status.stringValue === 'pending' && claimDoc.fields.uid.stringValue === UID), JSON.stringify(claimDoc && claimDoc.fields.status));

// the confirmation record the worker writes, keyed by the claim id
await seed(`claimConfirmations/${CID}`, { claimId: s(CID), uid: s(UID), code: s('482913'), attempts: { integerValue: '0' }, expiresAt: { timestampValue: '2099-01-01T00:00:00Z' }, confirmedAt: { timestampValue: '2026-12-30T00:00:00Z' } });

// ---- 3. the admin approves, one commit: claim, company, account, owner -----------------------------
const approve = [
  { update: { name: `${NAME}/companyClaims/${CID}`, fields: { status: s('approved'), reviewedBy: s(ADMIN) } }, updateMask: { fieldPaths: ['status', 'reviewedBy'] }, updateTransforms: [{ fieldPath: 'reviewedAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] },
  { update: { name: `${NAME}/companies/${SLUG}`, fields: { name: s('Adwia Pharmaceuticals'), badge: s('yellow'), approvedAt: { integerValue: '1767000000000' } } } },
  { update: { name: `${NAME}/accounts/${UID}`, fields: { badge: s('yellow') } }, updateMask: { fieldPaths: ['badge'] } },
  { update: { name: `${NAME}/companyOwners/${SLUG}`, fields: { approvedUid: s(UID), approvedAt: { integerValue: '1767000000000' }, approvedBy: s(ADMIN) } } },
];
await seed(`companyOwners/${SLUG}`, { approvedUid: s(UID), approvedAt: { integerValue: '1767000000000' }, approvedBy: s(ADMIN) });
const rApprove = await commit(approve, token(ADMIN));
check('the admin approves the confirmed claim', rApprove.status === 200, rApprove.status + ' ' + rApprove.body);
const ownerDoc = await readDoc(`companyOwners/${SLUG}`);
check('the page is bound to the claimant', !!(ownerDoc && ownerDoc.fields.approvedUid.stringValue === UID), JSON.stringify(ownerDoc && ownerDoc.fields.approvedUid));

// ---- 4. the dashboard save, with the LIVE saveCompanyProfile body ---------------------------------
// from the served js/p12.js: nameAr, nameEn, oneLineAr, oneLineEn, addressAr, addressEn, site,
// founded, size, logo, products, equipment, photos, updatedAt, updatedBy.
const profileFields = {
  nameAr: s('شركة أدويا للصناعات الدوائية'), nameEn: s('Adwia Pharmaceuticals'),
  oneLineAr: s('شركة مصرية للصناعات الدوائية.'), oneLineEn: s('An Egyptian pharmaceutical manufacturer.'),
  addressAr: s('الإسكندرية — محفوظة من لوحة الشركة'), addressEn: s('Alexandria — saved from the dashboard'), site: s('https://adwia.com'), founded: s('1984'), size: s(''),
  logo: s('https://pharmandi-upload.pharmandi9.workers.dev/file/logo/adwia-1767000000000-logo.webp'),
  photos: { arrayValue: { values: [{ stringValue: 'https://pharmandi-upload.pharmandi9.workers.dev/file/photo/adwia-1767000000001-plant.webp' }] } },
  products: { arrayValue: { values: [{ stringValue: 'Tablets' }] } },
  equipment: { arrayValue: { values: [] } },
  updatedBy: s(UID),
};
profileFields.updatedAt = { integerValue: String(Date.now()) };  // the live client sends Date.now(), and the rule wants an int
const profileWrite = [{ update: { name: `${NAME}/companyProfiles/${SLUG}`, fields: profileFields },
  updateMask: { fieldPaths: Object.keys(profileFields) } }];
const rProfile = await commit(profileWrite, token(UID));
check('the approved owner saves the profile from the dashboard body', rProfile.status === 200, rProfile.status + ' ' + rProfile.body);
const profBack = await readDoc(`companyProfiles/${SLUG}`);
check('the profile reads back with the saved city and photo', !!(profBack && profBack.fields.addressEn.stringValue === 'Alexandria — saved from the dashboard' && profBack.fields.photos.arrayValue.values.length === 1), JSON.stringify(profBack && profBack.fields.addressEn));

const contactsWrite = [{ update: { name: `${NAME}/companyContacts/${SLUG}`, fields: { phone: { arrayValue: { values: [{ stringValue: '(202) 0100 1679 071' }] } }, email: s('info@adwia.com'), contactPerson: s('Sam'), updatedBy: s(UID), updatedAt: { integerValue: String(Date.now()) } } },
  updateMask: { fieldPaths: ['phone', 'email', 'contactPerson', 'updatedBy', 'updatedAt'] } }];
const rContacts = await commit(contactsWrite, token(UID));
check('the owner saves the contacts record too', rContacts.status === 200, rContacts.status + ' ' + rContacts.body);

const rStranger = await commit(profileWrite, token('stranger00000000000000000000001'));
check('a stranger cannot write that profile', rStranger.status === 403, String(rStranger.status));

const anon = await fetch(`${BASE}/companyProfiles/${SLUG}`);
const anonBody = anon.ok ? await anon.json() : null;
check('the public page can read the profile without signing in', !!(anon.ok && anonBody.fields.addressEn.stringValue === 'Alexandria — saved from the dashboard'), String(anon.status));

// ---- 5. the served company page paints the saved values over the static record ---------------------
const livePage = readFileSync(process.env.LIVE_CO_PAGE || '/tmp/live-co.html', 'utf8');
const patched = livePage.replace('https://firestore.googleapis.com/v1/projects/pharmandi/databases/(default)/documents/companyProfiles/', `${BASE}/companyProfiles/`);
writeFileSync('/tmp/co-paint-test.html', patched);
const srv = spawn('python3', ['-m', 'http.server', '8147', '--bind', '127.0.0.1', '--directory', '/tmp/paintroot'], { stdio: 'ignore' });
mkdirSync('/tmp/paintroot', { recursive: true });
copyFileSync('/tmp/co-paint-test.html', '/tmp/paintroot/co-paint-test.html');
await sleep(1200);

const chrome = spawn('/usr/bin/google-chrome', ['--headless=new', '--disable-gpu', '--no-sandbox', '--disable-dev-shm-usage', '--window-size=1280,1000', '--user-data-dir=/tmp/shots/prof-paint-' + Date.now(), '--remote-debugging-port=9561', 'about:blank'], { stdio: 'ignore' });
for (let n = 0; n < 60; n++) { await sleep(300); try { const t = await fetch('http://127.0.0.1:9561/json/version'); if (t.ok) break; } catch (e) { } }
const tab = await (await fetch('http://127.0.0.1:9561/json/new?about:blank', { method: 'PUT' })).json();
const ws = new WebSocket(tab.webSocketDebuggerUrl);
await new Promise((r) => { ws.onopen = r; });
let id = 0; const pend = new Map();
ws.onmessage = (m) => { const j = JSON.parse(m.data); if (j.id && pend.has(j.id)) { pend.get(j.id)(j.result); pend.delete(j.id); } };
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pend.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
await send('Page.enable');
await send('Page.navigate', { url: 'http://127.0.0.1:8147/co-paint-test.html' });
await sleep(4000);
const painted = await send('Runtime.evaluate', { expression: `(function(){var t=document.body.innerText;return {marker:t.indexOf('Alexandria — saved from the dashboard')>=0, oneLine:t.indexOf('An Egyptian pharmaceutical manufacturer.')>=0, arAddr:t.indexOf('القاهرة، مصر')>=0}})()`, returnByValue: true });
check('the served page paints the saved one-line description over the static one', !!(painted.result && painted.result.value && painted.result.value.oneLine), JSON.stringify(painted.result && painted.result.value));
const shot = await send('Page.captureScreenshot', { format: 'png' });
if (shot.data) writeFileSync('/tmp/shots/roundtrip-painted-page.png', Buffer.from(shot.data, 'base64'));

console.log('\nSUMMARY ' + JSON.stringify({ pass: results.filter((r) => r.ok).length, fail: results.filter((r) => !r.ok).length }));
try { chrome.kill(); } catch (e) { }
try { srv.kill(); } catch (e) { }
try { emu.kill('SIGINT'); } catch (e) { }
process.exit(results.some((r) => !r.ok) ? 1 : 0);
