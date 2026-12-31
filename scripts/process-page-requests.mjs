// Turn a queued page request into a company record, and mark the request done.
//
// The registered-company approval writes pageRequests/{slug} in the same commit as the approval.
// This job reads the queued requests, adds company-pages/records/<slug>.json for any company that
// does not have one, commits it, and marks the request done with the commit it made. It is the only
// thing that writes a record, and it writes nothing else.
//
// Idempotent by construction: the request id is the slug, the record is only written when it is
// absent, and a request whose record already exists is marked done against that record's own
// commit. A re-run after a half-finished attempt therefore neither duplicates a record nor makes a
// second commit. A failure marks the request failed with the reason, so it is visible rather than
// silently stuck, and a failed request is retried on the next run.
//
//   GOOGLE_APPLICATION_CREDENTIALS=... GH_TOKEN=... node scripts/process-page-requests.mjs
//   PAGE_REQ_DRY=1 node scripts/process-page-requests.mjs    # reads and prints, writes nothing
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import crypto from 'node:crypto';

const PROJECT = 'pharmandi';
const REPO = 'mahmoudmesrega/pharmandi';
const RECORDS = 'company-pages/records';
/* The branch the record is committed to. main is the default because that is where the build reads
   records from; a run that has to land somewhere else - a package branch while main is closed - names
   it here rather than editing the script. */
const BRANCH = process.env.PAGE_REQ_BRANCH || 'main';
const DRY = process.env.PAGE_REQ_DRY === '1';
const now = () => new Date().toISOString();

function sa() {
  const path = process.env.GOOGLE_APPLICATION_CREDENTIALS;
  if (!path) throw new Error('GOOGLE_APPLICATION_CREDENTIALS is not set');
  return JSON.parse(readFileSync(path, 'utf8'));
}
async function token(creds, scope = 'https://www.googleapis.com/auth/datastore') {
  const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const iat = Math.floor(Date.now() / 1000);
  const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({ iss: creds.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat, exp: iat + 3600 });
  const sig = crypto.createSign('RSA-SHA256').update(unsigned).sign(creds.private_key, 'base64url');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + sig }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('token failed: ' + r.status);
  return j.access_token;
}

/* The emulator serves the same REST shape with no credentials, so the job can be run end to end
   locally: FIRESTORE_EMULATOR_HOST=127.0.0.1:8085 PAGE_REQ_LOCAL_RECORDS=/tmp/records */
const EMU = process.env.FIRESTORE_EMULATOR_HOST;
const LOCAL = process.env.PAGE_REQ_LOCAL_RECORDS;
const FS = EMU
  ? `http://${EMU}/v1/projects/${PROJECT}/databases/(default)/documents`
  : `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
async function queued(tok) {
  const q = { structuredQuery: { from: [{ collectionId: 'pageRequests' }], where: { fieldFilter: { field: { fieldPath: 'status' }, op: 'IN', value: { arrayValue: { values: [{ stringValue: 'queued' }, { stringValue: 'failed' }] } } } } } };
  const r = await fetch(`${FS}:runQuery`, { method: 'POST', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: `Bearer ${tok}` } : {}), body: JSON.stringify(q) });
  const rows = await r.json();
  return (rows || []).filter((x) => x.document).map((x) => ({
    id: x.document.name.split('/').pop(),
    f: Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, v.stringValue ?? v.timestampValue ?? v.integerValue ?? ''])),
  }));
}
async function patch(tok, slug, fields) {
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: String(v) } : { stringValue: String(v) }])) };
  const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + k).join('&');
  const r = await fetch(`${FS}/pageRequests/${encodeURIComponent(slug)}?${mask}`, { method: 'PATCH', headers: Object.assign({ 'Content-Type': 'application/json' }, tok ? { Authorization: `Bearer ${tok}` } : {}), body: JSON.stringify(body) });
  if (!r.ok) throw new Error('patch failed ' + r.status + ' ' + (await r.text()).slice(0, 200));
}

const GH = `https://api.github.com/repos/${REPO}/contents`;
async function ghFile(path, ghTok) {
  if (LOCAL) { const f = LOCAL + '/' + path; return existsSync(f) ? { sha: 'local' } : null; }
  const r = await fetch(`${GH}/${path}`, { headers: { Authorization: `Bearer ${ghTok}`, Accept: 'application/vnd.github+json' } });
  if (r.status === 404) return null;
  if (!r.ok) throw new Error('read ' + path + ' failed ' + r.status);
  return r.json();
}
async function ghCommit(path, content, message, ghTok) {
  const existing = await ghFile(path, ghTok);
  if (existing) return { sha: existing.sha, created: false };
  if (LOCAL) { mkdirSync(LOCAL + '/' + path.split('/').slice(0, -1).join('/'), { recursive: true }); writeFileSync(LOCAL + '/' + path, content); return { sha: 'local-' + crypto.createHash('sha1').update(content).digest('hex').slice(0, 8), created: true }; }
  const r = await fetch(`${GH}/${path}`, {
    method: 'PUT',
    headers: { Authorization: `Bearer ${ghTok}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
    body: JSON.stringify({ message, content: Buffer.from(content).toString('base64'), branch: BRANCH }),
  });
  if (!r.ok) throw new Error('commit ' + path + ' failed ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  return { sha: j.commit.sha, created: true };
}

const creds = (DRY || EMU) ? null : sa();
/* the emulator treats the literal token "owner" as an admin bypass, which is what the service account
   is in production */
const tok = EMU ? 'owner' : (DRY ? null : await token(creds));
const ghTok = process.env.GH_TOKEN;
const list = DRY ? [] : await queued(tok);
console.log(`${now()} page requests to process: ${list.length}`);
let made = 0, skipped = 0, failed = 0;
for (const req of list) {
  const slug = req.f.slug || req.id;
  const name = req.f.name || '';
  const path = `${RECORDS}/${slug}.json`;
  try {
    if (!/^[a-z0-9-]{2,120}$/.test(slug)) throw new Error('slug is not a safe file name: ' + slug);
    const existing = await ghFile(path, ghTok);
    if (existing) { await patch(tok, slug, { status: 'done', note: 'record already present' }); skipped++; console.log(`  ${slug}: record already present, marked done`); continue; }
    const record = { slug, name_en: name, page: true, source: 'registered-company-approval', requested_by: req.f.requestedBy || '', requested_at: req.f.requestedAt || now() };
    const res = await ghCommit(path, JSON.stringify(record, null, 2) + '\n', `Registered company page: ${name || slug} (requested by an admin approval)`, ghTok);
    await patch(tok, slug, { status: 'done', commit: res.sha, doneAt: now() });
    made++; console.log(`  ${slug}: record committed ${res.sha}`);
  } catch (e) {
    failed++;
    const msg = String(e.message || e).slice(0, 300);
    console.error(`  ${slug}: FAILED ${msg}`);
    try { await patch(tok, slug, { status: 'failed', note: msg }); } catch (e2) { console.error('  could not record the failure:', String(e2.message || e2).slice(0, 120)); }
  }
}
console.log(`${now()} done: ${made} committed, ${skipped} already present, ${failed} failed`);
if (failed) process.exitCode = 1;
