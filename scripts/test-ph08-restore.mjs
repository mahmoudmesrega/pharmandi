// PH-08, second leg: restore the dump into an empty emulator and compare what landed with what the
// dump said, then prove a corrupted dump cannot be restored through the same path.
//   node /tmp/ph08b.mjs
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { createHash, generateKeyPairSync } from 'node:crypto';

const PROJ = 'restoretest';            // deliberately not the production project name
const FS_PORT = 8084, RECV_PORT = 8181;
const FS_BASE = `http://127.0.0.1:${FS_PORT}/v1/projects/${PROJ}/databases/(default)/documents`;
/* 31 Dec 2026: this reached for /tmp/rep, a scratch copy that only existed on one machine, for both
   the rules file and the working directory it spawned the restore script in, so on any other machine
   the java process could not start and the spawn of node failed with ENOENT. Both are the repo now. */
const REPO = new URL('../', import.meta.url).pathname.replace(/\/$/, '');
const JAR = (process.env.HOME || '') + '/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar';
const emu = spawn(process.env.JAVA || 'java', ['-jar', JAR, '--rules=' + REPO + '/firebase/firestore.rules', '--port=' + FS_PORT, '--host=127.0.0.1'], { stdio: ['ignore', 'pipe', 'pipe'] });
const sleep = ms => new Promise(r => setTimeout(r, ms));
for (let i = 0; i < 90; i++) { try { const r = await fetch(`${FS_BASE}/zz`); if (r.status < 500) break; } catch (e) { } await sleep(500); }

const DUMP = {
  project: 'pharmandi', database: '(default)', takenAt: new Date().toISOString(),
  collections: [
    { path: 'ads', count: 2, documents: [
      { name: `projects/${PROJ}/databases/(default)/documents/ads/a1`, fields: { title: { stringValue: 'pump' } } },
      { name: `projects/${PROJ}/databases/(default)/documents/ads/a2`, fields: { title: { stringValue: 'tablets' } } }] },
    { path: 'cvs', count: 1, documents: [
      { name: `projects/${PROJ}/databases/(default)/documents/cvs/c1`, fields: { name: { stringValue: 'Candidate' } } }] },
  ],
};
const good = gzipSync(Buffer.from(JSON.stringify(DUMP), 'utf8'));
const goodSha = createHash('sha256').update(good).digest('hex');
const bad = Buffer.from(good); bad[Math.floor(bad.length / 2)] ^= 0xff;

const objects = [{ key: 'firestore/2026-12-12T07-00-00Z.json.gz', uploaded: new Date().toISOString(), size: good.length, sha256: goodSha }];
let serve = good;
const recv = createServer((req, res) => {
  if (req.url === '/list') { res.writeHead(200, { 'content-type': 'application/json' }); res.end(JSON.stringify({ objects })); return; }
  if (req.url.startsWith('/backup/')) { res.writeHead(200, { 'content-type': 'application/gzip', 'x-stored-sha256': goodSha }); res.end(serve); return; }
  res.writeHead(404); res.end('no');
});
await new Promise(r => recv.listen(RECV_PORT, '127.0.0.1', r));

const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048, privateKeyEncoding: { type: 'pkcs8', format: 'pem' }, publicKeyEncoding: { type: 'spki', format: 'pem' } });
const SA = JSON.stringify({ client_email: 'backup@test.example', private_key: privateKey });

function runRestore() {
  return new Promise(resolve => {
    const p = spawn('node', ['scripts/restore-firestore.mjs'], {
      cwd: REPO,
      env: {
        ...process.env,
        BACKUP_URL: `http://127.0.0.1:${RECV_PORT}`,
        FIREBASE_SA_KEY: SA,
        FIRESTORE_EMULATOR_HOST: `127.0.0.1:${FS_PORT}`,
        TARGET_PROJECT: PROJ,
        SCOPE: 'all',
        CONFIRM_RESTORE: 'restore ' + PROJ + ' all',
        BACKUP_NAME: '2026-12-12T07-00-00Z.json.gz',
      },
    });
    let out = '';
    p.stdout.on('data', d => out += d);
    p.stderr.on('data', d => out += d);
    p.on('close', code => resolve({ code, out }));
  });
}

const rows = [];
const rec = (n, ok, detail) => rows.push({ n, ok, detail });

// 1. a corrupted dump must not restore
serve = bad;
const b = await runRestore();
rec('a corrupted dump is refused by the restore path', b.code !== 0, 'exit ' + b.code + ' :: ' + b.out.replace(/\s+/g, ' ').slice(0, 240));

// 2. the intact dump restores, and what lands is what the dump said
serve = good;
const a = await runRestore();
rec('the intact dump restores', a.code === 0, 'exit ' + a.code + ' :: ' + a.out.replace(/\s+/g, ' ').slice(0, 240));

const got = {};
for (const p of ['ads/a1', 'ads/a2', 'cvs/c1']) {
  const r = await fetch(`${FS_BASE}/${p}`, { headers: { authorization: 'Bearer owner' } });
  got[p] = r.status === 200 ? await r.json() : null;
}
rec('ads/a1 landed with the value the dump carried', got['ads/a1']?.fields?.title?.stringValue === 'pump', JSON.stringify(got['ads/a1']?.fields || null));
rec('ads/a2 landed with the value the dump carried', got['ads/a2']?.fields?.title?.stringValue === 'tablets', JSON.stringify(got['ads/a2']?.fields || null));
rec('cvs/c1 landed with the value the dump carried', got['cvs/c1']?.fields?.name?.stringValue === 'Candidate', JSON.stringify(got['cvs/c1']?.fields || null));

// 3. a second restore into the now non-empty target is refused
const c = await runRestore();
rec('a restore into a database that is not empty is refused', c.code !== 0, 'exit ' + c.code + ' :: ' + c.out.replace(/\s+/g, ' ').slice(0, 200));

emu.kill('SIGKILL'); recv.close();
let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.n}\n      ${r.detail}`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(0);
