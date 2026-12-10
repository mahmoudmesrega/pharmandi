// The hash the receiver stored must be compared with the bytes that came back, not just printed.
import test from 'node:test';
import assert from 'node:assert/strict';
import { compareStoredHash } from '../scripts/lib/backup-checks.mjs';

const A = 'a'.repeat(64);
const B = 'b'.repeat(64);

test('matching hashes pass', () => {
  const r = compareStoredHash({ name: 'dump.json.gz', computed: A, stored: A });
  assert.equal(r.ok, true);
  assert.deepEqual(r.failures, []);
  assert.deepEqual(r.warnings, []);
});

test('case differences do not fail', () => {
  const r = compareStoredHash({ name: 'dump.json.gz', computed: A, stored: A.toUpperCase() });
  assert.equal(r.ok, true);
});

test('a changed object fails', () => {
  const r = compareStoredHash({ name: 'dump.json.gz', computed: A, stored: B });
  assert.equal(r.ok, false);
  assert.match(r.failures[0], /changed after it was written|corrupted/);
});

test('no recorded hash is a warning, not a pass in silence', () => {
  const r = compareStoredHash({ name: 'dump.json.gz', computed: A, stored: '' });
  assert.equal(r.ok, true);
  assert.equal(r.warnings.length, 1);
  assert.match(r.warnings[0], /recorded no hash/);
});
