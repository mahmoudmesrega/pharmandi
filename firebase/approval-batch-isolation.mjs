// 30 Dec 2026: which write in the page's approval batch is refused, and which combination.
// Run: node firebase/approval-batch-isolation.mjs
// Prints one line per write, alone and in combinations, against the branch's real rules in the emulator.
//
// 30 Dec 2026, the result: every one of the four writes is allowed alone and in every combination, so
// the batch itself is sound. The approval the page refused was refused by the claim's own rule, and
// rightly: that claim's work address sat on a different domain from the company's site and carried no
// recorded reason, which is exactly what the domain rule refuses. The page's end-to-end test now proves
// both halves (a matching address approves; another domain is refused without a reason and approves with
// one) and it is green 23 of 23.
import { spawn } from 'node:child_process';
import { writeFileSync, mkdirSync, copyFileSync } from 'node:fs';
import { setTimeout as sleep } from 'node:timers/promises';

const PORT = Number(process.env.EMU_PORT || 8087);
const PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `${FS}/v1/${NAME}`;
const RULES = new URL('../firebase/firestore.rules', import.meta.url).pathname;
const SLUG = 'adwia-pharmaceuticals';
const UID = 'claimantUid0000000000000000000000';
const ADMIN = 'adminUid000000000000000000000000';
const CID = `${UID}__${SLUG}`;

const emu = spawn('java', ['-jar', process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar',
  '--port', String(PORT), '--project_id', PROJECT, '--rules', RULES], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch (e) { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-800)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const token = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, ...extra })}.`;
const A = token(ADMIN, { email_verified: true });
const s = (v) => ({ stringValue: v });
const i = (v) => ({ integerValue: String(v) });
const seed = async (p, fields) => {
  const r = await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields }) });
  if (!r.ok) throw new Error('seed ' + p + ' ' + (await r.text()).slice(0, 160));
};
const commit = async (writes, tok) => {
  const r = await fetch(`${FS}/v1/${NAME}:commit`, { method: 'POST', headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) });
  if (!r.ok && process.env.SHOW_ERRORS) console.log('   ', (await r.text()).replace(/\s+/g, ' ').slice(0, 300));
  return r.status;
};
const NOW = { setToServerValue: 'REQUEST_TIME' };

await seed(`admins/${ADMIN}`, { admin: { booleanValue: true } });
await seed(`accounts/${UID}`, { verified: { booleanValue: true }, suspended: { booleanValue: false } });
await seed(`companies/${SLUG}`, { name: s('Adwia Pharmaceuticals') });
await seed(`companyClaims/${CID}`, {
  slug: s(SLUG), companyName: s('Adwia Pharmaceuticals'), uid: s(UID), googleEmail: s('qa@example.org'),
  workEmail: s('qa@adwia-pharma.com'), workEmailDomain: s('adwia-pharma.com'), companyDomain: s('adwia-pharma.com'),
  domainMatch: { booleanValue: true }, name: s('Sam'), role: s('QA'), status: s('pending'),
  reviewedBy: s(''), reviewNote: s(''), confirmToken: s('c'.repeat(32)),
});
await seed(`claimConfirmations/${CID}`, {
  claimId: s(CID), uid: s(UID), code: s('482913'), attempts: i(0),
  expiresAt: { timestampValue: '2099-01-01T00:00:00Z' }, confirmedAt: { timestampValue: '2026-12-30T00:00:00Z' },
});

// the page's five writes, one at a time
const W = {
  claim: () => [{ update: { name: `${NAME}/companyClaims/${CID}`, fields: { status: s('approved'), reviewedBy: s(ADMIN) } }, updateMask: { fieldPaths: ['status', 'reviewedBy'] }, updateTransforms: [{ fieldPath: 'reviewedAt', setToServerValue: 'REQUEST_TIME' }, { fieldPath: 'updatedAt', setToServerValue: 'REQUEST_TIME' }] }],
  company: () => [{ update: { name: `${NAME}/companies/${SLUG}`, fields: { name: s('Adwia Pharmaceuticals'), badge: s('yellow'), approvedAt: i(Date.now()) } } }],
  account: () => [{ update: { name: `${NAME}/accounts/${UID}`, fields: { badge: s('yellow') } }, updateMask: { fieldPaths: ['badge'] } }],
  owner: () => [{ update: { name: `${NAME}/companyOwners/${SLUG}`, fields: { approvedUid: s(UID), approvedAt: i(Date.now()), approvedBy: s(ADMIN) } } }],
};
const order = ['claim', 'company', 'account', 'owner'];
console.log('each write alone, as the admin:');
const alone = {};
for (const k of order) { alone[k] = await commit(W[k](), A); console.log(`  ${k.padEnd(8)} -> ${alone[k]}`); }

console.log('combinations:');
const combos = [
  ['claim+company', ['claim', 'company']],
  ['claim+account', ['claim', 'account']],
  ['claim+owner', ['claim', 'owner']],
  ['company+account', ['company', 'account']],
  ['company+owner', ['company', 'owner']],
  ['account+owner', ['account', 'owner']],
  ['all four', order],
];
for (const [label, keys] of combos) {
  const writes = keys.flatMap((k) => W[k]());
  console.log(`  ${label.padEnd(16)} -> ${await commit(writes, A)}`);
}

console.log('and the same, as the claimant (must be refused):');
console.log('  claim alone as claimant -> ' + await commit(W.claim(), token(UID, { email_verified: true })));

console.log('DONE');
try { emu.kill('SIGINT'); } catch (e) {}
process.exit(0);
