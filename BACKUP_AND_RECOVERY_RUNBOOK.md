# Pharmandi — backup and recovery runbook

## What exists

- **Nightly Firestore dump** at 01:23 UTC: `.github/workflows/firestore-backup.yml` reads every
  collection and subcollection with a read-only service account (keyless, GitHub OIDC), gzips one
  JSON file, and PUTs it to the private R2 bucket through `pharmandi-backup-receiver`.
- **Hourly heal**: the `pharmandi-backup-cron` Worker runs at minute 17 and re-runs the backup if the
  night was skipped. Its source is **not** in the repository (NEW-3).
- **Retention**: 30 days, pruned by the receiver on every successful PUT.
- **Integrity**: the receiver stores the client's `x-content-sha256` in object metadata; the restore
  script compares a field-level fingerprint of every restored document with the dump.
- **Failure visibility**: a failed nightly run opens a GitHub issue (proven against a real failure on
  7 December). Nobody is emailed; an issue is only seen if the repository is watched.
- **R2 object storage** (uploaded CVs, photos, logos): versioning is not available on this account,
  so there are two copy paths instead — the uploads mirror (03:17 UTC) and the CV snapshot
  (01:37 UTC). Both are described under "The R2 copy path, 19 December 2026" at the end of this file.
  Neither has been used to restore anything yet.

## RPO and RTO — honest numbers

| Claim | Value | Status |
|---|---|---|
| RPO, Firestore | up to 24 h (hourly heal reduces the gap when the nightly run is skipped, not when it succeeds) | measured by design, not tested |
| RPO, R2 objects | none | no backup exists |
| RTO, one collection | about 2 minutes for 6 documents (measured in the only drill that ran) | proven for that size only |
| RTO, whole database | unmeasured | **not proven** |

Do not describe this system as disaster-recovery ready. It has a working backup and one small
restore drill.

## The drill that ran

Run 47882261383, 7 December 2026 17:43 UTC, success. Restored the `stats` collection (6 documents)
into `_restore_2026-12-07T17-44-01-727Z` **inside the production project**, compared all 6, matched
6/6, deleted the scratch collection. No live document was touched. It proves the script works and
that a restore of a small collection is fast. It does not prove a full restore, and it ran with a
writer account against production.

## What this branch changes

`scripts/restore-firestore.mjs` and the workflow now refuse to run against production at all:

- `TARGET_PROJECT` is required and `pharmandi` is rejected;
- `CONFIRM_RESTORE` must equal `restore <project> <collection>` exactly;
- `SCRATCH` must match `_restore_…` and must differ from the source collection, which closes the
  `SCRATCH=ads` path that would have written into and then deleted live documents;
- the workflow repeats the same three checks before it authenticates, so a stray dispatch fails
  before a token is minted.

Consequence, stated plainly: **until a staging Firebase project exists, the restore job fails by
design.** That is the honest state — a restore that has not been proven should not be presented as
one that has.

## To finish the job (owner)

1. Create a staging Firebase project (`pharmandi-staging`), Spark plan.
2. Grant `pharmandi-restore-writer` the Firestore writer role on it only.
3. Run the workflow with `mode=restore`, `target_project=pharmandi-staging`, `collection=ads`, and
   `confirm=restore pharmandi-staging ads`.
4. Repeat for `cvs`, `cvs_private`, `applications`, `users`, `counters`. Record wall-clock time per
   collection; that is the RTO.
5. Add R2 versioning plus a lifecycle rule on the uploads bucket, and a monthly copy of the bucket
   listing. Without it, uploaded files have no recovery path.

## Corrections, 9 December 2026

Three things above were wrong or missing. Read these before acting on anything in this file.

1. **The restore service account does not exist.** The workflow authenticated as
   `pharmandi-restore-writer@pharmandi.iam.gserviceaccount.com`, and the pharmandi project holds only
   `firebase-adminsdk-fbsvc` and `pharmandi-backup-reader`. A job cannot mint a token for a service
   account that is not there, so the restore path could not authenticate at all, guards or no guards.
   The 7 December drill therefore cannot have run through this workflow as committed. See
   RESTORE_DRILL_STATE.md for the evidence and the two ways to fix it, both of which grant write on
   `pharmandi-staging` only.

2. **Do not remove the `mode` input from `firestore-backup.yml`.** The `pharmandi-backup-cron` Worker
   heals a skipped night by dispatching that workflow with `inputs: { mode: "backup" }`. GitHub
   rejects a dispatch that sends an input the workflow does not declare, so removing or renaming it
   stops the healing path with a 422 that appears only in the Worker's log. The watchdog job is
   selected with `mode=verify`.

3. **"RTO, one collection: about 2 minutes for 6 documents" is not an RTO.** The newest dump is 22
   documents across 9 collections. A restore of that size proves the mechanism, not a recovery time:
   the cost is per-document round trips, and a dump this small never approaches Firestore's write
   rate. Record the drill result as "mechanism proven, RTO unmeasured at scale", and make the
   measurement meaningful with a seeded staging database of at least 10,000 documents across the real
   collections, restored and timed per collection.

## The drill result, 9 December 2026

This supersedes item 1 of the corrections above, which was true when it was written and is not true
now. The restore service account exists, the workload identity binding exists, and the restore has
been run end to end against staging.

- Run 48388176580 on `main` at `db4a69b`: guard job success, restore job success, 35s for the job.
- Inputs: `target_project=pharmandi-staging`, `scope=all`, `confirm=restore pharmandi-staging all`.
- Source: `firestore-2026-12-09T12-53-33-567Z.json.gz`, 2,203 bytes, sha256 `6a62518c...`.
- Result: 10 collections, 32 of 32 documents written, 32 matched, 0 mismatches, 24.096s of script
  wall clock, per-collection timings in the artifact `restore-report-pharmandi-staging-all`, kept on
  the run for 90 days.

So the credential exchange, the guards, the write, the read-back and the report are all proven. The
recovery time is not: 32 documents is a mechanism test, not a capacity test. Keep recording it as
"mechanism proven, RTO unmeasured at scale" until someone seeds staging with at least 10,000 documents
and times a restore of that.

The staging copy was deleted after the counts were recorded, because it held real candidates' CV
documents in `cvs` and `cvs_private`. Staging is empty again: ten collections before, none after, with
the `(default)` database left in place. A drill that leaves production data sitting in a second
database is a privacy incident waiting for a quiet week.

Also corrected: the 7 December runs (47881753989 failed, 47882261383 succeeded) did run the restore
job of that day, and that job hardcoded `FIREBASE_PROJECT: pharmandi`, so they targeted production.
They wrote a scratch `_restore_<stamp>` collection, compared it, and deleted it; production has no
`_restore_*` collection today. The point of `firestore-restore.yml` is that no restore can be aimed at
production again.

## Two cautions when granting the restore identity

1. **The Grant access dialog on a service account pre-fills `Service Account Admin`.** Add the
   principal, then change the role before saving. The role a workload identity binding needs is
   `Workload Identity User`. Saving the default grants administration of the service account itself.
2. **The workload identity binding is repository-scoped, not branch-scoped.** It is granted to the
   `principalSet` for `attribute.repository/mahmoudmesrega/pharmandi`, so any workflow run in that
   repository can impersonate `pharmandi-restore-writer`. That account can write to
   `pharmandi-staging` and nothing else, which is what keeps the blast radius small. Do not add a
   production grant to it to "make a drill easier".

## The healing path fired in production, 11 December 2026

The backup cron Worker had never dispatched a backup before this. Every dump in the bucket until today
was either a manual dispatch or one of GitHub's late scheduled runs, so the Worker's token, its dispatch
call and the workflow's `mode` input were all untested in production.

At 15:17:12.997Z the deployed Worker (version 7, the 23-hour rule) recorded `action: "dispatch"`,
`note: "dispatched run 48811792518"`, against a newest dump 23.8 h old. The tick before it, 14:17Z, was
`skip-fresh` at 22.8 h, so the boundary is exact rather than approximate.

Run [48811792518](https://github.com/mahmoudmesrega/pharmandi/actions/runs/48811792518), event
`workflow_dispatch`, completed success:

- dump `firestore-2026-12-11T15-17-29-056Z.json.gz`, 5,309 bytes
- 8 collections, 87 documents, taken 2026-12-11T15:17:29.056Z
- sha256 `8a75e2ec1b2a2bd47fdd27363d6fa865c559a5e4ddf9106ab6fbcf096f3a3eeb`
- the verify step then downloaded that object back from the bucket and reported `backup check: OK`, so
  the dump is present and readable, not only written.

What this proves: the Worker's `GITHUB_TOKEN` can dispatch (no 403, no 422), the workflow accepts
`inputs: { mode: "backup" }`, a dispatch produces a dump, and the verifier reads that dump back.

What it does not prove:

- that the backup lands at a fixed hour every night. Version 7 dispatches at 23.0 hours of age, which
  walks an hour earlier every day (16:17Z, then 15:17Z, and so on). Version 8 keys off the UTC date and
  dispatches once a day at the 02:17Z tick; it is written and tested and NOT deployed.
- that anyone is told when it fails. No alert transport is configured, so a failed dispatch is recorded
  as `alert: "no transport"` in `cron/last-check.json` and reaches nobody.

The same run also showed H6-1 in the live path: the verifier logged `the receiver recorded no hash for
firestore-2026-12-11T15-17-29-056Z.json.gz, so its bytes were not compared against a recorded value`.
The deployed receiver does not store a hash; the branch that adds one is waiting on the owner.

## The two days after the dispatch proof: covered, but still not nightly

11 December, after the dispatch:

- 16:29:38Z, event `schedule`, success. This is GitHub's 01:23Z slot delivered 15.1 h late. Dump
  `firestore-2026-12-11T16-29-49-825Z.json.gz`, 5,367 bytes, 8 collections, 87 documents, sha256
  `7df465fa0d747f54c0ecff5e21dd32895e12afec4e9952a00c95ceead539ef1c`.
- 21:21:31Z, event `schedule`, success. This is the 04:41Z watchdog slot delivered 16.7 h late. Its
  check passed with no failures, which is the growth tolerance merged the same morning doing its job:
  the same check failed on 10 December for collections that had merely grown.

12 December:

- At the 15:17:12Z tick the Worker saw that 16:29Z dump at 22.8 h, below its 23-hour threshold, so it
  did not dispatch. Correct by its own rule, and it means the Worker cannot be the thing that makes the
  backup nightly while GitHub's late runs keep resetting the clock.
- 15:39:33Z, event `schedule`, success. GitHub's 01:23Z slot delivered 14.3 h late. Dump
  `firestore-2026-12-12T15-39-46-460Z.json.gz`, 5,451 bytes, 8 collections, 88 documents, sha256
  `c93ca3135d2ab98c841d8577de0429d02fb9a41dbde115e521c213bf1538adf2`. The verifier read it back and
  reported `backup check: OK`.

So both days are covered, and the honest reading of the four dumps in four days is that their times are
15:17Z, 16:29Z, 15:39Z: the backup now lands somewhere in the mid-afternoon UTC, driven by whichever
trigger happens to fire first, and GitHub's contribution is 14 to 17 hours late every time. That is a
daily backup, not a nightly one, and no amount of watching will change it while version 7's 23-hour rule
is the Worker's only clock. Version 8, one dispatch per UTC day at the 02:17Z slot, is written, tested
(46 checks) and undeployed.

Both days also repeated the H6-1 symptom in the run log: `the receiver recorded no hash for <dump>, so
its bytes were not compared against a recorded value`. Until the receiver stores a hash, a good dump and
a corrupted one look the same to the verifier.

## The R2 copy path, 19 December 2026

Two Workers copy objects out of `pharmandi-uploads` into the private `pharmandi-backups` bucket. Both
are daily, both are verified below from the bucket itself rather than from their source code.

**The uploads mirror** (`pharmandi-uploads-mirror`, cron `17 3 * * *` = 03:17 UTC). Copies every
uploaded object to `mirror/<key>`, skipping `usage/` and `quota/`. When a source object disappears it
records `missingSince` and deletes the mirror copy fifteen days later. Deployed 18 December (the audit
log records "Configured 1 schedules on script pharmandi-uploads-mirror" at 20:11:05Z) and running:
`mirror/state.json` was rewritten by the cron at `2026-12-19T03:17:58Z` with 9 objects and 573,638
bytes mirrored, all under `photo/`.

**The CV snapshot** (`pharmandi-cv-backup`, cron `37 1 * * *` = 01:37 UTC). Copies every object under
`cv/` to `cv-snapshots/<YYYY-MM-DD>/<uid>/<uuid>.<ext>` and prunes whole days past `RETENTION_DAYS`,
which was set to 15 on 18 December. The upload path is `cv/<uid>/<uuid>.<ext>` (`pharmandi-upload`,
line 414), so a restore means putting the bytes back at that key: the file link a company holds is
the key, not a copy of the file.

**What a candidate's CV goes through.** It lands in `pharmandi-uploads/cv/<uid>/<uuid>.<ext>` at the
moment of upload; the next 01:37 run copies it into `cv-snapshots/<that day>/`, and the next 03:17 run
copies it into `mirror/cv/`. Both runs are daily, so a CV uploaded at any hour is unprotected by
either for up to about 24 hours. If the candidate deletes it, the uploads copy goes at once, the
mirror keeps its copy until fifteen days after it noticed the deletion (noticed at the next 03:17
run), and the dated snapshots keep their copies until their day is fifteen days old. The CV is
therefore recoverable for at least fifteen days after deletion, and the record of the submission
itself (the `cvs` collection) is in the nightly Firestore dump.

**The defect this exposed, and the fix that is parked.** On 19 December the CV snapshot's marker
(`cv-snapshots/_marker.json`) had not moved since `2026-12-09T20:08:14Z`, which read as a dead job.
It was not dead: twelve cron invocations in thirty days, no exceptions, no 5xx. It had nothing to
copy — the uploads bucket holds no `cv/` prefix yet — and `lastRun` was written as the newest upload
it had copied, so an idle run left the marker where it was. A healthy idle job and a stopped job
wrote the same file, and nothing checked the file either way.

The fix is written, tested and **not deployed**: branch `fix/cv-backup-marker-heartbeat`, commit
`6890b26`, `workers/pharmandi-cv-backup/` (the source was not in the repository before this). It
writes `lastRun` on every run with `seen`/`fresh`/`copied`/`removed`/`capped` counts, keeps the
incremental position in a separate `watermark`, stops a capped run from advancing the watermark, and
adds a second cron at 05:23 UTC that fails its own invocation, after alerting, when the marker is
older than 26 hours. 45 checks green (`node test/worker.test.mjs`). Deploying it needs the owner's
word: it adds a cron trigger and replaces the script.
