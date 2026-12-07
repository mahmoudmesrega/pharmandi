#!/usr/bin/env node
// Nightly Firestore backup.
//
// Reads every collection and subcollection of the project with a service account, writes one
// compressed JSON file, and stores it in the private R2 bucket through the backup receiver worker.
// Nothing is written into the repository: no file, no artifact, no branch.
//
// Environment:
//   FIREBASE_SA_KEY    service account JSON (or GOOGLE_ACCESS_TOKEN for a one-off run)
//   BACKUP_URL         https://pharmandi-backup-receiver.pharmandi9.workers.dev
//   BACKUP_TOKEN       bearer token the receiver expects
//   FIREBASE_PROJECT   default: pharmandi
//   FIRESTORE_DATABASE default: (default)

import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { countAndStore } from './count-users.mjs';

const PROJECT = process.env.FIREBASE_PROJECT || 'pharmandi';
const DATABASE = process.env.FIRESTORE_DATABASE || '(default)';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(DATABASE)}/documents`;
const BACKUP_URL = (process.env.BACKUP_URL || '').replace(/\/$/, '');
const BACKUP_TOKEN = process.env.BACKUP_TOKEN || '';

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

async function getJson(url, token, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status} ${text.slice(0, 300)}`);
  return text ? JSON.parse(text) : {};
}

async function listCollections(token, docPath) {
  const out = [];
  let pageToken = '';
  do {
    const url = `${BASE}${docPath ? '/' + docPath : ''}:listCollectionIds`;
    const j = await getJson(url, token, { method: 'POST', body: JSON.stringify({ pageSize: 1000, ...(pageToken ? { pageToken } : {}) }) });
    out.push(...(j.collectionIds || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

async function readCollection(token, collectionPath) {
  const docs = [];
  let pageToken = '';
  do {
    const url = `${BASE}/${collectionPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const j = await getJson(url, token);
    docs.push(...(j.documents || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return docs;
}

async function dumpCollection(token, collectionPath, sink) {
  const documents = await readCollection(token, collectionPath);
  sink.push({ path: collectionPath, count: documents.length, documents });
  process.stdout.write(`  ${collectionPath}: ${documents.length}\n`);
  for (const doc of documents) {
    const id = doc.name.split('/').pop();
    const subs = await listCollections(token, `${collectionPath}/${id}`);
    for (const sub of subs) await dumpCollection(token, `${collectionPath}/${id}/${sub}`, sink);
  }
}

async function main() {
  const startedAt = new Date();
  const token = await accessToken();
  console.log(`Backing up ${PROJECT}/${DATABASE} as of ${startedAt.toISOString()}`);

  const rootCollections = await listCollections(token, '');
  const collections = [];
  for (const name of rootCollections) await dumpCollection(token, name, collections);

  const totalDocs = collections.reduce((n, c) => n + c.count, 0);
  const payload = {
    project: PROJECT,
    database: DATABASE,
    takenAt: startedAt.toISOString(),
    collections,
  };
  const json = Buffer.from(JSON.stringify(payload));
  const gz = gzipSync(json, { level: 9 });
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');
  const stamp = startedAt.toISOString().replace(/[:.]/g, '-').replace('Z', 'Z');
  const name = `firestore-${stamp}.json.gz`;

  if (!BACKUP_URL) throw new Error('BACKUP_URL is required');
  const put = await fetch(`${BACKUP_URL}/backup/${encodeURIComponent(name)}`, {
    method: 'PUT',
    headers: {
      Authorization: await backupAuthHeader(),
      'Content-Type': 'application/gzip',
      'x-content-sha256': sha256,
    },
    body: gz,
  });
  const putBody = await put.text();
  if (!put.ok) throw new Error(`upload failed: HTTP ${put.status} ${putBody.slice(0, 300)}`);

  console.log(`collections: ${collections.length}, documents: ${totalDocs}, size: ${gz.length} bytes`);
  console.log(`stored as ${name} sha256=${sha256}`);
  console.log(putBody);
  if (totalDocs === 0) console.log('warning: the backup contains no documents');

  // One number, once a day: the registered account count the site's admin box shows. The page view
  // and visit numbers are Cloudflare Web Analytics now, so nothing here runs per visit.
  try {
    const registered = await countAndStore();
    console.log(`registered accounts: ${registered} (written to meta/authCount)`);
  } catch (err) {
    console.error(`registered account count failed: ${String((err && err.message) || err)}`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(String(err && err.stack || err));
  process.exit(1);
});
