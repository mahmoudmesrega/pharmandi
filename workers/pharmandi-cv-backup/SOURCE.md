# pharmandi-cv-backup — provenance and behaviour

The Worker that copies candidate CVs out of the uploads bucket into the private backup bucket. It
ran in production with no source in the repository until 19 December 2026; this directory is now the
source, and the deployed copy was read back from the Cloudflare API to make it.

## What it is

A scheduled Worker with two crons and a token-guarded `fetch`:

1. **`37 1 * * *` the snapshot.** Lists `cv/` in `pharmandi-uploads`, copies every object uploaded
   since the marker's watermark into `cv-snapshots/<YYYY-MM-DD>/<key-without-cv/>` in
   `pharmandi-backups` (custom metadata `copiedFrom`, `uploaded`), then deletes snapshot days older
   than `RETENTION_DAYS`. It never deletes anything from `pharmandi-uploads`.
2. **`23 5 * * *` the watchdog (new, not deployed).** Reads `cv-snapshots/_marker.json` and fails its
   own invocation, after alerting, when `lastRun` is older than 26 hours. It also appends the check to
   `cv-snapshots/_last-check.json`, keeping the last 24, the way the backup cron keeps
   `cron/last-check.json`.
3. **`fetch`, token-guarded.** `?selftest=1` writes `cv/_selftest.txt`, runs the snapshot, reads the
   copy back and deletes both. `?dry=1` lists without copying. `?verify` runs the watchdog check and
   answers 200 or 503. Without `BACKUP_TOKEN` configured, every request is 401.

## The defect this fixes (CV-SNAP-1, 19 Dec 2026)

On 19 December the snapshot had not recorded a run since `2026-12-09T20:08:14Z`, ten days earlier,
which read as a dead job. It was not dead: 12 cron invocations in 30 days, no exceptions, no 5xx. It
had nothing to copy — `pharmandi-uploads` holds no `cv/` prefix — and `lastRun` was written as *the
newest upload time it had copied*, so an idle run left the marker exactly where it was. A healthy
idle job and a stopped job wrote the same file, and nothing checked the file either way.

Three changes:

- `lastRun` is written on every run, with `seen`, `fresh`, `copied`, `removed` and `capped` counts.
- `watermark` (and `watermarkMs`) carries the incremental position, so `lastRun` is free to be a
  heartbeat. Old markers that carry only `lastRun` are still read as a watermark.
- A run that hits the copy cap (`maxCopy`, default 20) no longer advances the watermark. R2 lists keys
  lexicographically, not by upload time, so advancing past a capped run could skip an object forever.
  Re-copying a key is an idempotent put under the same day prefix.
- The watchdog cron is the check that fails: a job that stops running cannot report that it stopped.

## Current deployment (as of 19 Dec 2026)

- deployment `98958257-cec0-4723-a6ac-022efb4f4045`, version `b925c083-db92-426b-b0a7-c7daad117fe8`,
  created `2026-12-18T20:46:01Z` (the site builder flipping `RETENTION_DAYS` to 15)
- compatibility date `2024-11-01`, no compatibility flags
- bindings: `UPLOADS` → `pharmandi-uploads`, `BACKUP` → `pharmandi-backups`, `RETENTION_DAYS` = `15`,
  `BACKUP_TOKEN` secret
- cron triggers: `37 1 * * *` only, created `2026-12-07T16:45:05Z`
- previous version `bbaaa640-1d88-4aef-aa07-71d5ef03411d` (7 Dec) is the rollback target

The deployed source is kept here as `worker.deployed-2026-12-18.js`, read from
`GET /accounts/<account>/workers/scripts/pharmandi-cv-backup` on 19 Dec 2026 (the multipart body,
`worker.js` part, verbatim). `worker.js` is that file plus the changes above.

## Deploying (OWNER ACTION REQUIRED — not done)

```
cd workers/pharmandi-cv-backup
node test/worker.test.mjs      # 45 checks, fakes both buckets and the alert transport
wrangler deploy                # adds the 05:23 cron and replaces the script
```

Then, in order:

1. `wrangler secret put ALERT_WEBHOOK_URL` (or `TELEGRAM_BOT_TOKEN` + `TELEGRAM_CHAT_ID`). Without a
   transport the watchdog still fails its invocation, but nobody is told.
2. Confirm `BACKUP_TOKEN` survived the deploy (`/secrets` read back). Uploading through the API
   replaces the binding list unless `keep_bindings: ["secret_text"]` is passed; wrangler keeps
   secrets.
3. Confirm both crons are registered: `GET /accounts/<account>/workers/scripts/pharmandi-cv-backup/schedules`
   should list `37 1 * * *` and `23 5 * * *`.
4. Prove it: run `?verify` by hand and expect 503 until the 01:37 run has written a fresh marker, then
   200 after it. Then run `?selftest=1` and expect `found: true` with the body read back.

## Open questions for the owner

- `BACKUP_TOKEN` is still a secret on this Worker, while the backup receiver had its static token
  removed on 12 December in favour of OIDC. Either this Worker keeps a static token (fine: it is a
  maintenance surface, not a data path) or the `fetch` handler should be removed entirely. Not changed
  here — removing it is a separate decision.
- A real candidate CV has never been through this path: `pharmandi-uploads` has no `cv/` prefix, so
  the copy path is proven by tests and by `?selftest=1` only, not by a real upload.
