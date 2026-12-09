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
//   FIREBASE_PROJECT   default: pharmandi
//
// The receiver is authenticated with the service account's own signed JWT, or with the GitHub
// Actions OIDC token. There is no static shared token on this path (RES-8).
//   FIRESTORE_DATABASE default: (default)

import crypto from 'node:crypto';
import { gzipSync } from 'node:zlib';
import { accessToken, backupAuthHeader } from './lib/gcp-auth.mjs';

const PROJECT = process.env.FIREBASE_PROJECT || 'pharmandi';
const DATABASE = process.env.FIRESTORE_DATABASE || '(default)';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/${encodeURIComponent(DATABASE)}/documents`;
const BACKUP_URL = (process.env.BACKUP_URL || '').replace(/\/$/, '');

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
}

main().catch((err) => {
  console.error(String(err && err.stack || err));
  process.exit(1);
});
