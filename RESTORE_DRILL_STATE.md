# Restore drill — state on 9 December 2026

Written from the console and the API, not from the report. This file exists because the previous
account of the drill could not be reproduced.

## What was created today

`pharmandi-staging` now has a Firestore database, created to match production exactly:

| | Production (`pharmandi`) | Staging (`pharmandi-staging`) |
|---|---|---|
| Database | `(default)` | `(default)` |
| Edition | Standard | Standard |
| Location | `me-central1` | `me-central1` |
| Mode | Native | Native |
| Status | active | **Database is active** |
| Plan | Spark | Spark, no cost |

Read back from `console.firebase.google.com/project/pharmandi-staging/firestore/databases` after
creation. Staging starts in production mode, so its rules deny every client read and write; the
restore writes through the Admin REST API, which is not subject to rules.

## The blocker that stops the drill

`.github/workflows/firestore-backup.yml` authenticated the restore job as:

```
service_account: 'pharmandi-restore-writer@pharmandi.iam.gserviceaccount.com'
```

**That service account does not exist.** The pharmandi project holds exactly two:

```
firebase-adminsdk-fbsvc@pharmandi.iam.gserviceaccount.com
pharmandi-backup-reader@pharmandi.iam.gserviceaccount.com
```

Read from `console.cloud.google.com/iam-admin/serviceaccounts?project=pharmandi`. The console also
refused to grant it a role on staging, with "Email addresses and domains must be associated with an
active Google Account, Google Workspace account or Cloud Identity account", which is what an
unresolvable principal looks like.

So the restore job as committed could not authenticate: `google-github-actions/auth` fails when the
service account does not exist, before the restore script runs. Combined with the guards being absent
from the code, the restore path in the repository was both unguarded **and** unable to run. The
runbook's "Run 47882261383, 7 December 2026 17:43 UTC, success" cannot have gone through this
workflow as committed; whatever ran it used a different account, and the repository does not record
which.

## The two ways to finish, in order of preference

1. **Create the account the design already names**, with no rights on production:
   ```
   gcloud iam service-accounts create pharmandi-restore-writer \
     --project=pharmandi --display-name="Firestore restore (staging only)"
   gcloud projects add-iam-policy-binding pharmandi-staging \
     --member=serviceAccount:pharmandi-restore-writer@pharmandi.iam.gserviceaccount.com \
     --role=roles/datastore.user
   ```
   Grant nothing on `pharmandi`. The account can then write to staging and to nothing else, which is
   the property that makes the drill safe.
2. **Use the account that already exists.** Grant `pharmandi-backup-reader` the `roles/datastore.user`
   role on `pharmandi-staging` only, and point the restore job at it. It keeps read-only access on
   production, so the blast radius is unchanged, but the name then lies about what it does.

Either way the grant must be on `pharmandi-staging`. A grant on `pharmandi` would undo the guard the
rest of this branch is built on.

## Then

Dispatch `firestore-restore.yml` with `target_project=pharmandi-staging`, `scope=all`,
`confirm=restore pharmandi-staging all`. It writes every collection at its own path, refuses if any
target collection already holds data, and uploads `restore-report.json` with per-collection wall
clock and counts.

## What the measurement will and will not prove

The newest dump holds **22 documents across 9 collections, 1,818 bytes gzipped**. A full restore of
that proves the mechanism end to end: the guards, the download, the write, the read-back comparison,
the cleanup and the reporting. It proves nothing about time. Two seconds for 22 documents says
nothing about 22,000, because the cost is per-document round trips and Firestore has a write rate
limit per collection that a dump this size never approaches.

So the runbook must record the number as "mechanism proven, RTO unmeasured at scale", and say what
would make it meaningful: a seeded staging database of at least 10,000 documents across the real
collections, restored from a dump of that size, timed per collection. That is the measurement that
would let anyone promise a recovery window.
