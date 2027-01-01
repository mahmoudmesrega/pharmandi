#!/usr/bin/env node
/* The live reject-and-resubmit, on the QA company only.
 *
 *   node scripts/qa-live-reject-resubmit.mjs --read     read the QA claim's state, change nothing
 *   node scripts/qa-live-reject-resubmit.mjs --steps    print the two UI steps and what to record
 *
 * Why this exists: the deployed ruleset may or may not carry the resubmission clause the live client
 * expects, and that cannot be settled by reading a file - only by a real rejection on a test claim
 * and a real resubmission. The auditor is not cleared to write to production and does not hold a
 * session; this is the prepared procedure for the moment the QA company has a live page.
 *
 * WHAT IT WILL NOT DO, in code, not in a comment:
 *   - it never writes. The rejection is the owner's action in his own admin panel, and the
 *     resubmission is the QA company's action in its own claim page; this file only reads and reports.
 *   - it refuses any claim that is not the QA company's (the slug below, and the QA account's uid).
 *   - it never touches a real company's page.
 *
 * The QA pair: company "QA Test Company" (slug qa-test-company), claimant uid
 * RYQnbPYazuTTcsMYCWvSklnHCH12 (pharmandi9+qa.user2@gmail.com, verified). Do not use
 * mahmoudmesrega2026@gmail.com for anything.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync } from 'node:fs';

const QA_SLUG = 'qa-test-company';
const QA_UID = 'RYQnbPYazuTTcsMYCWvSklnHCH12';
const PROJECT = 'pharmandi';
const FS = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;

const args = process.argv.slice(2);
const wantRead = args.includes('--read');
const wantSteps = args.includes('--steps') || !args.length;

function token() {
  /* the service account the deploy uses; a read of one document needs only datastore scope */
  const file = '/tmp/sa-token';
  const fresh = () => {
    try {
      const raw = readFileSync(file, 'utf8').trim();
      /* the helper writes the bare token; an older version wrote JSON */
      if (raw.startsWith('{')) {
        const t = JSON.parse(raw);
        if (t.expires_at && Date.parse(t.expires_at) < Date.now() + 60000) return null;
        return t.access_token || null;
      }
      return raw || null;
    } catch { return null; }
  };
  const have = existsSync(file) ? fresh() : null;
  if (have) return have;
  execFileSync('node', ['/tmp/satoken.mjs'], { stdio: 'inherit' });
  const made = fresh();
  if (!made) throw new Error('no service-account token: /tmp/satoken.mjs did not produce one');
  return made;
}

function val(f) {
  if (!f) return null;
  if (f.stringValue !== undefined) return f.stringValue;
  if (f.timestampValue !== undefined) return f.timestampValue;
  if (f.booleanValue !== undefined) return f.booleanValue;
  if (f.integerValue !== undefined) return Number(f.integerValue);
  if (f.mapValue) return Object.fromEntries(Object.entries(f.mapValue.fields || {}).map(([k, v]) => [k, val(v)]));
  return null;
}

async function queryBy(field, value) {
  const tok = token();
  const body = { structuredQuery: { from: [{ collectionId: 'companyClaims' }],
    where: { fieldFilter: { field: { fieldPath: field }, op: 'EQUAL', value: { stringValue: value } } }, limit: 5 } };
  const r = await fetch(`${FS}:runQuery`, { method: 'POST', headers: { Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('query failed ' + r.status + ' ' + (await r.text()).slice(0, 160));
  const rows = await r.json();
  return (rows || []).filter((x) => x.document).map((x) => ({ id: x.document.name.split('/').pop(),
    fields: Object.fromEntries(Object.entries(x.document.fields || {}).map(([k, v]) => [k, val(v)])) }));
}

async function readClaim() {
  /* 31 Dec 2026: production holds no companyClaims document at all today, so the QA claim has to be
     created by the QA account on its own live page before anything here can be rejected. Look for it
     by the QA account and by the QA slug, and say plainly when there is none. */
  for (const [field, value] of [['claimantUid', QA_UID], ['uid', QA_UID], ['slug', QA_SLUG]]) {
    const hits = await queryBy(field, value);
    const mine = hits.filter((h) => h.id === QA_SLUG || String(h.fields.claimantUid || h.fields.uid || '') === QA_UID);
    if (mine.length) return { found: true, id: mine[0].id, fields: mine[0].fields };
  }
  return { found: false };
}

async function readClaimById() {
  const tok = token();
  /* the claim documents are keyed by company slug; ask for the QA one by name first */
  const r = await fetch(`${FS}/companyClaims/${encodeURIComponent(QA_SLUG)}`, { headers: { Authorization: `Bearer ${tok}` } });
  if (r.status === 404) return { found: false };
  if (!r.ok) throw new Error('read failed ' + r.status + ' ' + (await r.text()).slice(0, 200));
  const j = await r.json();
  const f = Object.fromEntries(Object.entries(j.fields || {}).map(([k, v]) => [k, val(v)]));
  if (String(f.claimantUid || f.uid || '') !== QA_UID && f.claimantUid !== undefined) {
    throw new Error('the document at ' + QA_SLUG + ' is not the QA claim (claimant ' + String(f.claimantUid) + ') - refusing to report on it');
  }
  return { found: true, id: QA_SLUG, fields: f };
}

const STEPS = `
The two steps, in the owner's own hands:

1. REJECT, as the owner. Sign in as the owner, open the Admin panel, find the QA claim in the queue,
   tap Reject, and pick one of the one-tap reasons (or type one). Record:
   - the claim document's status before and after (this script prints it: --read)
   - reviewNote, reviewedBy, reviewedAt on the same document
   - the admin queue: the row leaves the waiting list
   - the console: no permission-denied

2. RESUBMIT, as the QA company. Sign in as ${QA_UID} (pharmandi9+qa.user2@gmail.com), open
   /#claim-${QA_SLUG}, and send the claim again. Record:
   - the claim document's status goes back to pending, with a fresh updatedAt
   - the reason the owner gave is visible on the claim page before the resubmission
   - the admin queue shows the claim back in
   - the console: no permission-denied

If step 2 writes nothing and the console shows permission-denied on companyClaims, the deployed
ruleset does not carry the resubmission clause: that is a rules deploy, and it waits for his ok.
`;

if (wantSteps) console.log(STEPS);

if (wantRead) {
  try {
    const c = await readClaim();
    if (!c.found) console.log('READ  no companyClaims/' + QA_SLUG + ' document: the QA company has no claim to reject yet');
    else console.log('READ  companyClaims/' + c.id + ' -> ' + JSON.stringify(c.fields, null, 1));
  } catch (e) {
    console.log('READ  could not read the QA claim: ' + String(e.message || e).slice(0, 200));
    process.exitCode = 1;
  }
}
