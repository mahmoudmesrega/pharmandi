# Restore drill, 9 December 2026: what happened

This file was first written before the drill ran, so it recorded a blocker. It now records the
drill itself, from the run, the artifact and the console. Where the earlier version was wrong, the
correction is kept rather than deleted.

**Status: the drill ran and passed. Mechanism proven, RTO still unmeasured at scale.**

## The staging target

`pharmandi-staging` is a separate Google Cloud project, not a named database inside `pharmandi`.
That matters for the IAM story: the restore writer holds a role on that project and nothing on the
production project.

| | Production (`pharmandi`) | Staging (`pharmandi-staging`) |
|---|---|---|
| Database | `(default)` | `(default)` |
| Edition | Standard | Standard |
| Location | `me-central1` | `me-central1` |
| Mode | Native | Native |
| Plan | Spark | Spark, no cost |

Staging's database was created on 9 December 2026 at 11:10:01 UTC+2. It runs in production mode, so
its rules deny every client read and write; the restore writes through the Admin REST API, which
rules do not govern.

## What had to be fixed before the drill could run

The first version of this file recorded that the restore job authenticated as
`pharmandi-restore-writer@pharmandi.iam.gserviceaccount.com`, a service account that did not exist.
That was correct at the time: the project held only `firebase-adminsdk-fbsvc` and
`pharmandi-backup-reader`, and the console refused to grant a role to an unresolvable principal.

Three things were done to close it:

1. Created `pharmandi-restore-writer@pharmandi.iam.gserviceaccount.com` in the `pharmandi` project
   with no project-level role.
2. Granted it `roles/datastore.user` on the `pharmandi-staging` project only, and nothing on
   `pharmandi`. Read back from the staging IAM table, not from the create dialog.
3. Bound the repository to it: `principalSet://iam.googleapis.com/projects/375769849911/locations/global/workloadIdentityPools/github/attribute.repository/mahmoudmesrega/pharmandi`
   was granted `roles/iam.workloadIdentityUser` on the service account. The workload identity pool
   `github` and provider `pharmandi` already existed, with the provider condition
   `assertion.repository == 'mahmoudmesrega/pharmandi'`.

## The drill, as it ran

| | |
|---|---|
| Run | [48388176580](https://github.com/mahmoudmesrega/pharmandi/actions/runs/48388176580) |
| Trigger | `workflow_dispatch`, from `main` at `db4a69b` |
| Guard job | success (production refused, confirmation matched, before any credential existed) |
| Restore job | success, 35s wall clock for the job |
| Inputs | `target_project=pharmandi-staging`, `scope=all`, `confirm=restore pharmandi-staging all` |
| Source dump | `firestore/firestore-2026-12-09T12-53-33-567Z.json.gz` |
| Dump sha256 | `6a62518c4981689a2902a5b9cc03bfa95d1dddb8106a3fe02b3901395e045137` |
| Dump size | 2,203 bytes gzipped, taken at 2026-12-09T12:53:33.567Z |
| Script wall clock | 24.096s (19:38:23.382Z to 19:38:47.478Z) |
| Documents | 32 of 32 written, 32 matched, 0 mismatches |
| Verify mode | `fields` |

Per collection, from `restore-report.json`:

| Collection | Documents | Matched | Mismatches | Elapsed |
|---|---|---|---|---|
| `adCounters` | 3 | 3 | 0 | 3,990 ms |
| `admins` | 1 | 1 | 0 | 557 ms |
| `applications` | 1 | 1 | 0 | 1,524 ms |
| `audit` | 2 | 2 | 0 | 983 ms |
| `counters` | 8 | 8 | 0 | 3,789 ms |
| `cv_stats` | 7 | 7 | 0 | 3,197 ms |
| `cvs` | 1 | 1 | 0 | 461 ms |
| `cvs_private` | 1 | 1 | 0 | 424 ms |
| `stats` | 6 | 6 | 0 | 2,772 ms |
| `users` | 2 | 2 | 0 | 884 ms |

The artifact `restore-report-pharmandi-staging-all` is attached to the run and kept for 90 days. It
holds counts, hashes and timings, not documents, so it is safe to keep.

This is the first time the restore path has been exercised end to end with the guards in place, the
service account that the design names, and a target that is not production. The auth path is now
proven rather than assumed: `google-github-actions/auth` exchanged a token for the repository through
the workload identity provider, the service account's single grant was enough to write, and nothing
else was reachable.

## The copy was deleted afterwards

Staging held a full copy of production, including `cvs` and `cvs_private`, which are real candidates'
CV documents. Leaving a second, unwatched copy of other people's CVs is a privacy problem, so the
data was removed once the counts had been recorded.

Before, read from the staging data panel: `adCounters` 3, `admins` 1, `applications` 1, `audit` 2,
`counters` 8, `cv_stats` 7, `cvs` 1, `cvs_private` 1, `stats` 6, `users` 2. Ten collections, 32
documents.

Deleted, one collection at a time through Firestore Studio (Collection actions, Delete collection,
type the collection ID to confirm): the ten collections above.

After, from a fresh load of the staging data panel: zero collections. The `(default)` database itself
is untouched and still active, so the next drill starts from the same empty target.

The deletion was done through the console rather than `firebase firestore:delete`, because no
credential in this session could call the API. Ten separate confirmed actions is slower than one
command, and it cannot delete the wrong collection.

## What this proves, and what it does not

It proves the mechanism: guards, credential exchange, download, write, read-back comparison, report.
It proves the target scoping: the same code refuses `pharmandi` before a credential exists.

It does not prove a recovery time. 32 documents across ten collections in 24 seconds says nothing
about 32,000, because the cost is per-document round trips and Firestore has a per-collection write
rate that a dump this size never approaches. Record the result as "mechanism proven, RTO unmeasured
at scale". What would make a measurement meaningful: a seeded staging database of at least 10,000
documents across the real collections, dumped at that size and restored with per-collection timings.

## Correction: what the 7 December drill actually did

The earlier version of this file said the 7 December run "cannot have gone through this workflow as
committed". The record shows otherwise, and the accurate account is this:

- Run 47881753989 (2026-12-07T17:41:16Z) ran the `restore` job and failed.
- Run 47882261383 (2026-12-07T17:43:52Z) ran the `restore` job and succeeded, 14 seconds later.
- Both used the restore job that was then in `firestore-backup.yml`, which set
  `FIREBASE_PROJECT: pharmandi` as a literal, and `scripts/restore-firestore.mjs` at that commit
  defaults the project to `pharmandi` as well.

So those runs targeted **production**, writing the chosen collection under a scratch collection named
`_restore_<stamp>`, reading it back to compare, then deleting the scratch copy. Read-only
`listCollectionIds` on `projects/pharmandi/databases/(default)` on 9 December returned eight
collections and no `_restore_*` collection, so nothing was left behind. What cannot be established
from the record is which collection those runs restored, because dispatch inputs are not exposed for
older runs and the job log is the only place that would say.

The risk that mattered was never that the drill corrupted data. It was that the only restore path in
production wrote into production, with no guard, one dropdown away, and that a failed run could leave
a scratch collection behind. `firestore-restore.yml` exists to replace it.

## Operational cautions

- **The Grant access dialog on a service account pre-fills `Service Account Admin`.** Anyone who adds
  a principal and clicks Save without changing the role grants administration of that service account.
  The role wanted for a workload identity binding is `Workload Identity User`.
- **The workload identity binding is repository-scoped, not branch-scoped.** Any workflow run in
  `mahmoudmesrega/pharmandi` can impersonate `pharmandi-restore-writer`, which can write to
  `pharmandi-staging` and nothing else. That is the normal shape for `google-github-actions/auth`, and
  it is worth stating so nobody assumes the binding is limited to `main`.
