// RES-8: the backup receiver must refuse the static BACKUP_TOKEN.
//
// These run the real Worker's fetch handler with a real Request, and need no network: every case is
// refused before a signing key is fetched.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/pharmandi-backup/worker.js';

const ORIGIN = 'https://pharmandi-backup-receiver.pharmandi9.workers.dev';

const request = (path, authorization) =>
  new Request(`${ORIGIN}${path}`, { headers: authorization ? { authorization: `Bearer ${authorization}` } : {} });

const b64url = (o) => Buffer.from(JSON.stringify(o)).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

test('the old static token is refused even when the Worker still has it configured', async () => {
  const env = { BACKUP_TOKEN: 'the-old-shared-secret', BUCKET: { list: async () => { throw new Error('the bucket must never be reached'); } } };
  const res = await worker.fetch(request('/list', 'the-old-shared-secret'), env);
  assert.equal(res.status, 401);
});

test('the old static token is refused on the write route too', async () => {
  const env = { BACKUP_TOKEN: 'the-old-shared-secret', BUCKET: { put: async () => { throw new Error('the bucket must never be reached'); } } };
  const req = new Request(`${ORIGIN}/backup/firestore-x.json.gz`, {
    method: 'PUT',
    headers: { authorization: 'Bearer the-old-shared-secret' },
    body: 'x',
  });
  const res = await worker.fetch(req, env);
  assert.equal(res.status, 401);
});

test('no authorization header is refused', async () => {
  const res = await worker.fetch(request('/list'), { BUCKET: {} });
  assert.equal(res.status, 401);
});

test('a bearer that is not a JWT is refused', async () => {
  const res = await worker.fetch(request('/list', 'not-a-jwt'), { BUCKET: {} });
  assert.equal(res.status, 401);
});

test('a JWT from an issuer the receiver does not trust is refused', async () => {
  const token = `${b64url({ alg: 'RS256', typ: 'JWT' })}.${b64url({ iss: 'https://attacker.invalid', aud: ORIGIN, exp: 9999999999 })}.c2ln`;
  const res = await worker.fetch(request('/list', token), { BUCKET: {} });
  assert.equal(res.status, 401);
});
