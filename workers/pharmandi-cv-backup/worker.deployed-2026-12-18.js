// Copies the CV files that live in the uploads bucket into the private backup bucket, once a day.
// It keeps dated snapshots for RETENTION_DAYS and never deletes anything from the uploads bucket.
// A manual run is allowed with the same maintenance token the backup receiver uses.
const SRC = 'cv/';
const SNAP = 'cv-snapshots/';
const MARKER = 'cv-snapshots/_marker.json';

async function runBackup(env, opts = {}) {
  const dry = !!opts.dry;
  const maxCopy = Number(opts.maxCopy || 20);
  const retentionDays = Number(env.RETENTION_DAYS || '30');
  const now = new Date();
  const day = now.toISOString().slice(0, 10);

  let since = 0;
  const marker = await env.BACKUP.get(MARKER);
  if (marker) {
    try {
      since = Date.parse((await marker.json()).lastRun) || 0;
    } catch {
      since = 0;
    }
  }

  let cursor;
  let seen = 0;
  let copied = 0;
  let newest = since;
  let stop = false;
  do {
    const page = await env.UPLOADS.list({ prefix: SRC, cursor, limit: 1000 });
    for (const o of page.objects) {
      seen += 1;
      const uploaded = o.uploaded ? new Date(o.uploaded).getTime() : 0;
      if (uploaded <= since) continue;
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
      await env.BACKUP.put(MARKER, JSON.stringify({ lastRun: new Date(newest || now.getTime()).toISOString(), seen, copied, removed }));
      markerResult = 'written';
    } catch (e) {
      markerResult = 'failed: ' + String((e && e.message) || e);
    }
  }
  return { ok: true, day, seen, copied, removed, retentionDays, markerResult };
}

export default {
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runBackup(env));
  },
  async fetch(request, env) {
    const auth = request.headers.get('authorization') || '';
    if (!env.BACKUP_TOKEN || auth !== `Bearer ${env.BACKUP_TOKEN}`) return new Response('unauthorized', { status: 401 });
    try {
      const u = new URL(request.url);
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
      return Response.json(await runBackup(env, { dry: u.searchParams.has('dry'), maxCopy: Number(u.searchParams.get('max') || 20) }));
    } catch (e) {
      return Response.json({ ok: false, error: String(e && e.message || e), stack: String(e && e.stack || '').slice(0, 600) }, { status: 500 });
    }
  },
};

