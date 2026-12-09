// The guards are only worth having if the actual script refuses. These tests run
// scripts/restore-firestore.mjs as a child process with a bad environment and assert it exits
// non-zero with a refusal, without a network call and without a credential of any kind.
//
//   node --test tests/

import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const SCRIPT = join(here, '..', 'scripts', 'restore-firestore.mjs');

// A deliberately empty environment: no FIREBASE_SA_KEY, no BACKUP_URL, no OIDC. If a guard is
// missing, the run would get as far as trying to reach the network and fail differently, so the
// assertion on the refusal code is what proves the guard fired first.
const run = (env) => {
  const res = spawnSync(process.execPath, [SCRIPT], {
    env: { PATH: process.env.PATH, ...env },
    encoding: 'utf8',
    timeout: 30000,
  });
  return { status: res.status, stderr: res.stderr || '', stdout: res.stdout || '' };
};

test('the CLI refuses to restore into production', () => {
  const { status, stderr } = run({
    TARGET_PROJECT: 'pharmandi',
    SCOPE: 'ads',
    CONFIRM_RESTORE: 'restore pharmandi ads',
  });
  assert.equal(status, 2, `expected exit 2, got ${status}. stderr: ${stderr}`);
  assert.match(stderr, /refused \(TARGET_IS_PRODUCTION\)/);
  assert.match(stderr, /a production project is never a restore target/);
});

test('the CLI refuses when the target project is not named', () => {
  const { status, stderr } = run({ SCOPE: 'ads', CONFIRM_RESTORE: 'restore pharmandi ads' });
  assert.equal(status, 2, `expected exit 2, got ${status}. stderr: ${stderr}`);
  assert.match(stderr, /refused \(TARGET_PROJECT_MISSING\)/);
});

test('the CLI refuses a bad scratch name', () => {
  const { status, stderr } = run({
    TARGET_PROJECT: 'pharmandi-staging',
    SCOPE: 'ads',
    CONFIRM_RESTORE: 'restore pharmandi-staging ads',
    SCRATCH: 'ads',
  });
  assert.equal(status, 2, `expected exit 2, got ${status}. stderr: ${stderr}`);
  assert.match(stderr, /refused \(SCRATCH_INVALID\)/);
});

test('the CLI refuses a confirmation that does not spell out the target', () => {
  const { status, stderr } = run({
    TARGET_PROJECT: 'pharmandi-staging',
    SCOPE: 'ads',
    CONFIRM_RESTORE: 'yes',
  });
  assert.equal(status, 2, `expected exit 2, got ${status}. stderr: ${stderr}`);
  assert.match(stderr, /refused \(CONFIRM_MISMATCH\)/);
  assert.match(stderr, /must be exactly "restore pharmandi-staging ads"/);
});

test('the CLI gets past the guards with a valid staging environment', () => {
  // With a valid environment and no BACKUP_URL the run must fail on configuration, not on a guard.
  // That distinction is the point: it proves the guards let a correct restore through.
  const { status, stderr } = run({
    TARGET_PROJECT: 'pharmandi-staging',
    SCOPE: 'ads',
    CONFIRM_RESTORE: 'restore pharmandi-staging ads',
  });
  assert.equal(status, 1, `expected exit 1 (missing BACKUP_URL), got ${status}. stderr: ${stderr}`);
  assert.match(stderr, /BACKUP_URL is required/);
  assert.doesNotMatch(stderr, /refused \(/);
});
