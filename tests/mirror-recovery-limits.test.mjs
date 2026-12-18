// What the mirror can and cannot recover, tested against the fake R2 so the privacy copy can be written
// from measured behaviour rather than from the intent in the comments.
import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../workers/pharmandi-uploads-mirror/worker.js';

function fakeBucket(seed = {}) {
  const store = new Map();
  for (const [key, value] of Object.entries(seed)) {
    store.set(key, { value, size: value.length, etag: `etag-${value}`, httpMetadata: { contentType: 'application/pdf' } });
  }
  return {
    store,
    async list({ prefix = '' } = {}) {
      return {
        objects: [...store.entries()].filter(([k]) => k.startsWith(prefix))
          .map(([key, o]) => ({ key, size: o.size, etag: o.etag, uploaded: new Date('2026-12-18T00:00:00Z') })),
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

test('a CV deleted before the mirror ever ran is not recoverable, and nothing claims it was', async () => {
  const source = fakeBucket({ 'cv/uid1/later.pdf': 'later' });   // the file that will still exist
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  // a file that was deleted before the first run is simply absent: no copy, no state entry, no promise
  assert.equal('cv/uid1/gone-early.pdf' in state.objects, false);
  assert.equal(mirror.keys().includes('mirror/cv/uid1/gone-early.pdf'), false);
});

test('a listing that throws copies nothing and purges nothing', async () => {
  const source = fakeBucket({ 'cv/uid1/a.pdf': 'a' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  const before = mirror.keys();
  const failing = { ...source, list: async () => { throw new Error('R2 said no'); } };
  const report = await worker.scheduled({}, env(failing, mirror), {});
  assert.equal(report.failed.length, 1);
  assert.match(report.failed[0], /listing the source failed/);
  assert.deepEqual(mirror.keys(), before, 'nothing is deleted when the source cannot be listed');
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  assert.equal(state.objects['cv/uid1/a.pdf'].missingSince, null, 'and nothing is marked missing');
});

test('a listing that silently returns an empty page does not purge the mirror', async () => {
  // This is the dangerous shape: no error, but the answer is wrong. Without a guard the run would mark
  // every known object missing, and fifteen days of that would delete the only remaining copy.
  const source = fakeBucket({ 'cv/uid1/a.pdf': 'a', 'cv/uid2/b.pdf': 'b', 'cv/uid3/c.pdf': 'c', 'photo/uid1/d.jpg': 'd', 'photo/uid2/e.jpg': 'e', 'photo/uid3/f.jpg': 'f' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  const before = mirror.keys().filter((k) => k !== 'mirror/state.json');
  assert.equal(before.length, 6);

  const empty = { ...source, list: async () => ({ objects: [], truncated: false }) };
  const report = await worker.scheduled({}, env(empty, mirror), {});
  assert.equal(report.suspectListing?.returned, 0, 'the run says the listing looked incomplete');
  assert.equal(report.suspectListing?.known, 6, 'and says what the mirror knows');
  assert.deepEqual(mirror.keys().filter((k) => k !== 'mirror/state.json'), before);
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  for (const k of before) {
    assert.equal(state.objects[k.slice('mirror/'.length)].missingSince, null, 'no missingSince is recorded from a suspect listing');
  }
});

test('a small mirror cannot be emptied by one wrong answer, and a real deletion still finishes', async () => {
  // Below five objects the ratio guard is exempt, because there a real deletion and a broken listing look
  // the same. The purge cap is what protects that case: no run may purge more than a fifth of what the
  // mirror knows, so one wrong answer cannot empty it, and a real deletion completes over the next runs.
  const source = fakeBucket({ 'cv/u1/a.pdf': 'a', 'cv/u2/b.pdf': 'b', 'photo/u1/c.jpg': 'c' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  // the files really are gone from the source, which is what the direct head check must agree with
  for (const k of ['cv/u1/a.pdf', 'cv/u2/b.pdf', 'photo/u1/c.jpg']) source.store.delete(k);
  const empty = { ...source, list: async () => ({ objects: [], truncated: false }) };
  await worker.scheduled({}, env(empty, mirror), {});   // marks all three missing
  let state = JSON.parse(mirror.store.get('mirror/state.json').value);
  for (const e of Object.values(state.objects)) e.missingSince = new Date(Date.now() - 16 * 864e5).toISOString();
  mirror.store.set('mirror/state.json', { value: JSON.stringify(state), size: 1, etag: 'e', httpMetadata: {} });

  const first = await worker.scheduled({}, env(empty, mirror), {});
  assert.equal(first.purged.length, 1, 'only one object is purged in a single run');
  assert.equal(first.deferredPurge.length, 2, 'the other two are deferred, not lost');
  assert.equal(mirror.keys().filter((k) => k !== 'mirror/state.json').length, 2, 'two copies survive the wrong answer');

  await worker.scheduled({}, env(empty, mirror), {});
  const last = await worker.scheduled({}, env(empty, mirror), {});
  assert.equal(mirror.keys().filter((k) => k !== 'mirror/state.json').length, 0, 'and the deletion finishes over the next runs');
  assert.ok(last.purged?.length >= 1);
});

test('a paginated listing is compared whole, so a page that stops early is caught', async () => {
  // listAll follows the cursor. A cursor that stops early returns a complete-looking but short answer, which
  // is the same danger as an empty one; the ratio guard is what catches it.
  const seed = {};
  for (let i = 0; i < 10; i++) seed[`cv/u${i}/f${i}.pdf`] = `f${i}`;
  const source = fakeBucket(seed);
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});

  const truncated = {
    ...source,
    async list() {
      const all = await source.list();
      return { objects: all.objects.slice(0, 3), truncated: false }; // stops early, says it is complete
    },
  };
  const report = await worker.scheduled({}, env(truncated, mirror), {});
  assert.equal(report.suspectListing?.returned, 3);
  assert.equal(report.suspectListing?.known, 10);
  const state = JSON.parse(mirror.store.get('mirror/state.json').value);
  assert.equal(Object.values(state.objects).some((e) => e.missingSince), false, 'no object is marked missing');
  assert.equal(mirror.keys().filter((k) => k !== 'mirror/state.json').length, 10, 'all ten copies remain');
});

test('before a purge the source is asked directly, and an inconclusive answer keeps the copy', async () => {
  const source = fakeBucket({ 'cv/u1/a.pdf': 'a', 'cv/u2/b.pdf': 'b' });
  const mirror = fakeBucket({});
  await worker.scheduled({}, env(source, mirror), {});
  source.store.delete('cv/u1/a.pdf');
  source.store.delete('cv/u2/b.pdf');
  let state = JSON.parse(mirror.store.get('mirror/state.json').value);
  for (const e of Object.values(state.objects)) e.missingSince = new Date(Date.now() - 16 * 864e5).toISOString();
  mirror.store.set('mirror/state.json', { value: JSON.stringify(state), size: 1, etag: 'e', httpMetadata: {} });

  // 1. the object is back in the source: the head check says so, the copy is kept and the mark cleared
  source.store.set('cv/u1/a.pdf', { value: 'a', size: 1, etag: 'e-a', httpMetadata: {} });
  let report = await worker.scheduled({}, env(source, mirror), {});
  state = JSON.parse(mirror.store.get('mirror/state.json').value);
  assert.equal(state.objects['cv/u1/a.pdf'] !== undefined, true);
  assert.equal(state.objects['cv/u1/a.pdf'].missingSince, null, 'the mark is cleared, the object is not missing');
  assert.ok(mirror.keys().includes('mirror/cv/u1/a.pdf'), 'and the copy stays');

  // 2. the head check throws: inconclusive, so the copy is kept and reported
  source.store.delete('cv/u1/a.pdf');
  state = JSON.parse(mirror.store.get('mirror/state.json').value);
  state.objects['cv/u1/a.pdf'].missingSince = new Date(Date.now() - 16 * 864e5).toISOString();
  mirror.store.set('mirror/state.json', { value: JSON.stringify(state), size: 1, etag: 'e', httpMetadata: {} });
  const flaky = { ...source, head: async () => { throw new Error('R2 hiccup'); } };
  report = await worker.scheduled({}, env(flaky, mirror), {});
  assert.ok(report.unverifiedBeforePurge?.includes('cv/u1/a.pdf'), 'an inconclusive check is reported');
  assert.ok(mirror.keys().includes('mirror/cv/u1/a.pdf'), 'and nothing is deleted on an inconclusive check');

  // 3. a binding that cannot head at all is also inconclusive, never a reason to delete
  const noHead = { ...source };
  delete noHead.head;
  report = await worker.scheduled({}, env(noHead, mirror), {});
  assert.ok(report.unverifiedBeforePurge?.length >= 1, 'a missing head method fails closed too');
  assert.ok(mirror.keys().filter((k) => k !== 'mirror/state.json').length >= 1, 'copies survive');

  // 4. only a positive "the object is not there" purges
  report = await worker.scheduled({}, env(source, mirror), {});
  assert.ok(report.purged?.length >= 1, 'a confirmed absence purges');
});
