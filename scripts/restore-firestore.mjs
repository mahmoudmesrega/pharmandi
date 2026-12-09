#!/usr/bin/env node
// Restore Firestore documents out of a backup, into a project that is not production.
//
// Two modes, chosen by SCOPE:
//   SCOPE=<collection>  drill mode. Writes that collection under a scratch collection (_restore_…),
//                       reads every document back, compares field by field, then removes the scratch
//                       copy. No real collection path is ever written.
//   SCOPE=all           full restore, at the dump's own collection paths, so the target is a faithful
//                       copy of the source and its counts mean something. Refused unless every one of
//                       those collections is empty in the target, so it cannot overwrite anything.
//
// The guards live in scripts/lib/restore-guards.mjs and run before any network call: the target must
// be named and must not be production, the scope must exist in the dump, CONFIRM_RESTORE must read
// exactly "restore <project> <scope>", and a scratch write must land under _restore_….
//
// Environment:
//   TARGET_PROJECT     required; the project to write into. Never pharmandi.
//   SCOPE              required; a collection path, or "all".
//   CONFIRM_RESTORE    required; exactly "restore <TARGET_PROJECT> <SCOPE>".
//   BACKUP_URL         https://pharmandi-backup-receiver.pharmandi9.workers.dev
//   BACKUP_NAME        blank = newest object in the bucket.
//   SCRATCH            drill mode only; defaults to _restore_<timestamp>.
//   KEEP_SCRATCH=1     drill mode only; leave the scratch collection in place for inspection.
//   VERIFY             "fields" (default) compares every document's fields; "count" only counts.
//   RESTORE_REPORT     optional path; the JSON report is written there as well as printed.
//   FIREBASE_SA_KEY    service account JSON, or GOOGLE_ACCESS_TOKEN, or GitHub OIDC inside Actions.
//
// Output: a JSON report on stdout after the human-readable log, so a run can be recorded as evidence.

import crypto from 'node:crypto';
import { gunzipSync } from 'node:zlib';
import { writeFileSync } from 'node:fs';
import { performance } from 'node:perf_hooks';
import { accessToken, backupAuthHeader } from './lib/gcp-auth.mjs';
import { firestoreBase } from './lib/firestore-url.mjs';
import {
  GuardError,
  planRestore,
  requireConfirm,
  requireScope,
  requireTargetProject,
  resolveScratch,
  assertTargetEmpty,
} from './lib/restore-guards.mjs';

const BACKUP_URL = (process.env.BACKUP_URL || '').replace(/\/$/, '');
const VERIFY = process.env.VERIFY || 'fields';
const KEEP = process.env.KEEP_SCRATCH === '1';

const stable = (v) => {
  if (Array.isArray(v)) return v.map(stable);
  if (v && typeof v === 'object') return Object.fromEntries(Object.keys(v).sort().map((k) => [k, stable(v[k])]));
  return v;
};
const fingerprint = (fields) => crypto.createHash('sha256').update(JSON.stringify(stable(fields || {}))).digest('hex');
const docId = (doc) => String(doc.name).split('/').filter(Boolean).pop();
const depth = (path) => path.split('/').length;

async function main() {
  const startedAt = new Date();
  const clock = performance.now();

  // --- Guards first. No network call happens until these pass, so a wrong environment fails in
  // --- milliseconds instead of after a download. The dump-dependent checks run again below.
  const targetProject = requireTargetProject(process.env.TARGET_PROJECT);
  const scope = requireScope(process.env.SCOPE ?? process.env.COLLECTION);
  requireConfirm(process.env.CONFIRM_RESTORE, targetProject, scope);
  // In drill mode the source collection is the scope, so the scratch name can be judged now too.
  if (scope !== 'all') resolveScratch(process.env.SCRATCH, scope, startedAt);
  let plan = null;

  if (!BACKUP_URL) throw new Error('BACKUP_URL is required');
  const base = (project) => firestoreBase(project);

  // --- Read the dump -------------------------------------------------------------------------
  const authHeader = await backupAuthHeader();
  let name = process.env.BACKUP_NAME || '';
  if (!name) {
    const res = await fetch(`${BACKUP_URL}/list`, { headers: { Authorization: authHeader } });
    if (!res.ok) throw new Error(`list failed: HTTP ${res.status}`);
    const objects = (await res.json()).objects || [];
    if (!objects.length) throw new Error('no backups in the bucket');
    const newest = objects.slice().sort((a, b) => String(b.key).localeCompare(String(a.key)))[0];
    name = String(newest.key).replace(/^firestore\//, '');
    console.log(`newest backup: ${name} (${newest.size} bytes, ${newest.uploaded})`);
  }

  const res = await fetch(`${BACKUP_URL}/backup/${encodeURIComponent(name)}`, { headers: { Authorization: authHeader } });
  if (!res.ok) throw new Error(`download failed: HTTP ${res.status}`);
  const gz = Buffer.from(await res.arrayBuffer());
  const sha256 = crypto.createHash('sha256').update(gz).digest('hex');
  const dump = JSON.parse(gunzipSync(gz).toString('utf8'));
  console.log(`backup ${name} sha256=${sha256} taken at ${dump.takenAt}`);

  // --- Guards that need the dump, then the plan ----------------------------------------------
  plan = planRestore(process.env, dump, startedAt);
  const BASE = base(plan.project);
  const token = await accessToken();
  const auth = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  console.log(`target project: ${plan.project} (source was ${plan.sourceProject})`);
  console.log(`mode: ${plan.mode}${plan.scratch ? ` into ${plan.scratch}` : ' at the dump collection paths'}`);
  console.log(`scope: ${plan.scope} -> ${plan.collections.length} collection(s), ${plan.collections.reduce((n, c) => n + c.count, 0)} documents`);

  if (plan.mode === 'inplace') {
    const listDocumentIds = async (path) => {
      const page = await fetch(`${BASE}/${path}?pageSize=1`, { headers: auth });
      if (!page.ok) {
        const body = await page.text();
        throw new Error(`cannot read ${plan.project}/${path}: HTTP ${page.status} ${body.slice(0, 200)}`);
      }
      return ((await page.json()).documents || []).map((d) => d.name);
    };
    await assertTargetEmpty(plan.collections, listDocumentIds);
    console.log('pre-flight: every target collection is empty');
  }

  // --- Write ---------------------------------------------------------------------------------
  const report = {
    targetProject: plan.project,
    sourceProject: plan.sourceProject,
    mode: plan.mode,
    scope: plan.scope,
    scratch: plan.scratch,
    backup: { name, sha256, takenAt: dump.takenAt, bytes: gz.length },
    startedAt: startedAt.toISOString(),
    verify: VERIFY,
    collections: [],
    ok: false,
  };

  const ordered = plan.collections.slice().sort((a, b) => depth(a.path) - depth(b.path));
  for (const source of ordered) {
    const t0 = performance.now();
    const targetPath = plan.mode === 'scratch' ? plan.scratch : source.path;
    const expected = new Map();
    let written = 0;

    for (const doc of source.documents) {
      const id = docId(doc);
      expected.set(id, fingerprint(doc.fields));
      const put = await fetch(`${BASE}/${targetPath}?documentId=${encodeURIComponent(id)}`, {
        method: 'POST',
        headers: auth,
        body: JSON.stringify({ fields: doc.fields || {} }),
      });
      if (!put.ok) throw new Error(`write ${targetPath}/${id} failed: HTTP ${put.status} ${(await put.text()).slice(0, 200)}`);
      written += 1;
    }

    // --- Verify ------------------------------------------------------------------------------
    let matched = 0;
    const mismatches = [];
    if (VERIFY === 'fields') {
      for (const [id, want] of expected) {
        const got = await fetch(`${BASE}/${targetPath}/${encodeURIComponent(id)}`, { headers: auth });
        if (!got.ok) { mismatches.push(`${id}: read HTTP ${got.status}`); continue; }
        const have = fingerprint((await got.json()).fields);
        if (have === want) matched += 1;
        else mismatches.push(`${id}: fields differ (${want.slice(0, 8)} vs ${have.slice(0, 8)})`);
      }
    } else {
      let seen = 0;
      let pageToken = '';
      do {
        const url = `${BASE}/${targetPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
        const got = await fetch(url, { headers: auth });
        if (!got.ok) throw new Error(`count ${targetPath} failed: HTTP ${got.status}`);
        const j = await got.json();
        seen += (j.documents || []).length;
        pageToken = j.nextPageToken || '';
      } while (pageToken);
      matched = seen;
      if (seen !== source.count) mismatches.push(`count ${seen} != ${source.count}`);
    }

    const entry = {
      path: source.path,
      targetPath,
      documents: source.count,
      written,
      matched,
      mismatches: mismatches.length,
      elapsedMs: Math.round(performance.now() - t0),
    };
    report.collections.push(entry);
    console.log(
      `  ${source.path}: ${source.count} in dump, ${written} written, ${matched} matched, ` +
      `${mismatches.length} mismatch(es), ${entry.elapsedMs} ms`,
    );
    for (const m of mismatches.slice(0, 20)) console.log(`    - ${m}`);
  }

  // --- Clean up the drill --------------------------------------------------------------------
  if (plan.mode === 'scratch' && !KEEP) {
    let removed = 0;
    for (const source of ordered) {
      for (const doc of source.documents) {
        const del = await fetch(`${BASE}/${plan.scratch}/${encodeURIComponent(docId(doc))}`, { method: 'DELETE', headers: auth });
        if (del.ok) removed += 1;
      }
    }
    const left = await fetch(`${BASE}/${plan.scratch}?pageSize=5`, { headers: auth });
    const leftCount = left.ok ? ((await left.json()).documents || []).length : -1;
    console.log(`scratch removed: ${removed} document(s); documents left: ${leftCount}`);
    report.scratchCleanup = { removed, left: leftCount };
  } else if (plan.mode === 'scratch') {
    console.log(`scratch kept at ${plan.scratch} (KEEP_SCRATCH=1)`);
    report.scratchCleanup = { removed: 0, left: null };
  }

  const mismatches = report.collections.reduce((n, c) => n + c.mismatches, 0);
  const restored = report.collections.reduce((n, c) => n + c.written, 0);
  const expectedTotal = report.collections.reduce((n, c) => n + c.documents, 0);
  report.totalDocuments = expectedTotal;
  report.restoredDocuments = restored;
  report.mismatches = mismatches;
  report.elapsedMs = Math.round(performance.now() - clock);
  report.finishedAt = new Date().toISOString();
  report.ok = mismatches === 0 && restored === expectedTotal;

  console.log('');
  console.log(`collections: ${report.collections.length}`);
  console.log(`documents in backup: ${expectedTotal}`);
  console.log(`documents written:   ${restored}`);
  console.log(`mismatches:          ${mismatches}`);
  console.log(`elapsed:             ${report.elapsedMs} ms`);
  console.log(JSON.stringify(report, null, 2));

  if (process.env.RESTORE_REPORT) {
    // The artifact is built from the field list below, not from the in-memory report: what lands
    // on disk has a shape this file names, and every value is normalised on the way out.
    const text = (v, max) => String(v ?? '').replace(/[^\x20-\x7E]/g, '').slice(0, max);
    const count = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);
    const sha = String(report.backup.sha256 ?? '');
    const artifact = {
      targetProject: text(report.targetProject, 64),
      sourceProject: text(report.sourceProject, 64),
      mode: text(report.mode, 16),
      scope: text(report.scope, 200),
      scratch: report.scratch ? text(report.scratch, 200) : null,
      backup: {
        name: text(report.backup.name, 200),
        sha256: /^[0-9a-f]{64}$/.test(sha) ? sha : '',
        takenAt: text(report.backup.takenAt, 40),
        bytes: count(report.backup.bytes),
      },
      startedAt: text(report.startedAt, 40),
      finishedAt: text(report.finishedAt, 40),
      verify: text(report.verify, 16),
      collections: report.collections.map((c) => ({
        path: text(c.path, 200),
        targetPath: text(c.targetPath, 200),
        documents: count(c.documents),
        written: count(c.written),
        matched: count(c.matched),
        mismatches: count(c.mismatches),
        elapsedMs: count(c.elapsedMs),
      })),
      scratchCleanup: report.scratchCleanup
        ? {
            removed: count(report.scratchCleanup.removed),
            left: report.scratchCleanup.left === null ? null : count(report.scratchCleanup.left),
          }
        : null,
      totalDocuments: count(report.totalDocuments),
      restoredDocuments: count(report.restoredDocuments),
      mismatches: count(report.mismatches),
      elapsedMs: count(report.elapsedMs),
      ok: report.ok === true,
    };
    writeFileSync(process.env.RESTORE_REPORT, JSON.stringify(artifact, null, 2) + '\n');
    console.log(`report written to ${process.env.RESTORE_REPORT}`);
  }

  if (!report.ok) {
    console.error('RESTORE DID NOT MATCH THE BACKUP');
    process.exit(1);
  }
  console.log('RESTORE MATCHES THE BACKUP');
}

main().catch((err) => {
  if (err instanceof GuardError) {
    console.error(`refused (${err.code}): ${err.message}`);
    process.exit(2);
  }
  console.error(String((err && err.stack) || err));
  process.exit(1);
});
