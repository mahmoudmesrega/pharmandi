// Copies the CV files that live in the uploads bucket into the private backup bucket, once a day.
// It keeps dated snapshots for RETENTION_DAYS and never deletes anything from the uploads bucket.
// A manual run is allowed with the same maintenance token the backup receiver uses.
//
// CV-SNAP-1, 19 Dec 2026. Two changes, both from one observed failure.
//
//   The marker. `lastRun` used to be written as the newest upload time the run had copied, so a run
//   that copied nothing left the marker exactly where it was. On 19 December the job had run every
//   night for ten days, raised no error, and the marker still read 2026-12-09T20:08:14Z: a healthy
//   idle job and a dead job wrote the same file. Every run now writes `lastRun` (this run's time),
//   `watermark` (the point up to which copies are known to exist), and the seen/new/copied/removed
//   counts. `watermark` keeps the incremental behaviour; `lastRun` is the heartbeat.
//
//   The check. A run cannot report that it did not happen, so the staleness check sits on its own
//   cron (WATCHDOG_CRON, 05:23 UTC, four hours after the snapshot). It reads the marker and fails
//   its invocation, after alerting, when the marker is older than 26 hours. Same shape as the
//   Firestore watchdog in .github/workflows/firestore-backup.yml, for the same reason: a job that
//   stops running is invisible to the job itself.
const SRC = 'cv/';
const SNAP = 'cv-snapshots/';
const MARKER = 'cv-snapshots/_marker.json';
const LAST_CHECK = 'cv-snapshots/_last-check.json';
const WATCHDOG_CRON = '23 5 * * *';
const MAX_MARKER_AGE_HOURS = 26;
const CHECKS_KEPT = 24;

async function alert(env, subject, body, facts = {}) {
  const text = `${subject}\n\n${body}`;
  const out = [];
  if (env.ALERT_WEBHOOK_URL) {
    try {
      const res = await fetch(env.ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text, subject, body, ...facts }),
      });
      out.push(`webhook ${res.status}`);
    } catch (e) {
      out.push(`webhook failed: ${String((e && e.message) || e).slice(0, 120)}`);
    }
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true }),
      });
      out.push(`telegram ${res.status}`);
    } catch (e) {
      out.push(`telegram failed: ${String((e && e.message) || e).slice(0, 120)}`);
    }
  }
  return out.length ? out.join(', ') : 'no transport';
}

// The check history lives in the bucket next to the marker, the way the backup cron keeps
// cron/last-check.json: the record of a check is worth more than the log line it prints.
async function appendCheck(env, record) {
  let previous = [];
  try {
    const existing = await env.BACKUP.get(LAST_CHECK);
    if (existing) previous = (await existing.json()).checks || [];
  } catch {
    previous = [];
  }
  const checks = [...previous, record].slice(-CHECKS_KEPT);
  try {
    await env.BACKUP.put(LAST_CHECK, JSON.stringify({ updated_at: record.checked_at, checks }));
    return 'written';
  } catch (e) {
    return 'failed: ' + String((e && e.message) || e);
  }
}

async function runBackup(env, opts = {}) {
  const dry = !!opts.dry;
  const maxCopy = Number(opts.maxCopy || 20);
  const retentionDays = Number(env.RETENTION_DAYS || '30');
  const now = new Date();
  const day = now.toISOString().slice(0, 10);

  let since = 0;
  let previous = null;
  const marker = await env.BACKUP.get(MARKER);
  if (marker) {
    try {
      const m = await marker.json();
      previous = m;
      // Markers written before 19 Dec 2026 carry only lastRun, which was also the watermark.
      since = Number.isFinite(m.watermarkMs) ? m.watermarkMs : Date.parse(m.watermark || m.lastRun) || 0;
    } catch {
      since = 0;
    }
  }
  const previousAgeHours =
    previous && Number.isFinite(Date.parse(previous.lastRun))
      ? Math.round(((now - Date.parse(previous.lastRun)) / 36e5) * 10) / 10
      : null;

  let cursor;
  let seen = 0;
  let fresh = 0;
  let copied = 0;
  let newest = since;
  let capped = false;
  let stop = false;
  do {
    const page = await env.UPLOADS.list({ prefix: SRC, cursor, limit: 1000 });
    for (const o of page.objects) {
      seen += 1;
      const uploaded = o.uploaded ? new Date(o.uploaded).getTime() : 0;
      if (uploaded <= since) continue;
      fresh += 1;
      if (dry) { copied += 1; continue; }
      if (copied >= maxCopy) { stop = true; break; }
      const obj = await env.UPLOADS.get(o.key);
      if (!obj) continue;
      await env.BACKUP.put(`${SNAP}${day}/${o.key.slice(SRC.length)}`, obj.body, {
        httpMetadata: obj.httpMetadata,
        customMetadata: { copiedFrom: o.key, uploaded: o.uploaded || '' },
      });
      copied += 1;
      if (uploaded > newest) newest = uploaded;
    }
    if (stop) break;
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  // R2 lists keys in lexicographic order, not upload order, so a run that hits the copy cap cannot
  // know it copied the oldest of what was waiting. It leaves the watermark where it was and lets the
  // next run re-list; re-copying a key is an idempotent put under the same day prefix.
  if (stop) capped = true;
  const watermarkMs = stop ? since : newest || since;

  const cutoff = new Date(Date.now() - retentionDays * 864e5).toISOString().slice(0, 10);
  let removed = 0;
  cursor = undefined;
  do {
    const page = await env.BACKUP.list({ prefix: SNAP, cursor, limit: 1000 });
    for (const o of page.objects) {
      const stamp = o.key.slice(SNAP.length, SNAP.length + 10);
      if (/^\d{4}-\d{2}-\d{2}$/.test(stamp) && stamp < cutoff) {
        await env.BACKUP.delete(o.key);
        removed += 1;
      }
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);

  let markerResult = 'skipped';
  if (!dry) {
    try {
      await env.BACKUP.put(
        MARKER,
        JSON.stringify({
          lastRun: now.toISOString(),
          watermark: watermarkMs ? new Date(watermarkMs).toISOString() : null,
          watermarkMs,
          seen,
          fresh,
          copied,
          removed,
          capped,
          retentionDays,
        }),
      );
      markerResult = 'written';
    } catch (e) {
      markerResult = 'failed: ' + String((e && e.message) || e);
    }
  }
  return {
    ok: dry ? true : markerResult === 'written',
    day,
    seen,
    fresh,
    copied,
    removed,
    capped,
    retentionDays,
    markerResult,
    previousAgeHours,
  };
}

// Fails when the snapshot has not recorded a run in MAX_MARKER_AGE_HOURS. Returns the record; throws
// when the check failed, so the invocation itself is an error the dashboard counts and the log keeps.
async function runWatchdog(env, opts = {}) {
  const throwOnFail = opts.throwOnFail !== false;
  const now = new Date();
  const record = { checked_at: now.toISOString(), last_run: null, age_hours: null, action: null, note: '' };
  let failure = null;

  const marker = await env.BACKUP.get(MARKER);
  if (!marker) {
    failure = 'the CV snapshot marker does not exist, so no run has ever recorded itself';
  } else {
    let m = null;
    try {
      m = await marker.json();
    } catch {
      failure = 'the CV snapshot marker is not readable JSON';
    }
    if (!failure) {
      const at = Date.parse(m.lastRun);
      if (!Number.isFinite(at)) {
        failure = 'the CV snapshot marker records no usable lastRun';
      } else {
        record.last_run = m.lastRun;
        record.age_hours = Math.round(((now - at) / 36e5) * 10) / 10;
        record.note = `seen ${m.seen ?? '?'} copied ${m.copied ?? '?'} removed ${m.removed ?? '?'}`;
        if (record.age_hours >= MAX_MARKER_AGE_HOURS) {
          failure = `the CV snapshot has not recorded a run for ${record.age_hours} hours (limit ${MAX_MARKER_AGE_HOURS})`;
        }
      }
    }
  }

  record.action = failure ? 'failed' : 'ok';
  if (failure) {
    record.note = failure;
    record.alert = await alert(
      env,
      'Pharmandi: the CV snapshot job has stopped running',
      [
        failure,
        'The daily CV snapshot runs at 01:37 UTC and copies cv/ from pharmandi-uploads into cv-snapshots/ in pharmandi-backups.',
        'Check the pharmandi-cv-backup cron trigger and its invocation log, then run the Worker by hand with ?selftest=1.',
      ].join('\n'),
      { last_run: record.last_run, age_hours: record.age_hours },
    );
  }
  record.check_result = await appendCheck(env, record);
  if (failure && throwOnFail) throw new Error(failure);
  return record;
}

export default {
  async scheduled(event, env, ctx) {
    if (event && event.cron === WATCHDOG_CRON) ctx.waitUntil(runWatchdog(env));
    else ctx.waitUntil(runBackup(env));
  },
  async fetch(request, env) {
    const auth = request.headers.get('authorization') || '';
    if (!env.BACKUP_TOKEN || auth !== `Bearer ${env.BACKUP_TOKEN}`) return new Response('unauthorized', { status: 401 });
    try {
      const u = new URL(request.url);
      if (u.searchParams.has('verify')) {
        const record = await runWatchdog(env, { throwOnFail: false });
        return Response.json(record, { status: record.action === 'ok' ? 200 : 503 });
      }
      if (u.searchParams.has('selftest')) {
        const key = 'cv/_selftest.txt';
        const day = new Date().toISOString().slice(0, 10);
        const copyKey = `cv-snapshots/${day}/_selftest.txt`;
        await env.UPLOADS.put(key, 'selftest-body');
        const run = await runBackup(env, { maxCopy: 5 });
        const got = await env.BACKUP.get(copyKey);
        const body = got ? await got.text() : null;
        await env.UPLOADS.delete(key);
        await env.BACKUP.delete(copyKey);
        return Response.json({ ...run, selftest: { uploaded: key, copiedTo: copyKey, found: !!got, body } });
      }
      const run = await runBackup(env, { dry: u.searchParams.has('dry'), maxCopy: Number(u.searchParams.get('max') || 20) });
      return Response.json(run, { status: run.ok ? 200 : 500 });
    } catch (e) {
      return Response.json({ ok: false, error: String(e && e.message || e), stack: String(e && e.stack || '').slice(0, 600) }, { status: 500 });
    }
  },
};
