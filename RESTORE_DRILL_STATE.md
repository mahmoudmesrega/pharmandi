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

## 10 December 2026: two more restores, and what they correct

Two restores ran on 10 December, both into `pharmandi-staging` from objects the backup workflow itself
wrote. Both are in the run log, and both were checked against the log rather than remembered.

**Restore A.** Run [48503539570](https://github.com/mahmoudmesrega/pharmandi/actions/runs/48503539570),
started 2026-12-10T08:19:36Z, `scope=all`, source
`firestore/firestore-2026-12-09T12-53-33-567Z.json.gz`, 2,203 bytes, sha256
`6a62518c4981689a2902a5b9cc03bfa95d1dddb8106a3fe02b3901395e045137`. Ten collections, 32 documents
written, 32 matched, 0 mismatches, script elapsed 16,522 ms. This repeats the 9 December drill from the
same object and gets the same counts.

**Restore B.** Thirteen runs, one collection each, 2026-12-10T11:36:20Z to 11:36:40Z: 48537074322,
48537077768, 48537080901, 48537084259, 48537087987, 48537092130, 48537095663, 48537099294,
48537102598, 48537105841, 48537109469, 48537113402, 48537117686. Source
`firestore/firestore-2026-12-10T10-39-36-922Z.json.gz`, 4,874 bytes, sha256
`194de7a1b8616c5aef52534d2537819cdb584ae6d0a36dff27c0ef20a79e9220`. Per collection: `adCounters` 9,
`admins` 1, `ads` 6, `applications` 1, `audit` 14, `counters` 17, `cv_stats` 7, `cv_stats_private` 2,
`cvs` 3, `cvs_private` 3, `stats` 7, `users` 3, `accounts` 1. Total 74 documents written, 74 matched,
0 mismatches. Collection by collection because `scope=all` refuses a non-empty target; each run wrote
to a scratch path `_restore_<stamp>` and the log records "scratch removed: 1 document(s); documents
left: 0".

**Correction to an earlier figure.** An earlier report gave "13 collections, 74 documents" as the
result of restoring the 10:39Z dump, which is right, and also described a 12-collection, 73-document
restore as if it belonged to that same dump. It did not: the 10:37 to 10:40Z burst restored the
08:32Z dump, which was missing `accounts`, as 12 collections and 73 documents, then took `accounts`,
1 document, from the newer dump. Two dumps, one number. Restore B above is the clean single-dump run.

**What is still not proved.** The site reading from the restored data. Staging runs production-mode
rules that deny every client, and no deployed site points at `pharmandi-staging`, so a second
application instance is a separate piece of work that needs the owner's word.

## Standing rule: a drill deletes its copy the same day

Staging held a copy of production data for two days after the 9 December drill before it was deleted,
and held another copy overnight on 10 December. `cvs` and `cvs_private` are real candidates' records,
so a copy left behind is a privacy problem, not a convenience. Restoring takes sixteen seconds, so
there is nothing to preserve: every drill deletes its copy the same day, and the counts are recorded
here and in the run artifact before it goes.

## The 10 December copy was deleted on 11 December, and the count was wrong

Deleted on 11 December 2026, 05:57 to 05:59Z (07:57 to 07:59 EET), through the Firebase console for
`pharmandi-staging`: Firestore Database, each collection's action menu, Delete collection, collection ID
typed to confirm. Ten collections, one confirmed action each. Read back after a reload of the data
panel: no collections at all, "Your database is ready to go. Just add data.", and the `(default)`
database itself still active in `me-central1` on the Spark plan. Nothing in the `pharmandi` project was
touched.

**Correction to the count.** This file said the copy was 74 documents across thirteen collections, and
that was wrong. Fourteen minutes before deleting, the data panel listed ten collections: `adCounters`,
`admins`, `applications`, `audit`, `counters`, `cv_stats`, `cvs`, `cvs_private`, `stats`, `users`, which
are exactly the ten that Restore A wrote in place. Restore B's thirteen runs wrote each collection into a
scratch path `_restore_<stamp>` and the log records "scratch removed: 1 document(s); documents left: 0",
so Restore B left nothing behind. The 74-document figure was the amount Restore B *moved through*
staging, not what stayed in it. What stayed, and what was deleted on 11 December, was Restore A's copy:
32 documents, in the per-collection counts Restore A recorded (`adCounters` 3, `admins` 1,
`applications` 1, `audit` 2, `counters` 8, `cv_stats` 7, `cvs` 1, `cvs_private` 1, `stats` 6, `users` 2).
`ads`, `cv_stats_private` and `accounts` were never left in staging at all.

The lesson for the next drill is worth more than the count: a run that writes to a scratch path and
deletes it afterwards leaves the target as it found it, so "we restored 74 documents into staging" and
"staging holds 74 documents" are different claims. Check the target, not the run report.

## Dump firestore-2026-12-10T15-26-53-614Z.json.gz is the only copy of the QA rows

The 15:26Z dump (16 collections, 101 documents, sha256
`4a50c45f7c8120a2c685a813a92b080d02ae0f04d86452df31ca174e9988f4d8`) holds `requests`, `applications`,
`ads`, `cvs` and `cvs_private` rows that were emptied from production on purpose on 10-11 December
(admin-panel removals, then the audit's cleanup of QA rows and seven QA sign-up documents). That dump is
now the only place those rows still exist. Keep it until the owner says the QA data can go. The
watchdog's warnings that these collections are "in the dump and no longer in the source" are this
cleanup, not a failure.

## PH-12, 12 December 2026: a third restore, from a real scheduled dump, with an independent read

`pharmandi-staging` is a separate Firebase project and it works as the staging target. This drill is the
one that answers PH-12 directly: a dump produced by the scheduled backup, restored into staging, counted,
read back by something other than the script that wrote it, then deleted the same day.

| | |
|---|---|
| Run | [48999876477](https://github.com/mahmoudmesrega/pharmandi/actions/runs/48999876477) |
| Trigger | `workflow_dispatch`, from `main`, 2026-12-12T16:49:12Z |
| Guard job | success (production refused before any credential existed) |
| Restore job | success |
| Inputs | `target_project=pharmandi-staging`, `scope=all`, `confirm=restore pharmandi-staging all` |
| Source dump | `firestore/firestore-2026-12-12T15-39-46-460Z.json.gz`, written by scheduled run 48992742455 |
| Dump sha256 | `c93ca3135d2ab98c841d8577de0429d02fb9a41dbde115e521c213bf1538adf2` |
| Documents | 88 of 88 written, 88 matched, 0 mismatches |
| Script elapsed | 39,422 ms |
| Pre-flight | every target collection was empty |

Per collection:

| Collection | Documents | Matched | Mismatches | Elapsed |
|---|---|---|---|---|
| `adCounters` | 9 | 9 | 0 | 4,173 ms |
| `admins` | 2 | 2 | 0 | 725 ms |
| `audit` | 42 | 42 | 0 | 16,005 ms |
| `counters` | 15 | 15 | 0 | 7,066 ms |
| `cv_stats` | 8 | 8 | 0 | 2,864 ms |
| `cv_stats_private` | 3 | 3 | 0 | 1,065 ms |
| `stats` | 7 | 7 | 0 | 2,518 ms |
| `users` | 2 | 2 | 0 | 723 ms |

That is 0.36 to 0.47 s per document, the same band as the 10 December drill (0.45 to 0.65), on a larger
sample. 88 documents in 39 s still says nothing measured about 88,000: the cost is per-document round
trips, so the extrapolation stays an extrapolation.

**The independent read.** After the restore, the Firebase console for `pharmandi-staging` was opened and
read by hand, which is a reader that is not the restore script: it listed exactly the eight collections
above and no others, and opening `admins` showed its two documents with a readable `email` field, not
just keys. So the data is present, complete at the collection level, and readable.

**What it still does not prove.** An application reading from staging. `pharmandi-staging` runs
production-mode rules that deny every client, and no deployed site points at it. Turning that on needs
the Firebase Rules API on the staging project, which needs a credential with `firebaserules` permission;
the restore identity holds `roles/datastore.user` on staging and nothing else, so that step is genuinely
the owner's account, not ours. The `firebase.json`/site work to point a build at staging is ours and
would take a staging Pages project, but it is pointless until the rules allow a read.

**Deleted the same day**, per the standing rule. All eight collections removed through the console at
06:50 to 06:51Z on 12 December, one confirmed action each, then the data panel reloaded: no collections,
"Your database is ready to go. Just add data.", `(default)` still active in `me-central1`. Production was
never opened.
