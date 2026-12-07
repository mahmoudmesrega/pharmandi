#!/usr/bin/env node
// Restore one collection out of a backup into a scratch collection, then prove it matches.
//
// This is the drill and the real recovery path: it never writes over live data. It reads a backup
// file from the backup receiver, writes the chosen collection under a scratch prefix
// (_restore_<stamp>/...), reads every document back, compares it with the backup, prints the
// result, and removes the scratch copy unless KEEP_SCRATCH=1.
//
// Environment: FIREBASE_SA_KEY (or GOOGLE_ACCESS_TOKEN), BACKUP_URL, BACKUP_TOKEN,
//              FIREBASE_PROJECT, plus the inputs below.
// Inputs: BACKUP_NAME (blank = newest), COLLECTION (required), SCRATCH (optional), KEEP_SCRATCH.

import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';

const PROJECT = process.env.FIREBASE_PROJECT || 'pharmandi';
const DATABASE = process.env.FIRESTORE_DATABASE || '(default)';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(DATABASE)}/documents`;
const BACKUP_URL = (process.env.BACKUP_URL || '').replace(/\/$/, '');
const BACKUP_TOKEN = process.env.BACKUP_TOKEN || '';
const COLLECTION = process.env.COLLECTION || '';
const KEEP = process.env.KEEP_SCRATCH === '1';

const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

// The receiver accepts a self-signed JWT minted with the service account key, so the scheduled job
// needs no shared secret beyond the key it already holds. BACKUP_TOKEN stays for manual runs.
function selfSignedJwt(sa, aud) {
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) };
  const payload = { iss: sa.client_email, sub: sa.client_email, aud, iat: now, exp: now + 300 };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key);
  return `${unsigned}.${b64url(signature)}`;
}

async function backupAuthHeader() {
  if (BACKUP_TOKEN) return `Bearer ${BACKUP_TOKEN}`;
  const raw = process.env.FIREBASE_SA_KEY;
  if (raw) return `Bearer ${selfSignedJwt(JSON.parse(raw), BACKUP_URL)}`;
  // Keyless path: inside GitHub Actions, prove who we are with GitHub's own OIDC token, addressed to
  // the receiver. Nothing long-lived is stored anywhere.
  const oidcUrl = process.env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const oidcToken = process.env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (oidcUrl && oidcToken) {
    const res = await fetch(`${oidcUrl}&audience=${encodeURIComponent(BACKUP_URL)}`, {
      headers: { Authorization: `Bearer ${oidcToken}` },
    });
    if (!res.ok) throw new Error(`github oidc token request failed: HTTP ${res.status}`);
    return `Bearer ${(await res.json()).value}`;
  }
  throw new Error('no credential for the backup receiver: set FIREBASE_SA_KEY or BACKUP_TOKEN, or run inside GitHub Actions');
}

async function accessToken() {
  if (process.env.GOOGLE_ACCESS_TOKEN) return process.env.GOOGLE_ACCESS_TOKEN;
  const raw = process.env.FIREBASE_SA_KEY;
  if (!raw) throw new Error('FIREBASE_SA_KEY is not set');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(signature)}` }),
  });
  if (!res.ok) throw new Error(`token exchange failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

const stable = (v) => {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') {
    return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]));
  }
  return v;
};
const fingerprint = (fields) => crypto.createHash('sha256').update(JSON.stringify(stable(fields || {}))).digest('hex');

async function listBackups() {
  const res = await fetch(`${BACKUP_URL}/list`, { headers: { Authorization: await backupAuthHeader() } });
  if (!res.ok) throw new Error(`list failed: HTTP ${res.status}`);
  const j = await res.json();
  return (j.objects || []).sort((a, b) => String(b.key).localeCompare(String(a.key)));
}

async function main() {
  if (!BACKUP_URL) throw new Error('BACKUP_URL is required');
  if (!COLLECTION) throw new Error('COLLECTION is required (for example: ads)');

  let name = process.env.BACKUP_NAME || '';
  if (!name) {
    const objects = await listBackups();
    if (!objects.length) throw new Error('no backups in the bucket');
    name = objects[0].key.replace(/^firestore\//, '');
    console.log(`newest backup: ${name} (${objects[0].size} bytes, ${objects[0].uploaded})`);
  }

  const res = await fetch(`${BACKUP_URL}/backup/${encodeURIComponent(name)}`, { headers: { Authorization: await backupAuthHeader() } });
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const gz = Buffer.from(await res.arrayBuffer());
  const dump = JSON.parse(gunzipSync(gz).toString('utf8'));

  const source = (dump.collections || []).find((c) => c.path === COLLECTION);
  if (!source) {
    const available = (dump.collections || []).map((c) => `${c.path} (${c.count})`).join(', ');
    throw new Error(`collection "${COLLECTION}" is not in this backup. Available: ${available || 'none'}`);
  }
  console.log(`backup taken at ${dump.takenAt}; restoring "${COLLECTION}" with ${source.count} documents`);

  const scratch = (process.env.SCRATCH || `_restore_${new Date().toISOString().replace(/[:.]/g, '-')}`).replace(/\/$/, '');
  const token = await accessToken();
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  let written = 0;
  const expected = new Map();
  for (const doc of source.documents) {
    const id = doc.name.split('/').pop();
    expected.set(id, fingerprint(doc.fields));
    const body = JSON.stringify({ fields: doc.fields || {} });
    const put = await fetch(`${BASE}/${scratch}?documentId=${encodeURIComponent(id)}`, { method: 'POST', headers: auth, body });
    if (!put.ok) throw new Error(`write ${id} failed: HTTP ${put.status} ${(await put.text()).slice(0, 200)}`);
    written += 1;
  }

  let matched = 0;
  const mismatches = [];
  for (const [id, want] of expected) {
    const got = await fetch(`${BASE}/${scratch}/${encodeURIComponent(id)}`, { headers: auth });
    if (!got.ok) { mismatches.push(`${id}: read HTTP ${got.status}`); continue; }
    const doc = await got.json();
    const have = fingerprint(doc.fields);
    if (have === want) matched += 1; else mismatches.push(`${id}: fields differ (${want.slice(0, 8)} vs ${have.slice(0, 8)})`);
  }

  console.log(`scratch collection: ${scratch}`);
  console.log(`documents in backup: ${source.count}`);
  console.log(`documents written:   ${written}`);
  console.log(`documents matching:  ${matched}`);
  console.log(`mismatches:          ${mismatches.length}`);
  for (const m of mismatches.slice(0, 20)) console.log(`  - ${m}`);

  if (!KEEP) {
    let removed = 0;
    for (const id of expected.keys()) {
      const del = await fetch(`${BASE}/${scratch}/${encodeURIComponent(id)}`, { method: 'DELETE', headers: auth });
      if (del.ok) removed += 1;
    }
    const left = await fetch(`${BASE}/${scratch}?pageSize=5`, { headers: auth });
    const leftJson = left.ok ? await left.json() : {};
    console.log(`scratch removed:     ${removed} of ${expected.size} (documents left: ${(leftJson.documents || []).length})`);
  } else {
    console.log(`scratch kept at ${scratch} (KEEP_SCRATCH=1)`);
  }

  if (mismatches.length || matched !== source.count) {
    console.error('RESTORE DID NOT MATCH THE BACKUP');
    process.exit(1);
  }
  console.log('RESTORE MATCHES THE BACKUP');
}

main().catch((err) => {
  console.error(String(err && err.stack || err));
  process.exit(1);
});
