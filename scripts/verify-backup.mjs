#!/usr/bin/env node
// Prove that the newest dump in the backup bucket is recent, complete, and matches the database.
//
// This is the check the pipeline was missing. The nightly job uploads a file and says it succeeded;
// nothing compared that file to the source, so a dump that quietly stopped carrying a collection
// would have looked healthy. Run it after every backup, and once a day on its own schedule so a
// backup job that stops running altogether is caught within a day.
//
// Environment:
//   BACKUP_URL          the receiver (required)
//   BACKUP_NAME         blank = newest object
//   SOURCE_PROJECT      default: the project recorded inside the dump
//   MAX_AGE_HOURS       default 25 (the RPO plus an hour)
//   ALERT_*             optional alert transport, see scripts/lib/alert.mjs
//   FIREBASE_SA_KEY / GOOGLE_ACCESS_TOKEN   read access to the source database
//   FIREBASE_PROJECT / GOOGLE_CLOUD_PROJECT fallback when the dump records no project
//
// Exit: 0 the newest dump is good; 1 it is not (an alert is dispatched first).

import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { accessToken, backupAuthHeader } from './lib/gcp-auth.mjs';
import { firestoreBase } from './lib/firestore-url.mjs';
import { DEFAULT_MAX_AGE_HOURS, assess, compareStoredHash } from './lib/backup-checks.mjs';
import { AlertNotConfigured, configuredTransports, dispatch } from './lib/alert.mjs';

const BACKUP_URL = (process.env.BACKUP_URL || '').replace(/\/$/, '');
const MAX_AGE_HOURS = Number(process.env.MAX_AGE_HOURS || DEFAULT_MAX_AGE_HOURS);
const MAX_WALK = Number(process.env.MAX_WALK || 5000);

const documentsUrl = (project) => firestoreBase(project);

async function getJson(url, token, init = {}) {
  const res = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', ...(init.headers || {}) },
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${url} -> HTTP ${res.status} ${text.slice(0, 200)}`);
  return text ? JSON.parse(text) : {};
}

async function listCollectionIds(token, base, docPath) {
  const out = [];
  let pageToken = '';
  do {
    const url = `${base}${docPath ? `/${docPath}` : ''}:listCollectionIds`;
    const j = await getJson(url, token, {
      method: 'POST',
      body: JSON.stringify({ pageSize: 1000, ...(pageToken ? { pageToken } : {}) }),
    });
    out.push(...(j.collectionIds || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return out;
}

async function readDocs(token, base, collectionPath) {
  const docs = [];
  let pageToken = '';
  do {
    const url = `${base}/${collectionPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const j = await getJson(url, token);
    docs.push(...(j.documents || []));
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return docs;
}

// Walks the source the same way scripts/backup-firestore.mjs walks it, so the two inventories are
// comparable path for path. Capped so the watchdog cannot turn into a full database read.
async function sourceInventory(token, project) {
  const base = documentsUrl(project);
  const counts = {};
  let visited = 0;
  let truncated = false;

  const walk = async (collectionPath) => {
    const docs = await readDocs(token, base, collectionPath);
    counts[collectionPath] = docs.length;
    visited += docs.length;
    for (const doc of docs) {
      if (visited > MAX_WALK) { truncated = true; return; }
      const id = String(doc.name).split('/').filter(Boolean).pop();
      const subs = await listCollectionIds(token, base, `${collectionPath}/${id}`);
      for (const sub of subs) {
        if (truncated) return;
        await walk(`${collectionPath}/${id}/${sub}`);
      }
    }
  };

  const roots = await listCollectionIds(token, base, '');
  for (const name of roots) {
    if (truncated) break;
    await walk(name);
  }
  return { counts, truncated, visited };
}

async function main() {
  const startedAt = new Date();
  if (!BACKUP_URL) throw new Error('BACKUP_URL is required');

  const authHeader = await backupAuthHeader();
  const listRes = await fetch(`${BACKUP_URL}/list`, { headers: { Authorization: authHeader } });
  if (!listRes.ok) throw new Error(`listing the bucket failed: HTTP ${listRes.status}`);
  const objects = (await listRes.json()).objects || [];

  let name = process.env.BACKUP_NAME || '';
  if (!name) {
    if (!objects.length) {
      await report({ ok: false, failures: ['the backup bucket holds no dump at all'], warnings: [], objects: 0 });
      process.exit(1);
    }
    const newest = objects.slice().sort((a, b) => String(b.key).localeCompare(String(a.key)))[0];
    name = String(newest.key).replace(/^firestore\//, '');
  }

  const res = await fetch(`${BACKUP_URL}/backup/${encodeURIComponent(name)}`, { headers: { Authorization: authHeader } });
  if (!res.ok) throw new Error(`downloading ${name} failed: HTTP ${res.status}`);
  const storedSha = String(res.headers.get('x-stored-sha256') || '').trim();
  const gz = Buffer.from(await res.arrayBuffer());
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');
  const hashCheck = compareStoredHash({ name, computed: sha256, stored: storedSha });
  if (!hashCheck.ok) {
    await report({ ok: false, failures: hashCheck.failures, warnings: [], name, sha256, objects: objects.length });
    process.exit(1);
  }
  let dump;
  try {
    dump = JSON.parse(gunzipSync(gz).toString('utf8'));
  } catch (err) {
    await report({
      ok: false,
      failures: [`${name} does not decode: ${err.message}`],
      warnings: [],
      name,
      sha256,
      objects: objects.length,
    });
    process.exit(1);
  }

  const sourceProject = process.env.SOURCE_PROJECT || dump.project || process.env.FIREBASE_PROJECT || process.env.GOOGLE_CLOUD_PROJECT;
  if (!sourceProject) throw new Error('cannot tell which project to compare against: the dump records none and SOURCE_PROJECT is unset');

  const token = await accessToken();
  const inventory = await sourceInventory(token, sourceProject);
  const result = assess({ objects, dump, sourceCounts: inventory.counts, now: startedAt, maxAgeHours: MAX_AGE_HOURS });
  result.warnings.push(...hashCheck.warnings);
  if (inventory.truncated) {
    result.warnings.push(
      `the source walk stopped after ${inventory.visited} documents (MAX_WALK=${MAX_WALK}), so collections below that point were not compared`,
    );
  }

  await report({
    ...result,
    name,
    sha256,
    sourceProject,
    objects: objects.length,
    maxAgeHours: MAX_AGE_HOURS,
    startedAt: startedAt.toISOString(),
  });
  process.exit(result.ok ? 0 : 1);
}

async function report(result) {
  const transports = configuredTransports();
  const lines = [];
  lines.push(result.ok ? `backup check: OK` : `backup check: FAILED`);
  if (result.name) lines.push(`  newest dump: ${result.name} sha256=${result.sha256}`);
  if (result.freshness) lines.push(`  age: ${result.freshness.ageHours} h (limit ${result.maxAgeHours ?? MAX_AGE_HOURS} h)`);
  if (result.summary) lines.push(`  dump: ${result.summary.collections} collections, ${result.summary.documents} documents, taken ${result.summary.takenAt}`);
  if (result.failures?.length) for (const f of result.failures) lines.push(`  FAIL: ${f}`);
  if (result.warnings?.length) for (const w of result.warnings) lines.push(`  warn: ${w}`);
  lines.push(`  alert transports: ${transports.length ? transports.join(', ') : 'none configured'}`);
  console.log(lines.join('\n'));
  console.log(JSON.stringify(result, null, 2));

  if (result.ok) return;

  const alert = {
    subject: 'Pharmandi: the Firestore backup is not good',
    body: [
      ...(result.failures || []).map((f) => `- ${f}`),
      result.name ? `Newest dump: ${result.name}` : 'No dump was found.',
      'Nothing has been restored. Check the Firestore backup workflow runs, then re-run it with mode=backup.',
    ].join('\n'),
    facts: { failures: result.failures || [], dump: result.name ?? null, sha256: result.sha256 ?? null },
  };

  try {
    const delivered = await dispatch(alert);
    console.log(`alert dispatched: ${JSON.stringify(delivered)}`);
  } catch (err) {
    if (err instanceof AlertNotConfigured) {
      // Visible in the run summary and in the job log, which is all that is left without a transport.
      console.log(`::error::${err.message}`);
      console.log('ALERT NOT SENT: no transport configured');
    } else {
      console.log(`::warning::alert dispatch failed: ${err && err.message}`);
    }
  }
}

main().catch((err) => {
  console.error(String((err && err.stack) || err));
  process.exit(1);
});
