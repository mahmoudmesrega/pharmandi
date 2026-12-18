// pharmandi-uploads-mirror - keeps one copy of every uploaded object in the backups bucket.
//
// Why this exists: R2 object versioning is not available on this account (see R2_OBJECT_BACKUP.md),
// and pharmandi-uploads has no copy of any kind. Today a CV a user deletes, or a photo deleted from
// the dashboard by mistake, is gone. This Worker copies every object into pharmandi-backups under
// mirror/<key> and keeps that copy when the source disappears, so a lost object can be put back.
//
// Bindings (set in the dashboard or wrangler.toml, never in this file):
//   SOURCE  -> pharmandi-uploads
//   MIRROR  -> pharmandi-backups
//
// Cost: one Class A list per run, plus one read and one write per new object. Storage roughly
// doubles. At the measured 50.62 kB of uploads that is free many times over (R2 free tier: 10 GB
// stored, 1M Class A and 10M Class B operations a month). MAX_MIRROR_BYTES stops the copy before it
// could ever leave the free allowance.
//
// It answers any fetch with 404. Nothing here is reachable from the internet.

const STATE_KEY = 'mirror/state.json';
const MAX_MIRROR_BYTES = 4 * 1024 * 1024 * 1024; // 4 GB: half the free allowance, with headroom
const SKIP_PREFIXES = ['usage/', 'quota/']; // counters, not user data
/* 18 Dec 2026, audit SEC-12: a copy kept forever is a copy that never honours a deletion. A candidate
   who removes their CV, or an admin who removes a photo, lost the source and kept the mirror - which is
   the opposite of what the privacy page says. An object that has been missing from the source for
   MISSING_RETENTION_DAYS is now deleted from the mirror too. The window exists so a mistake (a file
   deleted by accident, a bucket read that failed) can still be undone for a while, and it is the number
   the privacy page states.
   18 Dec 2026: the owner set the window at 15 days, not 30 ("خليها 15 يوم لحد ما نشوف الدنيا"). Nothing is deployed, so no
   copy in any bucket was made under the old number. */
const MISSING_RETENTION_DAYS = 15;
const HISTORY = 24;

async function listAll(bucket, prefix) {
  const out = [];
  let cursor;
  do {
    const page = await bucket.list({ prefix, cursor, limit: 1000 });
    out.push(...page.objects);
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return out;
}

async function readState(env) {
  try {
    const obj = await env.MIRROR.get(STATE_KEY);
    if (!obj) return { objects: {}, totalBytes: 0, runs: [] };
    const parsed = JSON.parse(await obj.text());
    return {
      objects: parsed.objects && typeof parsed.objects === 'object' ? parsed.objects : {},
      totalBytes: Number(parsed.totalBytes) || 0,
      runs: Array.isArray(parsed.runs) ? parsed.runs : [],
    };
  } catch (err) {
    return { objects: {}, totalBytes: 0, runs: [] };
  }
}

async function tick(env, now = new Date()) {
  const at = now.toISOString();
  const state = await readState(env);
  const report = { at, scanned: 0, copied: 0, skipped: 0, kept: 0, failed: [], totalBytes: state.totalBytes };

  let objects = [];
  try {
    objects = await listAll(env.SOURCE, '');
  } catch (err) {
    report.failed.push(`listing the source failed: ${String(err).slice(0, 200)}`);
    await saveState(env, state, report);
    return report;
  }

  const present = new Set();
  for (const obj of objects) {
    if (SKIP_PREFIXES.some((p) => obj.key.startsWith(p))) continue;
    if (!obj.size) continue;
    present.add(obj.key);
    report.scanned += 1;

    const known = state.objects[obj.key];
    // 18 Dec 2026: an object that comes back to the source must lose its missing mark, or a file deleted
    // and restored by hand would still be purged fifteen days after the deletion it recovered from.
    if (known && known.missingSince) known.missingSince = null;
    if (known && known.size === obj.size && known.etag === obj.etag) {
      report.skipped += 1;
      continue;
    }
    if (state.totalBytes + obj.size > MAX_MIRROR_BYTES) {
      report.failed.push(`${obj.key}: mirror budget of ${MAX_MIRROR_BYTES} bytes reached, not copied`);
      continue;
    }

    try {
      const body = await env.SOURCE.get(obj.key);
      if (!body) {
        report.failed.push(`${obj.key}: disappeared before it could be read`);
        continue;
      }
      const written = await env.MIRROR.put(`mirror/${obj.key}`, body.body, {
        httpMetadata: body.httpMetadata,
        customMetadata: { ...(body.customMetadata || {}), mirroredFrom: 'pharmandi-uploads', mirroredAt: at },
      });
      if (!written) {
        report.failed.push(`${obj.key}: the mirror write returned no object`);
        continue;
      }
      const previous = known ? known.size : 0;
      state.totalBytes = state.totalBytes - previous + obj.size;
      state.objects[obj.key] = { size: obj.size, etag: obj.etag, mirroredAt: at, missingSince: null };
      report.copied += 1;
    } catch (err) {
      report.failed.push(`${obj.key}: ${String(err).slice(0, 200)}`);
    }
  }

  // 18 Dec 2026: a listing that does not throw can still be wrong - a partial page, a hiccup that returns
  // an empty result, a truncated response. Trusting it would mark every object missing, and fifteen days of
  // that would delete the only remaining copy of files that still exist. When the source answers with far
  // fewer objects than the mirror already knows about, this run copies what it was given and touches
  // nothing else: no missingSince, no purge. Small mirrors are exempt so a real deletion is still recorded.
  const knownCount = Object.keys(state.objects).length;
  // The exemption for small mirrors is deliberate: below five objects a real deletion and a broken listing
  // look the same, and refusing to record deletions there would be its own bug.
  const suspectListing = knownCount >= 5 && present.size < knownCount / 2;
  if (suspectListing) {
    report.failed.push(`source listing returned ${present.size} object(s) but the mirror knows ${knownCount}: `
      + 'treated as an incomplete answer, nothing marked missing and nothing purged this run');
    report.suspectListing = { returned: present.size, known: knownCount };
  }

  // Objects that are gone from the source keep their mirror copy: that copy is the recovery - for the
  // retention window, and then it goes too, because the source's deletion is the user's decision.
  const retentionDays = Number(env.MISSING_RETENTION_DAYS || MISSING_RETENTION_DAYS);
  const retentionMs = retentionDays * 864e5;
  const purged = [];
  // 18 Dec 2026: the ratio guard exempts mirrors under five objects, because there a real deletion and a
  // broken listing look the same. This is the size-independent net under it: no single run may purge more
  // than a fifth of what the mirror knows (at least one), so even a wrong answer cannot empty the mirror in
  // one pass, and a genuine mass deletion still finishes over a few daily runs.
  const purgeCap = Math.max(1, Math.ceil(knownCount * 0.2));
  const deferred = [];
  for (const [key, entry] of Object.entries(state.objects)) {
    if (suspectListing) break;
    if (present.has(key)) continue;
    if (!entry.missingSince) {
      entry.missingSince = at;
      report.kept += 1;
      continue;
    }
    const gone = Date.parse(at) - Date.parse(entry.missingSince);
    if (Number.isFinite(gone) && gone >= retentionMs) {
      if (purged.length >= purgeCap) { deferred.push(key); continue; }
      // 18 Dec 2026: a listing is an opinion; the object itself is the fact. Before the only remaining copy
      // is deleted, ask the source directly whether that object is still there. Present: keep it and clear
      // the missing mark. Absent: the deletion is real, purge. Anything else - a head that throws, a binding
      // that cannot head at all - is inconclusive, and inconclusive means keep: this copy is the recovery,
      // and losing it to a failed check is worse than keeping it a day longer.
      let stillThere;
      try {
        stillThere = typeof env.SOURCE.head === 'function' ? await env.SOURCE.head(key) : undefined;
      } catch (err) {
        stillThere = undefined;
        report.failed.push(`${key}: source check failed before purge (${String(err).slice(0, 120)}), kept`);
      }
      if (stillThere) {
        entry.missingSince = null;
        report.restoredToSource = [...(report.restoredToSource || []), key];
        continue;
      }
      if (stillThere === undefined) {
        report.unverifiedBeforePurge = [...(report.unverifiedBeforePurge || []), key];
        continue;
      }
      await env.MIRROR.delete(`mirror/${key}`);
      state.totalBytes -= entry.size || 0;
      delete state.objects[key];
      purged.push(key);
    }
  }
  if (deferred.length) report.deferredPurge = deferred;
  if (purged.length) {
    report.purged = purged;
    console.log(`purged ${purged.length} object(s) missing from the source for more than ${retentionDays} days`);
  }

  report.totalBytes = state.totalBytes;
  await saveState(env, state, report);
  console.log(JSON.stringify(report));
  return report;
}

async function saveState(env, state, report) {
  const runs = [report, ...state.runs].slice(0, HISTORY);
  const payload = {
    updated_at: report.at,
    totalBytes: state.totalBytes,
    mirrored: Object.keys(state.objects).length,
    objects: state.objects,
    runs,
  };
  await env.MIRROR.put(STATE_KEY, JSON.stringify(payload), {
    httpMetadata: { contentType: 'application/json' },
  });
}

export default {
  async scheduled(controller, env, ctx) {
    // Returning the report is what lets the run be tested without deploying it.
    return await tick(env);
  },
  async fetch() {
    return new Response('not found', { status: 404 });
  },
};
