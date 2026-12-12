// PH-08: the integrity hash must be compared, not just recorded.
//
// These tests run the real scripts/verify-backup.mjs as a child process against a fake receiver and a
// fake Firestore, both served from one local HTTP server. The same dump is served twice: once exactly as
// it was written, once with one document removed so its bytes no longer hash to the value the receiver
// recorded. Nothing else differs between the two runs.
//
//   healthy  -> exit 0, "backup check: OK"
//   tampered -> exit 1, the hash failure names both hashes
//
// The credential is a throwaway RSA key generated here: backupAuthHeader() signs a JWT locally and the
// fake receiver ignores it. FIRESTORE_EMULATOR_HOST points the Firestore calls at the same server, so
// no Google credential and no network are involved.

import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, '..', 'scripts', 'verify-backup.mjs');

const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
const SA_KEY = JSON.stringify({
  type: 'service_account',
  client_email: 'backup-test@pharmandi-test.iam.gserviceaccount.com',
  private_key_id: 'test',
  private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
});

// One collection with two documents, shaped the way scripts/backup-firestore.mjs writes it.
const DOC = (i) => ({
  name: `projects/pharmandi/databases/(default)/documents/ads/ad${i}`,
  fields: { title: { stringValue: `ad ${i}` } },
});
const DUMP = {
  project: 'pharmandi',
  database: '(default)',
  takenAt: new Date(Date.now() - 60_000).toISOString(),
  collections: [{ path: 'ads', count: 2, documents: [DOC(1), DOC(2)] }],
};
const TAMPERED = {
  ...DUMP,
  collections: [{ path: 'ads', count: 1, documents: [DOC(1)] }],
};

const gz = (obj) => gzipSync(Buffer.from(JSON.stringify(obj)), { level: 9 });
const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');

const NAME = 'firestore-2026-12-12T15-39-46-460Z.json.gz';
const GOOD = gz(DUMP);
const BAD = gz(TAMPERED);
const GOOD_SHA = sha(GOOD);

// One server plays both parts. `serve` decides which bytes the backup endpoint hands out.
function startFake({ serve }) {
  const server = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (code, body, headers = {}) => {
      res.writeHead(code, { 'content-type': 'application/json', ...headers });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };
    if (url.pathname === '/list') {
      return send(200, { objects: [{ key: `firestore/${NAME}`, size: serve.length, uploaded: new Date().toISOString() }] });
    }
    if (url.pathname === `/backup/${encodeURIComponent(NAME)}` || url.pathname === `/backup/${NAME}`) {
      return send(200, serve, { 'content-type': 'application/gzip', 'x-stored-sha256': GOOD_SHA });
    }
    if (url.pathname.endsWith(':listCollectionIds')) {
      const path = url.pathname.split('/documents')[1] || '';
      // root -> ["ads"]; anything below a document -> no subcollections
      return send(200, path.replace(/\/$/, '') === '' ? { collectionIds: ['ads'] } : {});
    }
    if (url.pathname.endsWith('/documents/ads')) {
      return send(200, { documents: [DOC(1), DOC(2)] });
    }
    return send(404, { error: `unhandled ${req.method} ${url.pathname}` });
  });
  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => resolve(server)));
}

// spawnSync would block this process's event loop, and the fake server lives in it: the child would
// wait for a reply that can never be sent. So the child is spawned asynchronously.
function runVerify({ port }) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], {
      env: {
        PATH: process.env.PATH,
        BACKUP_URL: `http://127.0.0.1:${port}`,
        BACKUP_NAME: NAME,
        FIREBASE_SA_KEY: SA_KEY,
        FIRESTORE_EMULATOR_HOST: `127.0.0.1:${port}`,
        SOURCE_PROJECT: 'pharmandi',
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 30000);
    child.on('close', (status) => { clearTimeout(timer); resolve({ status, stdout, stderr }); });
  });
}

test('a dump whose bytes match the recorded hash passes', async () => {
  const server = await startFake({ serve: GOOD });
  try {
    const { status, stdout, stderr } = await runVerify({ port: server.address().port });
    assert.equal(status, 0, `expected exit 0, got ${status}. stdout: ${stdout} stderr: ${stderr}`);
    assert.match(stdout, /backup check: OK/);
    assert.doesNotMatch(stdout, /hash to|recorded no hash/);
  } finally {
    server.close();
  }
});

test('a dump whose bytes no longer match the recorded hash fails the check', async () => {
  const server = await startFake({ serve: BAD });
  try {
    const { status, stdout, stderr } = await runVerify({ port: server.address().port });
    assert.equal(status, 1, `expected exit 1, got ${status}. stdout: ${stdout} stderr: ${stderr}`);
    assert.match(stdout, /backup check: FAILED/);
    // the failure names both hashes, so whoever reads it can see what changed
    assert.match(stdout, new RegExp(`hash to ${sha(BAD)}, but the receiver recorded ${GOOD_SHA}`));
    assert.match(stdout, /the object changed after it was written, or the download was corrupted/);
    // and it must not have gone on to claim the dump is fine
    assert.doesNotMatch(stdout, /backup check: OK/);
  } finally {
    server.close();
  }
});

test('one changed byte is enough, and the two runs differ only in the bytes served', async () => {
  const flipped = Buffer.from(GOOD);
  flipped[flipped.length - 8] ^= 0xff; // inside the gzip stream, past the header
  const server = await startFake({ serve: flipped });
  try {
    const { status, stdout } = await runVerify({ port: server.address().port });
    assert.equal(status, 1, stdout);
    assert.match(stdout, new RegExp(`hash to ${sha(flipped)}, but the receiver recorded ${GOOD_SHA}`));
  } finally {
    server.close();
  }
});
