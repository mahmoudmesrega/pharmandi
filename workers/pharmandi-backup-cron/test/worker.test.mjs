// Tests for pharmandi-backup-cron. Run with: node test/worker.test.mjs
//
// The Worker has no runtime of its own to test against here, so R2 and GitHub are faked:
//   - BACKUPS is an in-memory bucket that keeps cron/last-check.json between ticks;
//   - global fetch answers the two GitHub endpoints the Worker uses and records every call;
//   - the clock is passed in, so day boundaries are tested instead of assumed.
// What is proven: one dispatch per UTC day at a fixed hour, no dispatch before the slot,
// no second dispatch once the day's dump exists, the 23-hour drift is gone, and each of
// dispatch-failed / stale / empty-bucket / attempts-spent raises one alert on both transports.
import worker, { runTick } from '../worker.js';

const calls = [];
const state = { dispatchStatus: 204, queued: false };

globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', body: init.body });
  const u = String(url);
  if (u.includes('/dispatches')) return new Response(null, { status: state.dispatchStatus });
  if (u.includes('runs?status=')) {
    return Response.json(state.queued
      ? { total_count: 1, workflow_runs: [{ id: 555, status: 'in_progress' }] }
      : { total_count: 0, workflow_runs: [] });
  }
  if (u.includes('runs?per_page=1')) return Response.json({ workflow_runs: [{ id: 999 }] });
  if (u.startsWith('https://hook.test')) return new Response('ok', { status: 200 });
  if (u.includes('api.telegram.org')) return Response.json({ ok: true });
  return new Response('{}', { status: 200 });
};

function makeEnv({ dumpUploaded = null, dispatchStatus = 204, queued = false, alertUrl = null, tg = null, startHistory = null } = {}) {
  const store = new Map();
  if (startHistory) store.set('cron/last-check.json', JSON.stringify({ updated_at: 'x', checks: startHistory }));
  state.dispatchStatus = dispatchStatus;
  state.queued = queued;
  const env = {
    BACKUPS: {
      list: async () => ({
        objects: dumpUploaded ? [{ key: 'firestore/firestore-' + dumpUploaded.toISOString().replace(/[:.]/g, '-') + '.json.gz', uploaded: dumpUploaded }] : [],
        truncated: false,
      }),
      get: async (k) => (store.has(k) ? { text: async () => store.get(k) } : null),
      put: async (k, v) => { store.set(k, v); },
    },
    GITHUB_TOKEN: 'tok',
  };
  if (alertUrl) env.ALERT_WEBHOOK_URL = alertUrl;
  if (tg) { env.TELEGRAM_BOT_TOKEN = tg[0]; env.TELEGRAM_CHAT_ID = tg[1]; }
  return { env, store };
}

const at = (iso) => new Date(iso);
const tick = async (env, iso) => { calls.length = 0; return runTick(env, at(iso)); };
const dispatched = () => calls.filter((c) => c.url.includes('/dispatches'));

let pass = 0, fail = 0;
const check = (name, cond, extra = '') => {
  if (cond) { pass++; console.log('PASS', name); }
  else { fail++; console.log('FAIL', name, extra); }
};

// --- freshness and the slot -------------------------------------------------------------

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-10T10:39:36Z') });
  const r = await tick(env, '2026-12-10T12:17:00Z');
  check('same-day dump -> skip-fresh', r.action === 'skip-fresh', JSON.stringify(r));
  check('same-day dump -> no GitHub call at all', calls.length === 0, JSON.stringify(calls));
  check('same-day dump -> no alert', r.alert === undefined, JSON.stringify(r));
  check('record carries the dump day', r.dump_day === '2026-12-10', JSON.stringify(r));
}

{
  // The 23-hour drift this replaces: yesterday's dump at 02:20Z is 23.0 h old at 01:17Z today.
  // The old rule dispatched here, an hour earlier each day. The slot rule waits.
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T02:20:00Z') });
  const r = await tick(env, '2026-12-10T01:17:00Z');
  check('23h old but before the slot -> skip-early, no dispatch', r.action === 'skip-early' && dispatched().length === 0, JSON.stringify(r) + JSON.stringify(dispatched()));
  check('skip-early is silent', r.alert === undefined, JSON.stringify(r));
}

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T02:20:00Z') });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('slot tick with no dump today -> dispatch', r.action === 'dispatch', JSON.stringify(r));
  const d = dispatched();
  check('exactly one dispatch', d.length === 1, JSON.stringify(d));
  check('dispatch is a POST to the backup workflow', /actions\/workflows\/firestore-backup\.yml\/dispatches$/.test(d[0]?.url || '') && d[0]?.method === 'POST', JSON.stringify(d[0]));
  check('dispatch carries inputs mode=backup on main', /"mode":"backup"/.test(d[0]?.body || '') && /"ref":"main"/.test(d[0]?.body || ''), d[0]?.body);
  check('dispatch records the run id', /dispatched run 999/.test(r.note || ''), r.note);
  check('dispatch is silent', r.alert === undefined, JSON.stringify(r));
}

{
  // A dump that lands just before midnight must not trigger a second one at 00:17.
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T23:50:00Z') });
  const r = await tick(env, '2026-12-10T00:17:00Z');
  check('late-night dump -> skip-early, no dispatch', r.action === 'skip-early' && dispatched().length === 0, JSON.stringify(r));
}

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-10T02:20:00Z') });
  const r = await tick(env, '2026-12-10T03:17:00Z');
  check('dump appeared after the slot -> skip-fresh, no second dispatch', r.action === 'skip-fresh' && dispatched().length === 0, JSON.stringify(r));
}

{
  // One dispatch that produced no dump and left no queued run is retried, but only up to the cap:
  // a dispatch that did start a run is caught by skip-running, and one that worked is caught by
  // skip-fresh, so a retry here means the earlier run finished without writing a dump.
  const { env } = makeEnv({
    dumpUploaded: at('2026-12-09T02:20:00Z'),
    startHistory: [{ slot: '2026-12-10', action: 'dispatch', note: 'dispatched run 999' }],
  });
  const r = await tick(env, '2026-12-10T03:17:00Z');
  check('dispatch with no dump and no run -> retried once', r.action === 'dispatch' && dispatched().length === 1, JSON.stringify(r) + JSON.stringify(dispatched()));
  check('a retry is silent', r.alert === undefined, JSON.stringify(r));
}

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T02:20:00Z'), queued: true });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('run already queued -> skip-running', r.action === 'skip-running' && dispatched().length === 0, JSON.stringify(r));
  check('skip-running names the run', /555/.test(r.note || ''), r.note);
}

// --- three days in a row: the slot does not move -----------------------------------------

{
  const { env, store } = makeEnv({ dumpUploaded: at('2026-12-08T02:20:00Z') });
  const timeline = [
    ['2026-12-09T01:17:00Z', 'skip-early'],
    ['2026-12-09T02:17:00Z', 'dispatch'],
    ['2026-12-09T02:20:00Z', null], // the run writes its dump
    ['2026-12-09T03:17:00Z', 'skip-fresh'],
    ['2026-12-10T01:17:00Z', 'skip-early'],
    ['2026-12-10T02:17:00Z', 'dispatch'],
    ['2026-12-10T02:20:00Z', null],
    ['2026-12-10T03:17:00Z', 'skip-fresh'],
    ['2026-12-11T01:17:00Z', 'skip-early'],
    ['2026-12-11T02:17:00Z', 'dispatch'],
  ];
  const seen = [];
  let dispatchHours = [];
  for (const [iso, expected] of timeline) {
    if (expected === null) {
      const raw = JSON.parse(store.get('cron/last-check.json'));
      const newest = raw.checks[0].newest_dump;
      // simulate the workflow writing a dump dated the same day
      env.BACKUPS.list = async () => ({ objects: [{ key: newest || 'firestore/x', uploaded: at(iso) }], truncated: false });
      continue;
    }
    const r = await tick(env, iso);
    seen.push(r.action);
    if (r.action === 'dispatch') dispatchHours.push(at(iso).getUTCHours());
    check('day sequence ' + iso + ' -> ' + expected, r.action === expected, JSON.stringify(r));
  }
  check('three days, three dispatches', dispatchHours.length === 3, JSON.stringify(dispatchHours));
  check('every dispatch at the same UTC hour', dispatchHours.every((h) => h === 2), JSON.stringify(dispatchHours));
}

// --- alerts ------------------------------------------------------------------------------

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T02:20:00Z'), dispatchStatus: 403 });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('403 dispatch -> dispatch-failed', r.action === 'dispatch-failed', JSON.stringify(r));
  check('403 dispatch -> note carries the status', /HTTP 403/.test(r.note || ''), r.note);
  check('403 dispatch -> alert attempted', r.alert === 'no transport', JSON.stringify(r));
}

{
  const { env } = makeEnv({
    dumpUploaded: at('2026-12-09T02:20:00Z'),
    dispatchStatus: 401,
    startHistory: [{ slot: '2026-12-10', action: 'dispatch-failed', note: 'HTTP 401: ' }],
  });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('same failure twice -> no repeated alert', r.action === 'dispatch-failed' && r.alert === undefined, JSON.stringify(r));
}

{
  const { env } = makeEnv({
    dumpUploaded: at('2026-12-09T02:20:00Z'),
    startHistory: [
      { slot: '2026-12-10', action: 'dispatch-failed', note: 'a' },
      { slot: '2026-12-10', action: 'dispatch-failed', note: 'b' },
      { slot: '2026-12-10', action: 'dispatch-failed', note: 'c' },
    ],
  });
  const r = await tick(env, '2026-12-10T05:17:00Z');
  check('three attempts spent -> no fourth dispatch', dispatched().length === 0 && r.action === 'skip-attempts-spent', JSON.stringify(r));
  check('attempts spent -> one alert that today has no backup', r.alert === 'no transport', JSON.stringify(r));
}

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T00:00:00Z') });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('27h old dump -> dispatch', r.action === 'dispatch', JSON.stringify(r));
  check('27h old dump -> stale alert', r.alert === 'no transport', JSON.stringify(r));
  check('stale record reports the age', r.age_hours === 26.3, String(r.age_hours));
}

{
  const { env } = makeEnv({ dumpUploaded: null });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('empty bucket -> dispatch', r.action === 'dispatch', JSON.stringify(r));
  check('empty bucket -> alert', r.alert === 'no transport', JSON.stringify(r));
  check('empty bucket -> no dump key', r.newest_dump === null, JSON.stringify(r));
}

{
  const { env } = makeEnv({ dumpUploaded: at('2026-12-09T02:20:00Z'), dispatchStatus: 500, alertUrl: 'https://hook.test/x', tg: ['123:abc', '-1001'] });
  const r = await tick(env, '2026-12-10T02:17:00Z');
  check('both transports reported', /webhook 200/.test(r.alert || '') && /telegram 200/.test(r.alert || ''), r.alert);
  const hook = calls.find((c) => c.url.startsWith('https://hook.test'));
  check('webhook body carries subject and text', /"subject"/.test(hook?.body || '') && /"text"/.test(hook?.body || ''), hook?.body);
  const tg = calls.find((c) => c.url.includes('api.telegram.org'));
  check('telegram body carries chat_id', /"-1001"/.test(tg?.body || ''), tg?.body);
}

// --- housekeeping -------------------------------------------------------------------------

{
  const { env, store } = makeEnv({ dumpUploaded: at('2026-12-09T02:20:00Z'), startHistory: new Array(30).fill({ slot: '2026-12-01', action: 'skip-fresh' }) });
  await tick(env, '2026-12-10T02:17:00Z');
  const raw = JSON.parse(store.get('cron/last-check.json'));
  check('history is capped at 24 entries', raw.checks.length === 24, String(raw.checks.length));
  check('newest entry is first', raw.checks[0].action === 'dispatch', raw.checks[0].action);
  check('fetch handler still 404s', (await worker.fetch()).status === 404);
}

console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
