// The backup watchdog. A backup that stopped carrying a collection is the failure nobody notices,
// so these tests are about the two ways a dump can be wrong: absent/short, and stale.

import test from 'node:test';
import assert from 'node:assert/strict';
import { assess, checkFreshness, compareToSource, newestObject, summarize } from '../scripts/lib/backup-checks.mjs';
import { AlertNotConfigured, configuredTransports, dispatch } from '../scripts/lib/alert.mjs';

const NOW = new Date('2026-12-09T09:00:00Z');
const OBJECTS = [
  { key: 'firestore/firestore-2026-12-09T07-20-07-898Z.json.gz', size: 1818, uploaded: '2026-12-09T07:20:08.000Z' },
  { key: 'firestore/firestore-2026-12-08T01-23-00-000Z.json.gz', size: 1700, uploaded: '2026-12-08T01:23:01.000Z' },
];

const dump = (over = {}) => ({
  project: 'pharmandi',
  takenAt: '2026-12-09T07:20:07.898Z',
  collections: [
    { path: 'ads', count: 12, documents: Array.from({ length: 12 }, (_, i) => ({ name: `x/ads/${i}` })) },
    { path: 'stats', count: 6, documents: Array.from({ length: 6 }, (_, i) => ({ name: `x/stats/${i}` })) },
  ],
  ...over,
});

const SOURCE = { ads: 12, stats: 6 };

test('the newest dump is picked by key, not by list order', () => {
  assert.equal(newestObject(OBJECTS.slice().reverse()).key, OBJECTS[0].key);
  assert.equal(newestObject([]), null);
  assert.equal(newestObject(undefined), null);
});

test('an empty bucket is a failure, not an empty success', () => {
  const result = assess({ objects: [], dump: null, sourceCounts: {}, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.failures[0], /holds no dump at all/);
});

test('a fresh dump passes', () => {
  const result = assess({ objects: OBJECTS, dump: dump(), sourceCounts: SOURCE, now: NOW });
  assert.equal(result.ok, true, JSON.stringify(result.failures));
  assert.equal(result.summary.collections, 2);
  assert.equal(result.summary.documents, 18);
  assert.equal(result.freshness.ageHours, 1.7);
});

test('a dump older than the RPO fails, and says how old it is', () => {
  const stale = [{ key: 'firestore/firestore-2026-12-07T01-23-00-000Z.json.gz', uploaded: '2026-12-07T01:23:00.000Z' }];
  const result = assess({ objects: stale, dump: dump(), sourceCounts: SOURCE, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /past the 25 h limit/);
  assert.match(result.failures.join(' '), /has stopped or is failing/);
});

test('the age limit is configurable', () => {
  assert.equal(checkFreshness({ uploaded: '2026-12-09T07:20:08.000Z', now: NOW, maxAgeHours: 1 }).ok, false);
  assert.equal(checkFreshness({ uploaded: '2026-12-09T07:20:08.000Z', now: NOW, maxAgeHours: 3 }).ok, true);
});

test('a dump with no upload time cannot be trusted', () => {
  assert.equal(checkFreshness({ uploaded: null, now: NOW }).ok, false);
});

test('a collection missing from the dump is a failure', () => {
  const result = assess({ objects: OBJECTS, dump: dump(), sourceCounts: { ...SOURCE, users: 40 }, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /"users" holds 40 document\(s\).*missing from the dump/);
});

test('a short collection is a failure', () => {
  const result = assess({ objects: OBJECTS, dump: dump(), sourceCounts: { ...SOURCE, ads: 20 }, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /"ads" is short: 12 in the dump, 20 in the source/);
});

test('a dump that is internally inconsistent is a failure', () => {
  const broken = dump();
  broken.collections[0] = { path: 'ads', count: 12, documents: broken.collections[0].documents.slice(0, 5) };
  const result = assess({ objects: OBJECTS, dump: broken, sourceCounts: SOURCE, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /claims 12 documents and carries 5/);
});

test('an empty dump is a failure even when it is fresh', () => {
  const result = assess({ objects: OBJECTS, dump: dump({ collections: [] }), sourceCounts: {}, now: NOW });
  assert.equal(result.ok, false);
  assert.match(result.failures.join(' '), /lists no collections/);
});

test('a source that shrank after the dump is a warning, not a failure', () => {
  const result = assess({ objects: OBJECTS, dump: dump(), sourceCounts: { ads: 10, stats: 6 }, now: NOW });
  assert.equal(result.ok, true);
  assert.match(result.warnings.join(' '), /holds more in the dump \(12\) than in the source \(10\)/);
});

test('a collection dropped from the source is a warning, not a failure', () => {
  const result = compareToSource(summarize(dump()), { ads: 12 });
  assert.equal(result.ok, true);
  assert.match(result.warnings.join(' '), /"stats" is in the dump and no longer in the source/);
});

// --- alerting ------------------------------------------------------------------------------

test('no configured transport is named as such, not silently ignored', async () => {
  assert.deepEqual(configuredTransports({}), []);
  await assert.rejects(() => dispatch({ subject: 's', body: 'b' }, {}), AlertNotConfigured);
});

test('a webhook transport posts the alert', async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };
  const out = await dispatch(
    { subject: 'backup failed', body: 'the dump is short', facts: { dump: 'x.json.gz' } },
    { ALERT_WEBHOOK_URL: 'https://example.invalid/hook' },
    fake,
  );
  assert.deepEqual(out, [{ transport: 'webhook', ok: true, status: 200 }]);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].body.subject, 'backup failed');
  assert.match(calls[0].body.text, /the dump is short/);
  assert.equal(calls[0].body.dump, 'x.json.gz');
});

test('a telegram transport posts to the bot API', async () => {
  const calls = [];
  const fake = async (url, init) => {
    calls.push({ url, body: JSON.parse(init.body) });
    return { ok: true, status: 200 };
  };
  const out = await dispatch(
    { subject: 's', body: 'b' },
    { TELEGRAM_BOT_TOKEN: 'tok', TELEGRAM_CHAT_ID: '42' },
    fake,
  );
  assert.deepEqual(out, [{ transport: 'telegram', ok: true, status: 200 }]);
  assert.equal(calls[0].url, 'https://api.telegram.org/bottok/sendMessage');
  assert.equal(calls[0].body.chat_id, '42');
});

test('a failing transport is reported rather than thrown', async () => {
  const fake = async () => ({ ok: false, status: 500 });
  const out = await dispatch({ subject: 's', body: 'b' }, { ALERT_WEBHOOK_URL: 'https://example.invalid/h' }, fake);
  assert.deepEqual(out, [{ transport: 'webhook', ok: false, status: 500 }]);
});

test('a transport that throws does not take the run down with it', async () => {
  const fake = async () => { throw new Error('network down'); };
  const out = await dispatch({ subject: 's', body: 'b' }, { ALERT_WEBHOOK_URL: 'https://example.invalid/h' }, fake);
  assert.equal(out[0].ok, false);
  assert.match(out[0].error, /network down/);
});
