// Tests for pharmandi-backup-cron. Run with: node --test test/worker.test.mjs  (or: node test/worker.test.mjs)
//
// The Worker has no runtime of its own to test against here, so R2 and GitHub are faked:
//   - BACKUPS is an in-memory bucket that keeps cron/last-check.json between ticks;
//   - global fetch answers the two GitHub endpoints the Worker uses and records every call.
// What is proven: the freshness boundary, that a dispatch carries inputs:{mode:"backup"},
// that dispatch-failed and a stale dump raise an alert, that a repeat failure in the next
// hour does not repeat the alert, and that both transports (webhook, Telegram) are wired.
import worker from '../worker.js';

function makeEnv({ageHours, dispatchStatus=204, alertUrl=null, tg=null, startHistory=null}) {
  const store = new Map();
  if (startHistory) store.set('cron/last-check.json', JSON.stringify({updated_at:'x', checks:startHistory}));
  const uploaded = new Date(Date.now() - ageHours*3600e3);
  const env = {
    BACKUPS: {
      list: async () => ({ objects: [{ key: 'firestore/firestore-test.json.gz', uploaded }], truncated: false }),
      get: async (k) => store.has(k) ? { text: async () => store.get(k) } : null,
      put: async (k, v) => { store.set(k, v); },
    },
    GITHUB_TOKEN: 'tok',
  };
  state.dispatchStatus = dispatchStatus;
  if (alertUrl) env.ALERT_WEBHOOK_URL = alertUrl;
  if (tg) { env.TELEGRAM_BOT_TOKEN = tg[0]; env.TELEGRAM_CHAT_ID = tg[1]; }
  return { env, store };
}

const calls = [];
const state = { dispatchStatus: 204 };
globalThis.fetch = async (url, init = {}) => {
  calls.push({ url: String(url), method: init.method || 'GET', body: init.body });
  const u = String(url);
  if (u.includes('/dispatches')) return new Response(null, { status: state.dispatchStatus });
  if (u.includes('runs?status=')) return Response.json({ total_count: 0, workflow_runs: [] });
  if (u.includes('runs?per_page=1')) return Response.json({ workflow_runs: [{ id: 999 }] });
  if (u.startsWith('https://hook.test')) return new Response('ok', { status: 200 });
  if (u.includes('api.telegram.org')) return Response.json({ ok: true });
  return new Response('{}', { status: 200 });
};

const run = async (env) => { await worker.scheduled({}, env, {}); const raw = await env.BACKUPS.get('cron/last-check.json'); return JSON.parse(await raw.text()).checks[0]; };

let pass = 0, fail = 0;
const check = (name, cond, extra='') => { if (cond) { pass++; console.log('PASS', name); } else { fail++; console.log('FAIL', name, extra); } };

{
  const {env} = makeEnv({ageHours: 22});
  calls.length = 0;
  const r = await run(env);
  check('22h old -> skip-fresh', r.action === 'skip-fresh', JSON.stringify(r));
  check('22h old -> no GitHub call', !calls.some(c => c.url.includes('api.github.com')), JSON.stringify(calls));
  check('22h old -> no alert field', r.alert === undefined, JSON.stringify(r));
}
{
  const {env} = makeEnv({ageHours: 23.5});
  calls.length = 0;
  const r = await run(env);
  check('23.5h old -> dispatch', r.action === 'dispatch', JSON.stringify(r));
  check('dispatch note has run id', /dispatched run 999/.test(r.note||''), r.note);
  check('dispatch body has mode=backup', (calls.find(c=>c.url.includes('/dispatches'))||{}).body === '{"ref":"main","inputs":{"mode":"backup"}}');
}
{
  const {env} = makeEnv({ageHours: 24, dispatchStatus: 500});
  calls.length = 0;
  const r = await run(env);
  check('dispatch 500 -> dispatch-failed', r.action === 'dispatch-failed', JSON.stringify(r));
  check('alert recorded as no transport', r.alert === 'no transport', String(r.alert));
  check('no webhook fetch when unset', !calls.some(c=>c.url.startsWith('https://hook.test')));
}
{
  const {env} = makeEnv({ageHours: 24, dispatchStatus: 500, alertUrl: 'https://hook.test/x'});
  calls.length = 0;
  let r = await run(env);
  check('dispatch-failed -> webhook sent', r.alert === 'webhook 200', String(r.alert));
  check('webhook payload shape', (() => { const c = calls.find(c=>c.url.startsWith('https://hook.test')); const b = JSON.parse(c.body); return typeof b.text === 'string' && b.subject.includes('could not start a backup') && b.action === 'dispatch-failed'; })());
  const before = calls.filter(c=>c.url.startsWith('https://hook.test')).length;
  r = await run(env);
  const after = calls.filter(c=>c.url.startsWith('https://hook.test')).length;
  check('same failure next hour -> no duplicate alert', after === before && r.alert === undefined, `before=${before} after=${after} rec=${JSON.stringify(r)}`);
}
{
  const hist = [{checked_at:'x', newest_dump:'firestore/firestore-test.json.gz', age_hours:25.9, action:'skip-running', note:''}];
  const {env} = makeEnv({ageHours: 26.5, alertUrl: 'https://hook.test/x', startHistory: hist});
  calls.length = 0;
  const r = await run(env);
  const sent = calls.filter(c=>c.url.startsWith('https://hook.test'));
  check('26.5h stale -> alert sent', sent.length === 1 && r.alert === 'webhook 200', JSON.stringify(r));
  check('stale alert subject', sent.length > 0 && JSON.parse(sent[0].body).subject.includes('stale'));
  calls.length = 0;
  const r2 = await run(env);
  check('still stale next hour, same dump -> no repeat', calls.filter(c=>c.url.startsWith('https://hook.test')).length === 0 && r2.alert === undefined, JSON.stringify(r2));
}
{
  const {env} = makeEnv({ageHours: 24, dispatchStatus: 500, tg: ['1:abc','42']});
  calls.length = 0;
  const r = await run(env);
  check('telegram alert sent', r.alert === 'telegram 200', String(r.alert));
  const c = calls.find(c=>c.url.includes('api.telegram.org'));
  check('telegram payload has chat_id', c && JSON.parse(c.body).chat_id === '42');
}
{
  const {env} = makeEnv({ageHours: 1, alertUrl:'https://hook.test/x'});
  env.BACKUPS.list = async () => ({objects: [], truncated:false});
  calls.length = 0;
  const r = await run(env);
  check('empty bucket -> alert', r.age_hours === null && r.alert === 'webhook 200', JSON.stringify(r));
}
console.log(`\n${pass} passed, ${fail} failed`);
process.exit(fail ? 1 : 0);
