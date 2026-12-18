// The copy-out Worker, tested against a fake R2 so the strategy is proven before anything is
// deployed. R2 object versioning is not available on this account, so this Worker is the only thing
// standing between a deleted CV and permanent loss.

import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/pharmandi-uploads-mirror/worker.js';

function fakeBucket(seed = {}) {
  const store = new Map();
  for (const [key, value] of Object.entries(seed)) {
    store.set(key, { value, size: value.length, etag: `etag-${value}`, httpMetadata: { contentType: 'text/plain' } });
  }
  return {
    store,
    async list({ prefix = '' } = {}) {
      return {
        objects: [...store.entries()]
          .filter(([key]) => key.startsWith(prefix))
          .map(([key, o]) => ({ key, size: o.size, etag: o.etag, uploaded: new Date('2026-12-09T00:00:00Z') })),
        truncated: false,
      };
    },
    async head(key) {
      const o = store.get(key);
      return o ? { key, size: o.size, etag: o.etag } : null;
    },
    async get(key) {
      const o = store.get(key);
      if (!o) return null;
      // R2ObjectBody has both: .body for a copy and .text() for the state file.
      return { body: o.value, text: async () => o.value, httpMetadata: o.httpMetadata, customMetadata: {} };
    },
    async put(key, value, opts = {}) {
      const text = typeof value === 'string' ? value : '[stream]';
      store.set(key, { value: text, size: text.length, etag: `etag-${text}`, httpMetadata: opts.httpMetadata });
      return { key, size: text.length };
    },
    async delete(key) { store.delete(key); },
    keys: () => [...store.keys()].sort(),
  };
}

const env = (source, mirror) => ({ SOURCE: source, MIRROR: mirror });

test('a first run copies user objects and skips the counters', async () => {
  const source = fakeBucket({
    'cv/uid1/cv-a.pdf': 'cv-a',
    'photo/uid1/pic.jpg': 'pic',
    'usage/total.json': '{"bytes":9}',
    'quota/uid1/2026-12-09': '1',
  });
  const mirror = fakeBucket();
  await worker.scheduled({}, env(source, mirror), {});

  assert.deepEqual(
    mirror.keys().filter((k) => k.startsWith('mirror/') && !k.endsWith('state.json')),
    ['mirror/cv/uid1/cv-a.pdf', 'mirror/photo/uid1/pic.jpg'],
  );
  assert.equal(mirror.store.get('mirror/cv/uid1/cv-a.pdf').value, 'cv-a');
  assert.ok(mirror.store.has('mirror/state.json'));
});

test('a second run copies nothing that has not changed', async () => {
  const source = fakeBucket({ 'cv/uid1/cv-a.pdf': 'cv-a' });
  const mirror = fakeBucket();
  const first = await worker.scheduled({}, env(source, mirror), {});

  const puts = [];
  const counting = { ...mirror, put: async (k, v, o) => { puts.push(k); return mirror.put(k, v, o); } };
  const second = await worker.scheduled({}, env(source, counting), {});

  assert.equal(first.copied, 1);
  assert.equal(second.copied, 0);
  assert.equal(second.skipped, 1);
  // Only the state file is rewritten.
  assert.deepEqual(puts, ['mirror/state.json']);
});

test('a changed object is copied again', async () => {
  const source = fakeBucket({ 'photo/u/p.jpg': 'v1' });
  const mirror = fakeBucket();
  await worker.scheduled({}, env(source, mirror), {});

  source.store.set('photo/u/p.jpg', { value: 'v2', size: 2, etag: 'etag-v2', httpMetadata: {} });
  const second = await worker.scheduled({}, env(source, mirror), {});

  assert.equal(second.copied, 1);
  assert.equal(mirror.store.get('mirror/photo/u/p.jpg').value, 'v2');
});

test('an object deleted from the source keeps its mirror copy', async () => {
  const source = fakeBucket({ 'cv/uid1/cv-a.pdf': 'cv-a' });
  const mirror = fakeBucket();
  await worker.scheduled({}, env(source, mirror), {});

  source.store.delete('cv/uid1/cv-a.pdf');
  const second = await worker.scheduled({}, env(source, mirror), {});

  assert.equal(second.kept, 1);
  // The whole point: the deleted CV is still in the mirror, and the state records when it went.
  assert.equal(mirror.store.get('mirror/cv/uid1/cv-a.pdf').value, 'cv-a');
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  assert.ok(state.objects['cv/uid1/cv-a.pdf'].missingSince, 'missingSince should be recorded');
});

test('the run report is recorded for later inspection', async () => {
  const source = fakeBucket({ 'cv/a.pdf': 'a' });
  const mirror = fakeBucket();
  await worker.scheduled({}, env(source, mirror), {});
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  assert.equal(state.runs.length, 1);
  assert.equal(state.runs[0].copied, 1);
  assert.equal(state.mirrored, 1);
  assert.ok(state.totalBytes > 0);
});

test('the Worker answers the internet with 404', async () => {
  const res = await worker.fetch();
  assert.equal(res.status, 404);
});


/* SEC-12 (18 Dec 2026 audit): a deleted file must not live in the mirror forever. The copy is kept for
   the retention window so a mistake can be undone, then it is deleted with the source. */
test('a copy is kept inside the retention window', async () => {
  const source = fakeBucket({ 'cv/uid1/cv-a.pdf': 'cv-a' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  assert.ok(mirror.keys().includes('mirror/cv/uid1/cv-a.pdf'), 'the first run mirrors it');
  // the candidate deletes it, five days ago
  source.store.delete('cv/uid1/cv-a.pdf');
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  state.objects['cv/uid1/cv-a.pdf'].missingSince = new Date(Date.now() - 5 * 864e5).toISOString();
  mirror.store.set('mirror/state.json', { value: JSON.stringify(state), size: 1, etag: 'e', httpMetadata: {} });
  await worker.scheduled({}, env(source, mirror), {});
  assert.ok(mirror.keys().includes('mirror/cv/uid1/cv-a.pdf'), 'five days is still inside the window');
});

test('a copy is deleted once it has been missing for longer than the window', async () => {
  const source = fakeBucket({ 'cv/uid1/cv-b.pdf': 'cv-b' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  source.store.delete('cv/uid1/cv-b.pdf');
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  // 18 Dec 2026: the window is 15 days, so 16 is past it and 14 is not. Both edges are pinned below.
  state.objects['cv/uid1/cv-b.pdf'].missingSince = new Date(Date.now() - 16 * 864e5).toISOString();
  mirror.store.set('mirror/state.json', { value: JSON.stringify(state), size: 1, etag: 'e', httpMetadata: {} });
  await worker.scheduled({}, env(source, mirror), {});
  assert.equal(mirror.keys().includes('mirror/cv/uid1/cv-b.pdf'), false, 'the mirror copy is gone');
  const after = JSON.parse(mirror.store.get('mirror/state.json').value);
  assert.equal('cv/uid1/cv-b.pdf' in after.objects, false, 'and it is out of the state file');
  assert.deepEqual(after.runs[0].purged, ['cv/uid1/cv-b.pdf']);
});

test('fourteen days is inside the fifteen-day window and sixteen is past it', async () => {
  const source = fakeBucket({ 'cv/uid1/keep.pdf': 'k', 'cv/uid1/drop.pdf': 'd' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  source.store.delete('cv/uid1/keep.pdf');
  source.store.delete('cv/uid1/drop.pdf');
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  state.objects['cv/uid1/keep.pdf'].missingSince = new Date(Date.now() - 14 * 864e5).toISOString();
  state.objects['cv/uid1/drop.pdf'].missingSince = new Date(Date.now() - 16 * 864e5).toISOString();
  mirror.store.set('mirror/state.json', { value: JSON.stringify(state), size: 1, etag: 'e', httpMetadata: {} });
  await worker.scheduled({}, env(source, mirror), {});
  assert.ok(mirror.keys().includes('mirror/cv/uid1/keep.pdf'), 'fourteen days keeps the copy');
  assert.equal(mirror.keys().includes('mirror/cv/uid1/drop.pdf'), false, 'sixteen days deletes it');
});
