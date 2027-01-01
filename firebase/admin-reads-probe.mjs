/* Three reads as an admin uid, against two rulesets: the one deployed tonight (d2af498c) and the one it
   replaced (f66041d5). The question: did tonight's rules change take away anything the page's admin test
   needs - admins/{uid} for the bell and the arrow, accounts/{uid} for the plan and the badge, and
   companyOwners/{slug} for the ownership check.

   Run: node firebase/admin-reads-probe.mjs [rules-file]   (java + the cached emulator jar) */
import { spawn } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';

const JAR = process.env.FIREBASE_JAR || (process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar');
const PORT = Number(process.env.EMU_PORT || 8210), PROJECT = 'demo-pharmandi';
const FS = `http://127.0.0.1:${PORT}`;
const NAME = `projects/${PROJECT}/databases/(default)/documents`, BASE = `${FS}/v1/${NAME}`;
const RULES = process.argv[2] || new URL('../firebase/firestore.rules', import.meta.url).pathname;

const emu = spawn('java', ['-jar', JAR, '--port', String(PORT), '--project_id', PROJECT, '--rules', RULES], { stdio: ['ignore', 'pipe', 'pipe'] });
let log = ''; emu.stdout.on('data', (d) => log += d); emu.stderr.on('data', (d) => log += d);
const up = async () => { try { return !!(await fetch(`${FS}/`)).status; } catch { return false; } };
for (let i = 0; i < 80; i++) { await sleep(400); if (await up()) break; }
if (!await up()) { console.log('EMULATOR NOT UP\n' + log.slice(-600)); process.exit(1); }

const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const tok = (uid, extra = {}) => `${b64({ alg: 'none', typ: 'JWT' })}.${b64({ sub: uid, aud: PROJECT, iss: 'https://securetoken.google.com/' + PROJECT, iat: 1, exp: 9999999999, ...extra })}.`;
const ADMIN = tok('uidAdmin', { email_verified: true });
const s = (v) => ({ stringValue: v }), i = (v) => ({ integerValue: String(v) });
const seed = async (p, f) => (await fetch(`${BASE}/${p}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify({ fields: f }) })).status;
const read = async (p, t) => {
  const r = await fetch(`${BASE}/${p}`, { headers: { Authorization: 'Bearer ' + t } });
  const body = await r.text();
  const verdict = r.status === 200 ? 'ALLOW' : (/evaluation error/.test(body) ? 'DENY (evaluation error)' : `DENY ${r.status}`);
  return verdict;
};

await seed('admins/uidAdmin', { note: s('admin') });
await seed('accounts/uidAdmin', { verified: { booleanValue: true }, suspended: { booleanValue: false }, plan: s('premium') });
await seed('companies/acme', { name: s('Acme'), badge: s('yellow') });
await seed('companyOwners/acme', { approvedUid: s('uidAdmin') });

console.log('rules: ' + RULES.split('/').slice(-1)[0]);
console.log('  admins/uidAdmin        ' + await read('admins/uidAdmin', ADMIN));
console.log('  accounts/uidAdmin      ' + await read('accounts/uidAdmin', ADMIN));
console.log('  companyOwners/acme     ' + await read('companyOwners/acme', ADMIN));
emu.kill('SIGTERM');
