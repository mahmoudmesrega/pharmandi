// Tests for pharmandi-cv-backup. Run with: node test/worker.test.mjs  (or: npm test)
//
// No runtime to test against here, so both R2 buckets are faked in memory and `fetch` records the
// alert calls. What is proven:
//   - the marker is written on every run, including a run that copies nothing (the 9-19 December
//     defect: ten nights of runs, marker frozen at 2026-12-09T20:08:14Z);
//   - the copy path and the retention delete still behave;
//   - a run that hits the copy cap does not advance the watermark past what it left behind;
//   - the watchdog fails an old marker, alerts, records the check, and passes a fresh one;
//   - the two cron expressions route to the right handler, and the HTTP surface keeps its token.
import worker from '../worker.js';

const now = () => new Date();
const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const HOUR = 3600e3;
const today = () => new Date().toISOString().slice(0, 10);

function fakeBucket(initial = {}) {
  const store = new Map(Object.entries(initial));
  return {
    store,
    async list({ prefix = '', cursor, limit = 1000 } = {}) {
      const keys = [...store.keys()].filter((k) => k.startsWith(prefix)).sort();
      return {
        objects: keys.map((k) => ({ key: k, uploaded: store.get(k).uploaded || now(), size: String(store.get(k).body || '').length })),
        truncated: false,
      };
    },
    async get(key) {
      const v = store.get(key);
      if (!v) return null;
      return {
        body: v.body,
        httpMetadata: v.httpMetadata,
        customMetadata: v.customMetadata,
        json: async () => JSON.parse(v.body),
        text: async () => v.body,
      };
    },
    async put(key, body, opts = {}) {
      store.set(key, {
        body: typeof body === 'string' ? body : String(body),
        uploaded: now(),
        httpMetadata: opts.httpMetadata,
        customMetadata: opts.customMetadata,
      });
    },
    async delete(key) {
      store.delete(key);
    },
  };
}

const calls = [];
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', body: init.body });
  if (String(url).startsWith('https://hook.test')) return new Response('ok', { status: 200 });
  if (String(url).includes('api.telegram.org')) return Response.json({ ok: true });
  return new Response('{}', { status: 200 });
};

function makeEnv({ uploads = [], backup = {}, marker = null, retention = '15', alertUrl = null, tg = null } = {}) {
  const uploadSeed = {};
  for (const u of uploads) uploadSeed[u.key] = { body: u.body ?? 'body', uploaded: u.uploaded || now() };
  const backupSeed = {};
  if (marker) backupSeed['cv-snapshots/_marker.json'] = { body: JSON.stringify(marker), uploaded: now() };
  for (const [k, v] of Object.entries(backup)) backupSeed[k] = { body: v, uploaded: now() };
  const env = { UPLOADS: fakeBucket(uploadSeed), BACKUP: fakeBucket(backupSeed), RETENTION_DAYS: retention, BACKUP_TOKEN: 'tok' };
  if (alertUrl) env.ALERT_WEBHOOK_URL = alertUrl;
  if (tg) { env.TELEGRAM_BOT_TOKEN = tg[0]; env.TELEGRAM_CHAT_ID = tg[1]; }
  return env;
}

async function scheduled(env, cron = '37 1 * * *') {
  const pending = [];
  await worker.scheduled({ cron }, env, { waitUntil: (p) => pending.push(p) });
  await Promise.all(pending);
}

const markerOf = async (env) => {
  const o = await env.BACKUP.get('cv-snapshots/_marker.json');
  return o ? JSON.parse(await o.text()) : null;
};
const lastCheckOf = async (env) => {
  const o = await env.BACKUP.get('cv-snapshots/_last-check.json');
  return o ? JSON.parse(await o.text()) : null;
};

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };

// 1. The defect: a run with nothing to copy still records the run.
{
  const oldRun = iso(240 * HOUR);
  const env = makeEnv({ marker: { lastRun: oldRun, seen: 0, copied: 0, removed: 0 } });
  const startedAt = Date.now();
  await scheduled(env);
  const m = await markerOf(env);
  check('idle run writes the marker', m !== null);
  check('idle run moves lastRun to now', Date.parse(m.lastRun) >= startedAt - 1000, m && m.lastRun);
  check('idle run keeps seen/copied counts', m.seen === 0 && m.copied === 0 && m.fresh === 0, JSON.stringify(m));
  check('idle run does not invent a watermark', m.watermarkMs === Date.parse(oldRun), JSON.stringify(m.watermarkMs));
}

// 2. A new CV is copied into the day's folder with its provenance.
{
  const uploaded = iso(2 * HOUR);
  const env = makeEnv({ uploads: [{ key: 'cv/u1/cv.pdf', uploaded, body: 'PDF-BYTES' }] });
  await scheduled(env);
  const copy = await env.BACKUP.get(`cv-snapshots/${today()}/u1/cv.pdf`);
  const m = await markerOf(env);
  check('new CV copied to the day folder', copy !== null);
  check('copy keeps the bytes', copy && (await copy.text()) === 'PDF-BYTES');
  check('copy records where it came from', copy && copy.customMetadata && copy.customMetadata.copiedFrom === 'cv/u1/cv.pdf', JSON.stringify(copy && copy.customMetadata));
  check('marker counts it', m.seen === 1 && m.fresh === 1 && m.copied === 1, JSON.stringify(m));
  check('watermark follows the upload', m.watermarkMs === Date.parse(uploaded), JSON.stringify(m.watermarkMs));
}

// 3. Two runs in a row: the second copies nothing and still moves the heartbeat.
{
  const env = makeEnv({ uploads: [{ key: 'cv/u1/cv.pdf', uploaded: iso(3 * HOUR) }] });
  await scheduled(env);
  const first = await markerOf(env);
  await new Promise((r) => setTimeout(r, 25));
  await scheduled(env);
  const second = await markerOf(env);
  check('second run copies nothing', second.copied === 0, JSON.stringify(second));
  check('second run still moves lastRun', Date.parse(second.lastRun) > Date.parse(first.lastRun), `${first.lastRun} -> ${second.lastRun}`);
  check('second run keeps the watermark', second.watermarkMs === first.watermarkMs, `${first.watermarkMs} -> ${second.watermarkMs}`);
  check('second run sees the object but not as new', second.seen === 1 && second.fresh === 0, JSON.stringify(second));
}

// 4. A marker written by the old code (only lastRun) is read as the watermark.
{
  const old = iso(10 * HOUR);
  const env = makeEnv({
    marker: { lastRun: old, seen: 3, copied: 0, removed: 0 },
    uploads: [
      { key: 'cv/u1/old.pdf', uploaded: iso(20 * HOUR) },
      { key: 'cv/u2/new.pdf', uploaded: iso(1 * HOUR) },
    ],
  });
  await scheduled(env);
  const m = await markerOf(env);
  check('old-format marker: already-covered object not re-copied', m.copied === 1 && m.fresh === 1, JSON.stringify(m));
  check('old-format marker: only the new object is on disk', (await env.BACKUP.get(`cv-snapshots/${today()}/u2/new.pdf`)) !== null && (await env.BACKUP.get(`cv-snapshots/${today()}/u1/old.pdf`)) === null);
}

// 5. The copy cap must not skip what it left behind.
{
  const env = makeEnv({
    uploads: [
      { key: 'cv/a/a.pdf', uploaded: iso(3 * HOUR) },
      { key: 'cv/b/b.pdf', uploaded: iso(2 * HOUR) },
      { key: 'cv/c/c.pdf', uploaded: iso(1 * HOUR) },
    ],
  });
  const req = new Request('https://w.test/?max=2', { headers: { authorization: 'Bearer tok' } });
  const res = await worker.fetch(req, env);
  const run = await res.json();
  const m = await markerOf(env);
  check('capped run copies up to the cap', run.copied === 2 && run.capped === true, JSON.stringify(run));
  check('capped run leaves the watermark alone', m.watermarkMs === 0, JSON.stringify(m.watermarkMs));
  await scheduled(env);
  const after = await markerOf(env);
  const copied = 3;
  const onDisk = [];
  for (const k of ['a/a.pdf', 'b/b.pdf', 'c/c.pdf']) if (await env.BACKUP.get(`cv-snapshots/${today()}/${k}`)) onDisk.push(k);
  check('the object the cap skipped is copied next run', onDisk.length === copied, `onDisk=${onDisk.join(',')}`);
  check('uncapped run advances the watermark', Math.abs(after.watermarkMs - Date.parse(iso(1 * HOUR))) < 5000, JSON.stringify(after.watermarkMs));
}

// 6. Retention deletes whole days that fell out of the window, and only those.
{
  const oldDay = new Date(Date.now() - 20 * 864e5).toISOString().slice(0, 10);
  const env = makeEnv({
    retention: '15',
    backup: {
      [`cv-snapshots/${oldDay}/u9/old.pdf`]: 'old',
      [`cv-snapshots/${today()}/u1/keep.pdf`]: 'keep',
    },
  });
  await scheduled(env);
  const m = await markerOf(env);
  check('a day past retention is deleted', (await env.BACKUP.get(`cv-snapshots/${oldDay}/u9/old.pdf`)) === null);
  check('a day inside retention is kept', (await env.BACKUP.get(`cv-snapshots/${today()}/u1/keep.pdf`)) !== null);
  check('the delete is counted', m.removed === 1, JSON.stringify(m));
}

// 7. Watchdog, fresh marker: no throw, no alert, a check recorded.
{
  const freshRun = iso(2 * HOUR);
  const env = makeEnv({ marker: { lastRun: freshRun, seen: 0, copied: 0, removed: 0 } });
  calls.length = 0;
  await scheduled(env, '23 5 * * *');
  const lc = await lastCheckOf(env);
  check('watchdog passes a 2h marker', lc && lc.checks[0].action === 'ok', JSON.stringify(lc && lc.checks[0]));
  check('watchdog records the age', lc && Math.abs(lc.checks[0].age_hours - 2) < 0.2, JSON.stringify(lc && lc.checks[0].age_hours));
  check('no alert for a healthy marker', !calls.some((c) => c.url.startsWith('https://hook.test')));
  check('watchdog does not move the marker', (await markerOf(env)).lastRun === freshRun);
}

// 8. Watchdog, 27h marker: fails the invocation and records why.
{
  const env = makeEnv({ marker: { lastRun: iso(27 * HOUR), seen: 0, copied: 0, removed: 0 } });
  let threw = null;
  try { await scheduled(env, '23 5 * * *'); } catch (e) { threw = e; }
  const lc = await lastCheckOf(env);
  check('watchdog throws on a 27h marker', threw !== null && /limit 26/.test(String(threw.message)), threw && threw.message);
  check('failed check recorded', lc && lc.checks[0].action === 'failed', JSON.stringify(lc && lc.checks[0]));
  check('no transport recorded as such', lc && lc.checks[0].alert === 'no transport', JSON.stringify(lc && lc.checks[0].alert));
}

// 9. Watchdog with a webhook: the alert leaves and carries the reason.
{
  const env = makeEnv({ marker: { lastRun: iso(30 * HOUR) }, alertUrl: 'https://hook.test/cv' });
  calls.length = 0;
  try { await scheduled(env, '23 5 * * *'); } catch { /* expected */ }
  const sent = calls.filter((c) => c.url.startsWith('https://hook.test'));
  check('webhook sent once', sent.length === 1, String(sent.length));
  const payload = sent[0] ? JSON.parse(sent[0].body) : {};
  check('webhook subject names the CV snapshot', /CV snapshot/.test(payload.subject || ''), payload.subject);
  check('webhook body says how old the marker is', /30 hours/.test(payload.body || ''), payload.body);
  const lc = await lastCheckOf(env);
  check('alert outcome recorded', lc && lc.checks[0].alert === 'webhook 200', JSON.stringify(lc && lc.checks[0].alert));
}

// 10. Watchdog with no marker at all.
{
  const env = makeEnv({});
  let threw = null;
  try { await scheduled(env, '23 5 * * *'); } catch (e) { threw = e; }
  check('watchdog throws when the marker is missing', threw !== null && /does not exist/.test(String(threw.message)), threw && threw.message);
}

// 11. Telegram transport, same payload shape as the backup cron.
{
  const env = makeEnv({ marker: { lastRun: iso(40 * HOUR) }, tg: ['1:abc', '42'] });
  calls.length = 0;
  try { await scheduled(env, '23 5 * * *'); } catch { /* expected */ }
  const c = calls.find((c) => c.url.includes('api.telegram.org'));
  check('telegram alert sent', !!c);
  check('telegram carries the chat id', c && JSON.parse(c.body).chat_id === '42');
}

// 12. Routing: only the snapshot cron writes a marker.
{
  const env = makeEnv({});
  try { await scheduled(env, '23 5 * * *'); } catch { /* the watchdog fails with no marker; that is test 10 */ }
  check('watchdog cron does not run the snapshot', (await markerOf(env)) === null);
  await scheduled(env, '37 1 * * *');
  check('snapshot cron does run it', (await markerOf(env)) !== null);
}

// 13. The HTTP surface keeps its token, and ?verify answers with the check.
{
  const env = makeEnv({ marker: { lastRun: iso(1 * HOUR) } });
  const anon = await worker.fetch(new Request('https://w.test/'), env);
  check('no token -> 401', anon.status === 401, String(anon.status));
  const wrong = await worker.fetch(new Request('https://w.test/?verify', { headers: { authorization: 'Bearer nope' } }), env);
  check('wrong token -> 401', wrong.status === 401, String(wrong.status));
  const ok = await worker.fetch(new Request('https://w.test/?verify', { headers: { authorization: 'Bearer tok' } }), env);
  check('verify on a fresh marker -> 200', ok.status === 200, String(ok.status));
  const staleEnv = makeEnv({ marker: { lastRun: iso(27 * HOUR) } });
  const stale = await worker.fetch(new Request('https://w.test/?verify', { headers: { authorization: 'Bearer tok' } }), staleEnv);
  check('verify on a stale marker -> 503', stale.status === 503, String(stale.status));
  const noTokenEnv = makeEnv({});
  delete noTokenEnv.BACKUP_TOKEN;
  const open = await worker.fetch(new Request('https://w.test/'), noTokenEnv);
  check('no configured token -> 401, never open', open.status === 401, String(open.status));
}

// 14. The selftest still copies and cleans up.
{
  const env = makeEnv({});
  const res = await worker.fetch(new Request('https://w.test/?selftest=1', { headers: { authorization: 'Bearer tok' } }), env);
  const body = await res.json();
  check('selftest finds its own copy', body.selftest && body.selftest.found === true && body.selftest.body === 'selftest-body', JSON.stringify(body.selftest));
  check('selftest removes both sides', (await env.UPLOADS.get('cv/_selftest.txt')) === null && (await env.BACKUP.get(`cv-snapshots/${today()}/_selftest.txt`)) === null);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
