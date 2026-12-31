// Rebuild the public CV totals from the CV documents themselves.
//
// 27 Dec 2026, AUD-10: the totals are a set of counters (cv_stats/<qual>) written beside each CV, and
// nothing reconciles them with the documents. Measured on production: zero CV documents and public totals
// of Pharmacists 1 and Technicians 1. This script counts the documents and reports what each counter should
// hold. It writes only with --apply, and it never deletes a CV.
//
//   node scripts/reconcile-cv-stats.mjs            report only (the default)
//   node scripts/reconcile-cv-stats.mjs --apply    write the corrected counters
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const PROJECT = 'pharmandi';
const SA_FILE = process.env.FIREBASE_SA_FILE || '/home/sandbox/.vault/firebase-service-account-pharmandi-deployer-50008b/password';
const APPLY = process.argv.includes('--apply');
const QUALS = ['pharmacy', 'medicine', 'science', 'engineering', 'technical', 'commerce', 'bachelor', 'other'];

const b64 = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function token() {
  const sa = JSON.parse(readFileSync(SA_FILE, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' +
    b64(JSON.stringify({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const jwt = unsigned + '.' + b64(signer.sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('no access token: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

const T = await token();
const H = { Authorization: 'Bearer ' + T };
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

// every CV document, counted by the qualification it carries
const counts = Object.fromEntries(QUALS.map((q) => [q, 0]));
let pageToken = null, total = 0, unqualified = 0;
do {
  const u = `${BASE}/cvs?pageSize=300${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
  const r = await (await fetch(u, { headers: H })).json();
  for (const d of r.documents || []) {
    total++;
    const q = d.fields && d.fields.qual && d.fields.qual.stringValue;
    if (q && counts[q] !== undefined) counts[q]++; else unqualified++;
  }
  pageToken = r.nextPageToken || null;
} while (pageToken);

// what the counters hold now
const stats = {};
const sr = await (await fetch(`${BASE}/cv_stats?pageSize=50`, { headers: H })).json();
for (const d of sr.documents || []) {
  const q = d.name.split('/').pop();
  stats[q] = Number((d.fields && d.fields.n && d.fields.n.integerValue) || 0);
}

console.log(`CV documents: ${total}${unqualified ? ` (${unqualified} with no recognised qualification)` : ''}`);
let drift = 0;
for (const q of QUALS) {
  const now = stats[q] ?? 0, should = counts[q];
  const flag = now === should ? 'ok' : 'DRIFT';
  if (now !== should) drift++;
  console.log(`  ${q.padEnd(11)} counter ${String(now).padStart(3)}  documents ${String(should).padStart(3)}  ${flag}`);
}
console.log(drift ? `${drift} counter(s) disagree with the documents` : 'every counter matches the documents');

if (APPLY && drift) {
  const writes = QUALS.filter((q) => (stats[q] ?? 0) !== counts[q]).map((q) => ({
    update: { name: `projects/${PROJECT}/databases/(default)/documents/cv_stats/${q}`, fields: { n: { integerValue: String(counts[q]) } } },
    updateMask: { fieldPaths: ['n'] },
  }));
  const r = await fetch(`${BASE}:commit`, { method: 'POST', headers: { ...H, 'Content-Type': 'application/json' }, body: JSON.stringify({ writes }) });
  console.log('apply:', r.status, (await r.text()).slice(0, 200));
} else if (drift) {
  console.log('nothing written; run with --apply to correct the counters');
}
