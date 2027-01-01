// PH-09: does a stored CV file that refuses to delete leave an orphan behind, silently?
//   node /tmp/ph09.mjs <page file> <label>
import { readFileSync } from 'node:fs';

/* the page under test is the one in this repo; the old default pointed at a scratch copy under
   /tmp, so a run could pass or fail on a snapshot nobody was editing */
const FILE = process.argv[2] || 'site/index.html';
const LABEL = process.argv[3] || 'page';
const src = readFileSync(FILE, 'utf8');

function extractFn(name) {
  const start = src.indexOf('function ' + name + '(');
  if (start < 0) return null;
  const end = src.indexOf('\nfunction ', start + 5);
  return src.slice(start, end < 0 ? undefined : end).trim();
}

const names = ['deleteCvFile', 'cvOrphanList', 'cvOrphanPush', 'cvOrphanDrop', 'flushCvOrphans'];
const bodies = names.map(n => extractFn(n)).filter(Boolean);
console.log('== ' + LABEL);
console.log('found:', names.map(n => n + ':' + !!extractFn(n)).join(' '));

/* PH-09 (12 Dec 2026): this used to match window.alert(...) literally. The page stopped using
   blocking alerts - it shows the same sentence through pmSay() - and the check went red against
   code that does the right thing. It now asks the behavioural question: is there a guard on the
   file's result that returns before the record is deleted, and does it tell the person? */
/* 27 Dec 2026 split the work: cvRemove decides which row to remove and hands it to cvRemoveWith,
   which holds the file-then-record gate. The gate is checked against the delete call itself, so it
   holds wherever the call lives and the check does not break when the functions are moved around. */
/* the first deleteCv(c.id call in the page belongs to the replacement path, so the gate is looked
   for inside the remove function itself */
const wStart = src.indexOf('function cvRemoveWith(');
const delAt = wStart > -1 ? src.indexOf('BE.deleteCv(c.id', wStart) : src.indexOf('BE.deleteCv(c.id');
const gate = delAt > -1 ? src.slice(Math.max(0, delAt - 1200), delAt) : '';
const gatedRecord = delAt > -1
  && /if\(!ok\)/.test(gate)
  && /return null;/.test(gate)
  && /(pmSay|window\.alert)\(t\('cv_remove_file_failed'\)\)/.test(gate);
const dropUsesHelper = !/deleteCvFile\(u\)\.then\(function\(ok\)\{ return ok\|\|deleteCvFile\(u\); \}\)/.test(src);
const loadFlushes = /flushCvOrphans\(\);/.test(src);

function makeEnv(failTimes) {
  const store = new Map();
  let calls = 0;
  const env = {
    lsGet: (k, d) => (store.has(k) ? store.get(k) : d),
    lsSet: (k, v) => { store.set(k, v); },
    fetch: async () => { calls++; if (calls <= failTimes) throw new Error('network'); return { ok: true }; },
    UPLOAD_URL: 'https://pharmandi-upload.pharmandi9.workers.dev',
  };
  env.window = { BE: { token: async () => 'tok' } };
  const code = bodies.join('\n') + '\nreturn {' + names.filter(n => extractFn(n)).map(n => n + ':' + n).join(',') + '};';
  const built = new Function('window', 'BE', 'fetch', 'lsGet', 'lsSet', 'UPLOAD_URL', code)(env.window, env.window.BE, env.fetch, env.lsGet, env.lsSet, env.UPLOAD_URL);
  return { ...built, store, calls: () => calls };
}

const rows = [];
const rec = (n, ok, detail) => rows.push({ n, ok, detail });
const URL1 = 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/u1/a.pdf';

// 1. a delete that succeeds first time
{
  const e = makeEnv(0);
  const ok = await e.deleteCvFile(URL1);
  rec('a delete that works removes the object', ok === true && e.calls() === 1, JSON.stringify({ ok, calls: e.calls() }));
}

// 2. a delete the network refuses: retried once, then remembered
{
  const e = makeEnv(99);
  const ok = await e.deleteCvFile(URL1);
  const queued = (e.store.get('pm_cv_orphans') || []);
  rec('a refused delete is retried once', e.calls() === 2, JSON.stringify({ calls: e.calls() }));
  rec('a file that still will not go is remembered, not forgotten', ok === false && queued.indexOf(URL1) >= 0, JSON.stringify({ ok, queued }));
}

// 3. the remembered file is deleted on the next page load
{
  const e = makeEnv(0);
  e.store.set('pm_cv_orphans', [URL1]);
  const flushed = e.flushCvOrphans ? await e.flushCvOrphans() : -1;
  rec('the next page load clears the queue', flushed === 1 && (e.store.get('pm_cv_orphans') || []).length === 0, JSON.stringify({ flushed, left: e.store.get('pm_cv_orphans') }));
}

// 4. the page wiring: the record is not deleted while its file is still there
rec('the record is kept when its file will not go', gatedRecord, 'cvRemove');
rec('the replacement path uses the same retrying helper', dropUsesHelper, 'dropOldCvs');
rec('the queue is retried when the CV list loads', loadFlushes, 'cvLoad');

let pass = 0;
for (const r of rows) { if (r.ok) pass++; console.log(`${r.ok ? 'PASS' : 'FAIL'}  ${r.n}  ${r.detail}`); }
console.log(`${pass}/${rows.length} passed`);
process.exit(pass === rows.length ? 0 : 1);
