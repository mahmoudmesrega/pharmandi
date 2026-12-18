// PH-74: the upload Worker decides whether a company may open a CV file. It used to read the owner
// binding from companies.approvedUid, which the 18 Dec rules moved to companyOwners/{key}. This pins
// the new resolution in both directions, and pins that a badge with no owner row fails closed.
//   node --test tests/upload-worker-owner.test.mjs
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// the Worker only exports its fetch handler, so the two predicates are exported from a copy
const src = readFileSync(new URL('../workers/pharmandi-upload/worker.js', import.meta.url), 'utf8');
// 18 Dec 2026 (CodeQL insecure-temporary-file): mkdtemp makes a directory only this process can use, where a
// name built from the pid can be predicted and pre-created by another process on the same machine.
const copy = join(mkdtempSync(join(tmpdir(), 'worker-owner-')), 'worker-owner.mjs');
writeFileSync(copy, src + '\nexport { goldSealed, cvReader, fieldStr };\n');
const w = await import(copy);

const USER = { uid: 'uid-owner', emailVerified: true, token: 'tok' };
const docs = {}; // path -> {status, body}
globalThis.fetch = async (url) => {
  const path = String(url).replace('https://firestore.googleapis.com/v1/projects/pharmandi/databases/(default)/documents/', '');
  const d = docs[path];
  if (!d) return { ok: false, status: 404, json: async () => ({}) };
  return { ok: d.status === 200, status: d.status, json: async () => d.body };
};
const F = (fields) => ({ status: 200, body: { fields } });
const S = (v) => ({ stringValue: v });
const deny = { status: 403, body: {} };
const reset = () => { for (const k of Object.keys(docs)) delete docs[k]; };

function seed({ card = true, badge = 'yellow', owner = USER.uid, ownerStatus = 200, plan = 'free', verified = false, suspended = false } = {}) {
  reset();
  docs['accounts/' + USER.uid] = F({ plan: S(plan), verified: { booleanValue: verified }, suspended: { booleanValue: suspended } });
  if (card) docs['companyCards/' + USER.uid] = F({ claimCompany: S('acg') });
  docs['companies/acg'] = F(badge ? { badge: S(badge) } : {});
  if (ownerStatus === 404) return;
  if (ownerStatus === 403) { docs['companyOwners/acg'] = deny; return; }
  docs['companyOwners/acg'] = F(owner ? { approvedUid: S(owner) } : {});
}

test('the approved owner of a gold-sealed company passes', async () => {
  seed();
  assert.equal(await w.goldSealed(USER), true);
});

test('the badge alone is not enough when there is no owner row', async () => {
  seed({ ownerStatus: 404 });
  assert.equal(await w.goldSealed(USER), false);
});

test('the badge alone is not enough when the owner row cannot be read', async () => {
  seed({ ownerStatus: 403 });
  assert.equal(await w.goldSealed(USER), false);
});

test('an owner row naming somebody else does not pass', async () => {
  seed({ owner: 'uid-someone-else' });
  assert.equal(await w.goldSealed(USER), false);
});

test('a blue badge does not open the files', async () => {
  seed({ badge: 'blue' });
  assert.equal(await w.goldSealed(USER), false);
});

test('no card means no claim and no access', async () => {
  seed({ card: false });
  assert.equal(await w.goldSealed(USER), false);
});

test('an unverified address is refused before any read', async () => {
  seed();
  assert.equal(await w.goldSealed({ ...USER, emailVerified: false }), false);
});

// ---- the decision the file download actually rests on
test('a gold-sealed company on the free plan may open the file', async () => {
  seed({ plan: 'free', verified: false });
  assert.equal(await w.cvReader(USER), true);
});

test('a verified company on the free plan without the seal may not', async () => {
  seed({ ownerStatus: 404, verified: true, plan: 'free' });
  assert.equal(await w.cvReader(USER), false);
});

test('a suspended company is refused even with the seal', async () => {
  seed({ suspended: true });
  assert.equal(await w.cvReader(USER), false);
});

test('the Worker never reads approvedUid from the public company document', async () => {
  reset();
  docs['companyCards/' + USER.uid] = F({ claimCompany: S('acg') });
  // the old shape: badge and approvedUid together on the public document, no owner row
  docs['companies/acg'] = F({ badge: S('yellow'), approvedUid: S(USER.uid) });
  assert.equal(await w.goldSealed(USER), false);
});
