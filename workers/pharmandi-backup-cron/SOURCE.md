# pharmandi-backup-cron — provenance

This Worker was running in production with no source in the repository (NEW-3). It is now versioned.

## What it is

A scheduled Worker that runs at minute 17 of every hour (`17 * * * *`) and keeps the nightly backup
from being skipped:

1. lists `firestore/` in the `pharmandi-backups` bucket and finds the newest object;
2. if it is younger than 25 hours, it does nothing (`skip-fresh`);
3. otherwise it asks GitHub whether a run of `firestore-backup.yml` is queued or in progress, and if
   one is, it does nothing (`skip-running`);
4. otherwise it dispatches `firestore-backup.yml` on `main` with `inputs: { mode: "backup" }`;
5. it appends the result to `cron/last-check.json` in the same bucket, keeping the last 24 checks.

It answers any `fetch` with 404. It is not the backup receiver: that is `pharmandi-backup`, which
only has a `fetch` handler. The two are separate deployments with separate code.

## How `worker.js` was obtained, and why it is a bundle

`worker.js` is the deployed artifact, exported from the Cloudflare API on 9 December 2026:

```
GET /accounts/<account>/workers/services/pharmandi-backup-cron/environments/production/content
```

It is the esbuild output that `wrangler deploy` produced (`__name` helpers, a `//# sourceMappingURL`
footer), not hand-written source. It is committed unchanged so that what is in the repository is
exactly what is running, which is the point of versioning it at all. De-minifying it by hand would
produce a file that no longer matches the deployment and could not be proven equivalent.

- sha256 `1d59db5bd13094cb01b8fb56a7e7d3a07c8eac24ed9357e9338cc0f1ae0fad18`
- 4,249 bytes
- deployed version 6, created `2026-12-09T07:20:32Z`, `last_deployed_from: wrangler`
- cron trigger `17 * * * *`, created `2026-12-09T05:36:55Z`

To confirm a redeploy from this directory reproduces the deployment, compare the uploaded version's
`etag` (`1ba6289541b14c00633aeb524c404ff9b0ef0749ced93570627afa98a2580cfd`) before and after.

## Deploying

```
cd workers/pharmandi-backup-cron
wrangler deploy            # needs the account's Workers permission
wrangler secret put GITHUB_TOKEN
```

Deploying this Worker is not required to fix anything today: it is running, and it works. The
change here is that its source is in the repository and it can be rebuilt.

## The contract it depends on

`firestore-backup.yml` must keep accepting `workflow_dispatch` with an input named `mode` whose
value `backup` runs the dump. If that input is renamed or removed, GitHub rejects the dispatch with
HTTP 422 and the healing path stops silently. The workflow keeps the input for this reason.
