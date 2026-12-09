// Guards on the restore path. These are the tests that matter most in this repository: they are the
// difference between a restore tool and a way to delete the live database by typo.
//
//   node --test tests/
//
// No network, no emulator, no credentials: every case is decided by scripts/lib/restore-guards.mjs
// before the CLI reads a backup.

import test from 'node:test';
import assert from 'node:assert/strict';
import {
  GuardError,
  PRODUCTION_PROJECTS,
  assertTargetEmpty,
  planRestore,
  requireConfirm,
  requireScope,
  requireTargetProject,
  resolveScratch,
  selectScope,
  validateCollections,
} from '../scripts/lib/restore-guards.mjs';

const DUMP = {
  project: 'pharmandi',
  database: '(default)',
  takenAt: '2026-12-09T07:20:07.898Z',
  collections: [
    { path: 'ads', count: 2, documents: [{ name: 'projects/pharmandi/databases/(default)/documents/ads/a1', fields: { t: { stringValue: 'x' } } }, { name: 'projects/pharmandi/databases/(default)/documents/ads/a2', fields: {} }] },
    { path: 'stats', count: 1, documents: [{ name: 'projects/pharmandi/databases/(default)/documents/stats/s1', fields: {} }] },
  ],
};

const baseEnv = (over = {}) => ({
  TARGET_PROJECT: 'pharmandi-staging',
  SCOPE: 'ads',
  CONFIRM_RESTORE: 'restore pharmandi-staging ads',
  ...over,
});

const expectCode = (fn, code) => {
  try {
    fn();
  } catch (err) {
    assert.ok(err instanceof GuardError, `expected a GuardError, got ${err && err.name}: ${err && err.message}`);
    assert.equal(err.code, code, `expected code ${code}, got ${err.code}: ${err.message}`);
    return err;
  }
  assert.fail(`expected a GuardError with code ${code}, but nothing was thrown`);
};

// --- rule 1: the target is named and is not production -------------------------------------

test('production is named in the deny list', () => {
  assert.deepEqual([...PRODUCTION_PROJECTS], ['pharmandi']);
});

test('a missing TARGET_PROJECT is refused, never defaulted', () => {
  expectCode(() => requireTargetProject(undefined), 'TARGET_PROJECT_MISSING');
  expectCode(() => requireTargetProject(''), 'TARGET_PROJECT_MISSING');
  expectCode(() => requireTargetProject('   '), 'TARGET_PROJECT_MISSING');
});

test('the production project is refused outright', () => {
  const err = expectCode(() => requireTargetProject('pharmandi'), 'TARGET_IS_PRODUCTION');
  assert.match(err.message, /refusing to restore into "pharmandi"/);
  assert.match(err.message, /staging project/);
});

test('production is refused whatever the casing', () => {
  expectCode(() => requireTargetProject('Pharmandi'), 'TARGET_IS_PRODUCTION');
  expectCode(() => requireTargetProject('PHARMANDI'), 'TARGET_IS_PRODUCTION');
});

test('a non-project-id target is refused', () => {
  expectCode(() => requireTargetProject('pharmandi staging'), 'TARGET_PROJECT_INVALID');
  expectCode(() => requireTargetProject('x'), 'TARGET_PROJECT_INVALID');
});

test('a staging project is accepted', () => {
  assert.equal(requireTargetProject('pharmandi-staging'), 'pharmandi-staging');
});

test('a dump from the target project itself is refused', () => {
  const err = expectCode(
    () => planRestore(baseEnv({ TARGET_PROJECT: 'pharmandi-staging' }), { ...DUMP, project: 'pharmandi-staging' }),
    'TARGET_IS_SOURCE_PROJECT',
  );
  assert.match(err.message, /never writes into the database it was taken from/);
});

// --- rule 2: the scope is named and exists -------------------------------------------------

test('an unnamed scope is refused', () => {
  expectCode(() => requireScope(''), 'SCOPE_MISSING');
  expectCode(() => requireScope(undefined), 'SCOPE_MISSING');
});

test('a malformed scope is refused', () => {
  expectCode(() => requireScope('ads; drop'), 'SCOPE_INVALID');
  expectCode(() => requireScope('/ads'), 'SCOPE_INVALID');
});

test('a collection that is not in the dump is refused, and the error lists what is', () => {
  const err = expectCode(() => selectScope(DUMP.collections, 'cvs'), 'SCOPE_NOT_IN_DUMP');
  assert.match(err.message, /ads \(2\)/);
  assert.match(err.message, /stats \(1\)/);
});

// --- rule 3: CONFIRM_RESTORE must match exactly --------------------------------------------

test('a wrong confirmation is refused', () => {
  expectCode(() => requireConfirm('yes', 'pharmandi-staging', 'ads'), 'CONFIRM_MISMATCH');
  expectCode(() => requireConfirm('restore pharmandi-staging ads ', 'pharmandi-staging', 'ads'), 'CONFIRM_MISMATCH');
  expectCode(() => requireConfirm('RESTORE pharmandi-staging ads', 'pharmandi-staging', 'ads'), 'CONFIRM_MISMATCH');
  expectCode(() => requireConfirm('restore pharmandi ads', 'pharmandi-staging', 'ads'), 'CONFIRM_MISMATCH');
  expectCode(() => requireConfirm('restore pharmandi-staging all', 'pharmandi-staging', 'ads'), 'CONFIRM_MISMATCH');
  expectCode(() => requireConfirm(undefined, 'pharmandi-staging', 'ads'), 'CONFIRM_MISMATCH');
});

test('the exact confirmation is accepted', () => {
  assert.equal(requireConfirm('restore pharmandi-staging ads', 'pharmandi-staging', 'ads'), 'restore pharmandi-staging ads');
  assert.equal(requireConfirm('restore pharmandi-staging all', 'pharmandi-staging', 'all'), 'restore pharmandi-staging all');
});

// --- rule 4: a scratch write lands under _restore_ and not on the source --------------------

test('a scratch name that is not a scratch name is refused', () => {
  const err = expectCode(() => resolveScratch('ads', 'ads'), 'SCRATCH_INVALID');
  assert.match(err.message, /_restore_/);
  expectCode(() => resolveScratch('restore_ads', 'ads'), 'SCRATCH_INVALID');
  expectCode(() => resolveScratch('_restore', 'ads'), 'SCRATCH_INVALID');
  expectCode(() => resolveScratch('_restore_/../ads', 'ads'), 'SCRATCH_INVALID');
  expectCode(() => resolveScratch('_restore_a b', 'ads'), 'SCRATCH_INVALID');
});

test('a scratch name equal to the source collection is refused', () => {
  // Only reachable when the source collection is itself called _restore_…, which is exactly the
  // shape that would otherwise slip past the prefix check.
  expectCode(() => resolveScratch('_restore_ads', '_restore_ads'), 'SCRATCH_IS_SOURCE');
});

test('a generated scratch name is always under _restore_', () => {
  const generated = resolveScratch('', 'ads', new Date('2026-12-09T07:20:07.898Z'));
  assert.equal(generated, '_restore_2026-12-09T07-20-07-898Z');
  assert.match(generated, /^_restore_/);
  assert.notEqual(generated, 'ads');
});

test('an acceptable scratch name is accepted', () => {
  assert.equal(resolveScratch('_restore_2026-12-09T07-20-07-898Z', 'ads'), '_restore_2026-12-09T07-20-07-898Z');
});

// --- every collection is validated before a write ------------------------------------------

test('a dump whose counts do not match its documents is refused', () => {
  const broken = { collections: [{ path: 'ads', count: 3, documents: [{ name: 'a/b/ads/1' }] }] };
  expectCode(() => validateCollections(broken.collections), 'DUMP_COUNT_MISMATCH');
});

test('a dump with no collections is refused', () => {
  expectCode(() => validateCollections([]), 'DUMP_EMPTY');
  expectCode(() => validateCollections(undefined), 'DUMP_EMPTY');
});

test('a dump with an unusable collection path is refused', () => {
  expectCode(() => validateCollections([{ path: 'ads;drop', count: 0, documents: [] }]), 'DUMP_COLLECTION_INVALID');
});

test('a dump that lists a collection twice is refused', () => {
  expectCode(
    () => validateCollections([
      { path: 'ads', count: 0, documents: [] },
      { path: 'ads', count: 0, documents: [] },
    ]),
    'DUMP_COLLECTION_DUPLICATE',
  );
});

test('a document with no id is refused', () => {
  expectCode(() => validateCollections([{ path: 'ads', count: 1, documents: [{ name: '' }] }]), 'DUMP_DOCUMENT_INVALID');
});

test('a consistent dump is counted', () => {
  assert.deepEqual(validateCollections(DUMP.collections), { collections: 2, documents: 3 });
});

// --- a full restore only writes into empty collections -------------------------------------

test('a full restore is refused when a target collection already holds data', async () => {
  const listDocumentIds = async (path) => (path === 'stats' ? ['projects/x/databases/(default)/documents/stats/s1'] : []);
  const err = await assertTargetEmpty(DUMP.collections, listDocumentIds).then(
    () => null,
    (e) => e,
  );
  assert.ok(err instanceof GuardError, 'expected the emptiness check to refuse');
  assert.equal(err.code, 'TARGET_NOT_EMPTY');
  assert.match(err.message, /stats/);
  assert.match(err.message, /Nothing was written/);
});

test('a full restore is allowed when every target collection is empty', async () => {
  assert.equal(await assertTargetEmpty(DUMP.collections, async () => []), true);
});

// --- the plan as a whole -------------------------------------------------------------------

test('a valid staging drill plans a scratch write', () => {
  const plan = planRestore(baseEnv(), DUMP, new Date('2026-12-09T08:00:00Z'));
  assert.equal(plan.project, 'pharmandi-staging');
  assert.equal(plan.mode, 'scratch');
  assert.equal(plan.scratch, '_restore_2026-12-09T08-00-00-000Z');
  assert.deepEqual(plan.collections.map((c) => c.path), ['ads']);
  assert.equal(plan.dump.documents, 3);
});

test('a full restore plans an in-place write and no scratch name', () => {
  const plan = planRestore(baseEnv({ SCOPE: 'all', CONFIRM_RESTORE: 'restore pharmandi-staging all' }), DUMP);
  assert.equal(plan.mode, 'inplace');
  assert.equal(plan.scratch, null);
  assert.deepEqual(plan.collections.map((c) => c.path), ['ads', 'stats']);
});

test('production is refused even with a perfect confirmation', () => {
  expectCode(
    () => planRestore({ TARGET_PROJECT: 'pharmandi', SCOPE: 'ads', CONFIRM_RESTORE: 'restore pharmandi ads' }, DUMP),
    'TARGET_IS_PRODUCTION',
  );
});

test('production is refused even for a full restore', () => {
  expectCode(
    () => planRestore({ TARGET_PROJECT: 'pharmandi', SCOPE: 'all', CONFIRM_RESTORE: 'restore pharmandi all' }, DUMP),
    'TARGET_IS_PRODUCTION',
  );
});

test('the plan refuses a bad scratch name before anything is read', () => {
  expectCode(() => planRestore(baseEnv({ SCRATCH: 'ads' }), DUMP), 'SCRATCH_INVALID');
  expectCode(() => planRestore(baseEnv({ SCRATCH: 'cvs' }), DUMP), 'SCRATCH_INVALID');
});
