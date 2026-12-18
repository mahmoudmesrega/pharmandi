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
