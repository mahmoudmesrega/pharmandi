// End-to-end proof that the restore path works, without Google.
//
// A local server stands in for both the backup receiver and the Firestore REST API, and the real
// scripts/restore-firestore.mjs runs against it as a child process. That covers the part unit tests
// cannot: the write, the read-back comparison, the scratch cleanup, and the refusal when the target
// is not empty.
//
//   node --test tests/

import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { spawn } from 'node:child_process';
import { gzipSync } from 'node:zlib';
import { generateKeyPairSync } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, '..', 'scripts', 'restore-firestore.mjs');

const DUMP = {
  project: 'pharmandi',
  database: '(default)',
  takenAt: '2026-12-09T07:20:07.898Z',
  collections: [
    {
      path: 'ads',
      count: 2,
      documents: [
        { name: 'projects/pharmandi/databases/(default)/documents/ads/a1', fields: { title: { stringValue: 'pump for sale' } } },
        { name: 'projects/pharmandi/databases/(default)/documents/ads/a2', fields: { title: { stringValue: 'tablets' } } },
      ],
    },
    {
      path: 'stats',
      count: 1,
      documents: [{ name: 'projects/pharmandi/databases/(default)/documents/stats/s1', fields: { n: { integerValue: '6' } } }],
    },
  ],
};

const { privateKey } = generateKeyPairSync('rsa', {
  modulusLength: 2048,
  privateKeyEncoding: { type: 'pkcs1', format: 'pem' },
  publicKeyEncoding: { type: 'spki', format: 'pem' },
});
const SA = JSON.stringify({
  type: 'service_account',
  project_id: 'pharmandi',
  private_key_id: 'test-key',
  private_key: privateKey,
  client_email: 'test@pharmandi.iam.gserviceaccount.com',
});

// A Firestore-shaped store plus a backup receiver in one server.
function startServer({ objects, dump, seed = {} }) {
  const docs = new Map(Object.entries(seed)); // "collection/id" -> fields
  const writes = [];
  const deletes = [];

  const server = createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const send = (status, body, type = 'application/json') => {
      res.writeHead(status, { 'content-type': type });
      res.end(typeof body === 'string' || Buffer.isBuffer(body) ? body : JSON.stringify(body));
    };

    if (url.pathname === '/list') return send(200, { ok: true, objects });
    if (url.pathname.startsWith('/backup/')) {
      const name = decodeURIComponent(url.pathname.slice('/backup/'.length));
      if (name !== 'firestore-TEST.json.gz') return send(404, 'not found', 'text/plain');
      return send(200, gzipSync(Buffer.from(JSON.stringify(dump))), 'application/gzip');
    }

    if (!url.pathname.startsWith('/v1/projects/')) return send(404, 'not found', 'text/plain');

    if (url.pathname.endsWith(':listCollectionIds')) return send(200, { collectionIds: [] });

    const after = url.pathname.split('/documents')[1] || '';
    const parts = after.split('/').filter(Boolean);
    const key = parts.join('/');

    if (req.method === 'POST' && parts.length === 1) {
      const id = url.searchParams.get('documentId');
      const chunks = [];
      req.on('data', (c) => chunks.push(c));
      req.on('end', () => {
        const body = JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}');
        docs.set(`${key}/${id}`, body.fields || {});
        writes.push(`${key}/${id}`);
        send(200, { name: `projects/x/databases/(default)/documents/${key}/${id}`, fields: body.fields || {} });
      });
      return;
    }
    if (req.method === 'GET' && parts.length >= 2) {
      const docKey = key;
      if (!docs.has(docKey)) return send(404, { error: { status: 'NOT_FOUND' } });
      return send(200, { name: `projects/x/databases/(default)/documents/${docKey}`, fields: docs.get(docKey) });
    }
    if (req.method === 'DELETE' && parts.length >= 2) {
      deletes.push(key);
      docs.delete(key);
      return send(200, {});
    }
    if (req.method === 'GET' && parts.length === 1) {
      const prefix = `${key}/`;
      const matches = [...docs.keys()].filter((k) => k.startsWith(prefix) && !k.slice(prefix.length).includes('/'));
      return send(200, { documents: matches.map((k) => ({ name: `projects/x/databases/(default)/documents/${k}`, fields: docs.get(k) })) });
    }
    return send(400, { error: 'bad request' });
  });

  return new Promise((resolve) => {
    server.listen(0, '127.0.0.1', () => {
      const { port } = server.address();
      resolve({
        port,
        docs,
        writes,
        deletes,
        close: () => new Promise((done) => server.close(done)),
      });
    });
  });
}

// Async on purpose: the mock server lives in this process, so a blocking spawn would deadlock it.
const run = (port, env) =>
  new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT], {
      env: {
        PATH: process.env.PATH,
        FIREBASE_SA_KEY: SA,
        BACKUP_URL: `http://127.0.0.1:${port}`,
        FIRESTORE_EMULATOR_HOST: `127.0.0.1:${port}`,
        ...env,
      },
    });
    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (d) => { stdout += d; });
    child.stderr.on('data', (d) => { stderr += d; });
    const timer = setTimeout(() => child.kill('SIGKILL'), 60000);
    child.on('close', (status) => {
      clearTimeout(timer);
      resolve({ status, stdout, stderr });
    });
  });

const objects = [{ key: 'firestore/firestore-TEST.json.gz', size: 1234, uploaded: new Date().toISOString() }];

test('a full restore writes every collection, verifies it, and leaves no mismatch', async () => {
  const srv = await startServer({ objects, dump: DUMP });
  try {
    const res = await run(srv.port, {
      TARGET_PROJECT: 'pharmandi-staging',
      SCOPE: 'all',
      CONFIRM_RESTORE: 'restore pharmandi-staging all',
    });
    assert.equal(res.status, 0, `expected exit 0.\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
    assert.match(res.stdout, /pre-flight: every target collection is empty/);
    assert.match(res.stdout, /documents written:   3/);
    assert.match(res.stdout, /mismatches:          0/);
    assert.match(res.stdout, /RESTORE MATCHES THE BACKUP/);

    // The documents really landed, at their own paths.
    assert.deepEqual([...srv.docs.keys()].sort(), ['ads/a1', 'ads/a2', 'stats/s1']);
    assert.equal(srv.docs.get('ads/a1').title.stringValue, 'pump for sale');

    // Nothing was deleted in an in-place restore.
    assert.deepEqual(srv.deletes, []);
  } finally {
    await srv.close();
  }
});

test('a full restore refuses to write over a collection that already holds data', async () => {
  const srv = await startServer({ objects, dump: DUMP, seed: { 'ads/live1': { t: { stringValue: 'real' } } } });
  try {
    const res = await run(srv.port, {
      TARGET_PROJECT: 'pharmandi-staging',
      SCOPE: 'all',
      CONFIRM_RESTORE: 'restore pharmandi-staging all',
    });
    assert.equal(res.status, 2, `expected exit 2.\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
    assert.match(res.stderr, /refused \(TARGET_NOT_EMPTY\)/);
    assert.match(res.stderr, /ads/);
    // The live document is untouched and nothing was written.
    assert.deepEqual([...srv.docs.keys()], ['ads/live1']);
    assert.deepEqual(srv.writes, []);
  } finally {
    await srv.close();
  }
});

test('a single-collection drill writes to a scratch collection and removes it', async () => {
  const srv = await startServer({ objects, dump: DUMP, seed: { 'ads/live1': { t: { stringValue: 'real' } } } });
  try {
    const res = await run(srv.port, {
      TARGET_PROJECT: 'pharmandi-staging',
      SCOPE: 'ads',
      CONFIRM_RESTORE: 'restore pharmandi-staging ads',
    });
    assert.equal(res.status, 0, `expected exit 0.\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
    assert.match(res.stdout, /mode: scratch into _restore_/);
    assert.match(res.stdout, /documents written:   2/);
    assert.match(res.stdout, /RESTORE MATCHES THE BACKUP/);
    assert.match(res.stdout, /scratch removed: 2 document\(s\); documents left: 0/);

    // Every write went to the scratch collection, never to ads/.
    assert.ok(srv.writes.every((w) => w.startsWith('_restore_')), `unexpected writes: ${srv.writes.join(', ')}`);
    // The live document is still there, and the scratch collection is gone.
    assert.deepEqual([...srv.docs.keys()], ['ads/live1']);
  } finally {
    await srv.close();
  }
});

test('the drill keeps the scratch collection when asked to', async () => {
  const srv = await startServer({ objects, dump: DUMP });
  try {
    const res = await run(srv.port, {
      TARGET_PROJECT: 'pharmandi-staging',
      SCOPE: 'stats',
      CONFIRM_RESTORE: 'restore pharmandi-staging stats',
      SCRATCH: '_restore_keepme',
      KEEP_SCRATCH: '1',
    });
    assert.equal(res.status, 0, `expected exit 0.\nstdout:\n${res.stdout}\nstderr:\n${res.stderr}`);
    assert.match(res.stdout, /scratch kept at _restore_keepme/);
    assert.ok(srv.docs.has('_restore_keepme/s1'));
  } finally {
    await srv.close();
  }
});
