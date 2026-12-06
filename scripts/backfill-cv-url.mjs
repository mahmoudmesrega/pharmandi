// One-time backfill: copy cvUrl from cvs_private onto the matching cvs document.
//
// Why: the worker now decides whether a verified company may open a CV file by querying the
// cvs collection for cvUrl + status == approved. Records written before that change carry the
// file URL only in cvs_private, so a company could not download those files.
//
// Safe to run twice: it only writes a cvs document that has no cvUrl yet (or an empty one) and
// whose cvs_private document has a real worker URL. A second run finds nothing to do.
// A record with no file at all (cvUrl empty or absent in cvs_private) is skipped and counted,
// never given an invented URL.
//
// Run it as the admin: the token must belong to an account in admins/{uid}. Either
//   PM_ADMIN_TOKEN='<id token>' node scripts/backfill-cv-url.mjs --dry
// or paste the body of run() into the browser console on pharmandi.com while signed in as admin.
// --dry prints what it would do and writes nothing.

const PROJECT = 'pharmandi';
const BASE = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents`;
const WORKER = 'https://pharmandi-upload.pharmandi9.workers.dev/file/cv/';

export async function run(token, opts) {
  const dry = !!(opts && opts.dry);
  const H = { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' };
  const report = { scanned: 0, filled: 0, skippedNoFile: 0, skippedAlreadySet: 0, skippedForeignUrl: 0, failed: [] };

  let pageToken = '';
  do {
    const url = `${BASE}/cvs_private?pageSize=200${pageToken ? '&pageToken=' + encodeURIComponent(pageToken) : ''}`;
    const r = await fetch(url, { headers: H });
    if (!r.ok) throw new Error('cannot list cvs_private: HTTP ' + r.status);
    const j = await r.json();
    for (const d of j.documents || []) {
      report.scanned++;
      const id = d.name.split('/').pop();
      const privUrl = d.fields && d.fields.cvUrl && d.fields.cvUrl.stringValue;
      if (!privUrl) { report.skippedNoFile++; continue; }
      if (privUrl.indexOf(WORKER) !== 0) { report.skippedForeignUrl++; continue; }
      const cr = await fetch(`${BASE}/cvs/${id}`, { headers: H });
      if (cr.status === 404) { report.failed.push(id + ': no cvs document'); continue; }
      if (!cr.ok) { report.failed.push(id + ': cvs read HTTP ' + cr.status); continue; }
      const cj = await cr.json();
      const cur = cj.fields && cj.fields.cvUrl && cj.fields.cvUrl.stringValue;
      if (cur) { report.skippedAlreadySet++; continue; }
      if (dry) { report.filled++; continue; }
      const pr = await fetch(`${BASE}/cvs/${id}?updateMask.fieldPaths=cvUrl`, {
        method: 'PATCH', headers: H,
        body: JSON.stringify({ fields: { cvUrl: { stringValue: privUrl } } }),
      });
      if (pr.ok) report.filled++; else report.failed.push(id + ': write HTTP ' + pr.status);
    }
    pageToken = j.nextPageToken || '';
  } while (pageToken);
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const token = process.env.PM_ADMIN_TOKEN;
  if (!token) { console.error('Set PM_ADMIN_TOKEN to an admin ID token, or run run() in the browser console.'); process.exit(1); }
  const dry = process.argv.includes('--dry');
  run(token, { dry }).then((r) => console.log(JSON.stringify(r, null, 2))).catch((e) => { console.error(String(e)); process.exit(1); });
}
