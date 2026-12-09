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
- **R2 object storage** (uploaded CVs, photos, logos) has **no separate backup**. Versioning and a
  lifecycle rule are not configured. Losing a CV object is unrecoverable.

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
