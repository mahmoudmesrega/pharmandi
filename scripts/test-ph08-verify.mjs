// PH-08 end to end: verify-backup against a real dump, then against the same dump with one byte
// changed. The source counts come from the Firestore emulator, so the whole CLI path runs.
//   node /tmp/ph08.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createHash, generateKeyPairSync } from 'node:crypto';

const FS_PORT = 8085, RECV_PORT = 8180;
const PROJ = 'pharmandi';
const FS_BASE = `http://127.0.0.1:${FS_PORT}/v1/projects/${PROJ}/databases/(default)/documents`;

/* 31 Dec 2026: /tmp/rep was a scratch copy that only existed on one machine, for both the rules file
   and the working directory; both are the repo now, and java comes from PATH. */
const REPO = new URL('../', import.meta.url).pathname.replace(/\/$/, '');
const emu = spawn(process.env.JAVA || 'java', ['-jar', process.env.HOME + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar', '--rules=' + REPO + '/firebase/firestore.rules', '--port=' + FS_PORT, '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${FS_BASE}/zz`); if (r.status < 500) break; } catch (e) { } await sleep(500); }
const OWNER = { authorization: 'Bearer owner', 'content-type': 'application/json' };
async function seedDoc(path, fields) { await fetch(`${FS_BASE}/${path}`, { method: 'PATCH', headers: OWNER, body: JSON.stringify({ fields }) }); }
await seedDoc('ads/a1', { title: { stringValue: 'pump' } });
await seedDoc('ads/a2', { title: { stringValue: 'tablets' } });
await seedDoc('cvs/c1', { name: { stringValue: 'Candidate' } });

// one dump that matches the emulator exactly
const DUMP = {
  project: PROJ, database: '(default)', takenAt: new Date().toISOString(),
  collections: [
    { path: 'ads', count: 2, documents: [{ name: `projects/${PROJ}/databases/(default)/documents/ads/a1`, fields: { title: { stringValue: 'pump' } } }, { name: `projects/${PROJ}/databases/(default)/documents/ads/a2`, fields: { title: { stringValue: 'tablets' } } }] },
    { path: 'cvs', count: 1, documents: [{ name: `projects/${PROJ}/databases/(default)/documents/cvs/c1`, fields: { name: { stringValue: 'Candidate' } } }] },
  ],
};
const good = gzipSync(Buffer.from(JSON.stringify(DUMP), 'utf8'));
const goodSha = createHash('sha256').update(good).digest('hex');
// the same object after one byte changed in the middle: what a corrupted download looks like
const bad = Buffer.from(good); bad[Math.floor(bad.length / 2)] ^= 0xff;

const objects = [{ key: 'firestore/2026-12-12T07-00-00Z.json.gz', uploaded: new Date().toISOString(), size: good.length, sha256: goodSha }];
let serve = good;
const recv = createServer((req, res) => {
  if (req.url === '/list') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ objects })); return; }
  if (req.url.startsWith('/backup/')) {
    res.writeHead(200, { 'content-type': 'application/gzip', 'x-stored-sha256': goodSha });
    res.end(serve); return;
  }
  res.writeHead(404); res.end('no');
});
await new Promise(r => recv.listen(RECV_PORT, '127.0.0.1', r));

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const SA = JSON.stringify({ client_email: 'backup@test.example', private_key: privateKey });

function run() {
  return new Promise(resolve => {
    const p = spawn('node', ['scripts/verify-backup.mjs'], {
      cwd: REPO,
      env: { ...process.env, BACKUP_URL: `http://127.0.0.1:${RECV_PORT}`, FIREBASE_SA_KEY: SA, FIRESTORE_EMULATOR_HOST: `127.0.0.1:${FS_PORT}`, FIREBASE_PROJECT: PROJ },
    });
    let out = '';
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => out += d);
    p.on('close', code => resolve({ code, out }));
  });
}

const rows = [];
const rec = (n, ok, detail) => rows.push({ n, ok, detail });

const a = await run();
rec('an intact dump passes verification', a.code === 0, 'exit ' + a.code + ' :: ' + a.out.replace(/\s+/g, ' ').slice(0, 220));

serve = bad;
const b = await run();
rec('a dump whose bytes changed after it was written fails', b.code === 1 && /hash|sha256|changed/i.test(b.out), 'exit ' + b.code + ' :: ' + b.out.replace(/\s+/g, ' ').slice(0, 300));

emu.kill('SIGKILL'); recv.close();
let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.n}\n      ${r.detail}`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(0);
