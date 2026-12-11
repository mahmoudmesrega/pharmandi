// Checks on a Firestore dump: is it there, is it recent, and does it hold what the database holds?
//
// A backup nobody validated is a file. The three questions below are the whole test:
//   freshness  the newest object is younger than the RPO, so a stopped job is visible within a day;
//   shape      the dump is internally consistent (counts match the documents it carries);
//   coverage   every collection in the source is in the dump, and no collection is short.
//
// Pure functions only, so they are tested directly (tests/backup-checks.test.mjs) and the CLI in
// scripts/verify-backup.mjs is a thin reader around them.

export const DEFAULT_MAX_AGE_HOURS = 25;

export function newestObject(objects) {
  const list = Array.isArray(objects) ? objects.filter((o) => o && o.key) : [];
  if (!list.length) return null;
  return list.slice().sort((a, b) => String(b.key).localeCompare(String(a.key)))[0];
}

export function checkFreshness({ uploaded, now = new Date(), maxAgeHours = DEFAULT_MAX_AGE_HOURS }) {
  const at = new Date(uploaded);
  if (!uploaded || Number.isNaN(at.getTime())) {
    return { ok: false, ageHours: null, reason: 'the newest dump has no upload time, so its age cannot be established' };
  }
  const ageHours = (now.getTime() - at.getTime()) / 3600e3;
  if (ageHours > maxAgeHours) {
    return {
      ok: false,
      ageHours: Math.round(ageHours * 10) / 10,
      reason: `the newest dump is ${Math.round(ageHours * 10) / 10} h old, past the ${maxAgeHours} h limit: the backup job has stopped or is failing`,
    };
  }
  if (ageHours < -1) {
    return { ok: false, ageHours: Math.round(ageHours * 10) / 10, reason: 'the newest dump is dated in the future; the clock or the object is wrong' };
  }
  return { ok: true, ageHours: Math.round(ageHours * 10) / 10, reason: null };
}

export function summarize(dump) {
  const collections = Array.isArray(dump?.collections) ? dump.collections : [];
  const byPath = {};
  let documents = 0;
  for (const c of collections) {
    const path = String(c?.path ?? '');
    if (!path) continue;
    byPath[path] = Number.isInteger(c.count) ? c.count : (Array.isArray(c.documents) ? c.documents.length : 0);
    documents += byPath[path];
  }
  return { collections: Object.keys(byPath).length, documents, byPath, takenAt: dump?.takenAt ?? null, project: dump?.project ?? null };
}

// Coverage against the live database is only exact right after the dump. The backup job checks its own
// dump within seconds of writing it, so there any shortfall is a real defect and fails (strict). The
// watchdog runs hours later, when the database has grown: a collection that holds more now than the dump
// does is normal growth, not a bad backup, and failing on it teaches people to ignore the alert.
// So after STRICT_WITHIN_MINUTES a shortfall is a warning, unless it is gross: more than
// GROSS_FACTOR times what the dump holds plus GROSS_FLOOR documents, or a collection missing from the
// dump that holds more than GROSS_FLOOR documents now. Those still fail loudly. Truncation of a small
// collection after the fact cannot be told from growth by counts alone; the dump's own internal checks
// (claimed count vs documents carried) and the stored hash cover that case.
export const STRICT_WITHIN_MINUTES = 15;
export const GROSS_FACTOR = 2;
export const GROSS_FLOOR = 25;

// sourceCounts: { [collectionPath]: count } read from the live database.
// dumpAgeMinutes: minutes between the dump being taken and this check; null or unknown means strict.
export function compareToSource(summary, sourceCounts, { dumpAgeMinutes = null } = {}) {
  const failures = [];
  const warnings = [];
  const source = sourceCounts || {};
  const strict = !(typeof dumpAgeMinutes === 'number' && Number.isFinite(dumpAgeMinutes) && dumpAgeMinutes > STRICT_WITHIN_MINUTES);
  const grew = (path, why) => warnings.push(`collection "${path}" ${why}; the dump is ${Math.round(dumpAgeMinutes)} min old, so this is read as growth since the dump`);

  for (const [path, count] of Object.entries(source)) {
    if (!(path in summary.byPath)) {
      if (strict || count > GROSS_FLOOR) failures.push(`collection "${path}" holds ${count} document(s) in the source and is missing from the dump`);
      else grew(path, `holds ${count} document(s) in the source and is not in the dump`);
      continue;
    }
    const inDump = summary.byPath[path];
    if (inDump < count) {
      const msg = `collection "${path}" is short: ${inDump} in the dump, ${count} in the source`;
      if (strict || count > GROSS_FACTOR * inDump + GROSS_FLOOR) failures.push(msg);
      else grew(path, `holds ${count} in the source against ${inDump} in the dump`);
    } else if (inDump > count) warnings.push(`collection "${path}" holds more in the dump (${inDump}) than in the source (${count}): the source shrank after the dump was taken`);
  }

  for (const path of Object.keys(summary.byPath)) {
    if (!(path in source)) warnings.push(`collection "${path}" is in the dump and no longer in the source`);
  }

  return { ok: failures.length === 0, failures, warnings, strict };
}

// The uploader sends the sha256 of the bytes it wrote, and the receiver stores it and hands it back on
// read. Comparing the two is what turns a recorded hash into a check: it catches a dump that changed
// after it was written, and a download that was corrupted on the way.
export function compareStoredHash({ name, computed, stored }) {
  if (!stored) {
    return {
      ok: true,
      failures: [],
      warnings: [
        `the receiver recorded no hash for ${name}, so its bytes were not compared against a recorded value`,
      ],
    };
  }
  if (String(stored).toLowerCase() !== String(computed).toLowerCase()) {
    return {
      ok: false,
      warnings: [],
      failures: [
        `the bytes of ${name} hash to ${computed}, but the receiver recorded ${stored}: the object changed after it was written, or the download was corrupted`,
      ],
    };
  }
  return { ok: true, failures: [], warnings: [] };
}

export function assess({ objects, dump, sourceCounts, now = new Date(), maxAgeHours = DEFAULT_MAX_AGE_HOURS }) {
  const newest = newestObject(objects);
  if (!newest) {
    return {
      ok: false,
      newest: null,
      failures: ['the backup bucket holds no dump at all'],
      warnings: [],
    };
  }

  const freshness = checkFreshness({ uploaded: newest.uploaded, now, maxAgeHours });
  const summary = summarize(dump);
  const failures = [];
  const warnings = [];

  if (!freshness.ok) failures.push(freshness.reason);
  if (!summary.collections) failures.push('the dump lists no collections');
  if (summary.documents === 0) failures.push('the dump contains no documents');

  // Internal consistency: a count that disagrees with the documents carried means a truncated write.
  for (const c of Array.isArray(dump?.collections) ? dump.collections : []) {
    if (Number.isInteger(c?.count) && Array.isArray(c.documents) && c.documents.length !== c.count) {
      failures.push(`collection "${c.path}" claims ${c.count} documents and carries ${c.documents.length}`);
    }
  }

  const taken = new Date(summary.takenAt || '');
  const dumpAgeMinutes = Number.isNaN(taken.getTime()) ? null : (now.getTime() - taken.getTime()) / 60000;
  const coverage = compareToSource(summary, sourceCounts, { dumpAgeMinutes });
  failures.push(...coverage.failures);
  warnings.push(...coverage.warnings);

  return {
    ok: failures.length === 0,
    newest,
    freshness,
    summary,
    coverage,
    failures,
    warnings,
  };
}
