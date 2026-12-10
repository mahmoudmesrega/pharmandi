# pharmandi-backup-cron — provenance and behaviour

This Worker was running in production with no source in the repository (NEW-3). It is now versioned,
and it is the component that sets the backup cadence.

## What it is

A scheduled Worker that runs at minute 17 of every hour (`17 * * * *`) and keeps the nightly backup
from being skipped:

1. lists `firestore/` in the `pharmandi-backups` bucket and finds the newest object and the UTC date
   it was written;
2. if that date is today, it does nothing (`skip-fresh`);
3. if the UTC hour is before the daily slot (`SLOT_UTC_HOUR`, 02), it does nothing (`skip-early`) and
   leaves the 01:23Z GitHub schedule its hour;
4. if it has already made three dispatch attempts today, it does nothing (`skip-attempts-spent`) and
   waits on the run rather than hammering the API;
5. it asks GitHub whether a run of `firestore-backup.yml` is queued or in progress, and if one is, it
   does nothing (`skip-running`);
6. otherwise it dispatches `firestore-backup.yml` on `main` with `inputs: { mode: "backup" }`;
7. it appends the result to `cron/last-check.json` in the same bucket, keeping the last 24 checks;
8. it alerts a person when the backup cannot be started or stays stale (see below).

One dispatch per UTC day, at the first tick at or after 02:17Z, and never two while the day's dump
is missing beyond the three-attempt cap.

It answers any `fetch` with 404. It is not the backup receiver: that is `pharmandi-backup`, which
only has a `fetch` handler. The two are separate deployments with separate code.

## Why the Worker sets the cadence and not the GitHub schedule

The workflow still carries `23 1 * * *`, but GitHub's scheduler delivered it 10.5 and 11.5 hours
late on 8 and 9 December 2026 and did not deliver it at all on 10 December by the time the gap was
found. A schedule that late cannot be relied on for a daily dump, and an in-workflow watchdog
inherits the same delay. So the Worker dispatches on its own clock, and the GitHub schedule has
become a redundant second path that the Worker's `skip-fresh` / `skip-running` checks absorb.

## Why the slot is a clock hour and not an interval

Version 7 dispatched when the newest dump was 23 hours old. That keeps a dump roughly once a day but
it walks the clock backwards: 23 hours after a 10:39Z dump is 09:39Z the next day, then 08:39Z, and
so on, about an hour earlier every day, wrapping through every hour of the night. A backup that runs
at 09:00 on Monday, 03:00 on Wednesday and 22:00 on Friday is not a nightly backup, and it drifts
away from the hour when a person is awake to notice a failure.

Version 8 keys off the UTC date instead: if the bucket holds no dump dated today and the clock has
reached the slot hour, dispatch. The dump then lands at the same hour every night, the slot is late
enough for GitHub's own 01:23Z run to arrive first, and a skipped night is healed the next morning
rather than 23 hours after the last dump. `test/worker.test.mjs` walks three simulated days and
asserts that every dispatch falls at the same UTC hour.

## Alerting

The Worker alerts when:

- a dispatch attempt fails (`dispatch-failed`), or
- three attempts have gone by today and the day's dump still does not exist
  (`skip-attempts-spent`, alert subject "today's backup has not started"), or
- the newest dump is 26 hours old or older, or
- the bucket holds no dump at all.

One alert per condition: a repeat of the same failure in the next hourly tick does not send a second
alert, and a stale dump does not re-alert every hour. Each alert's outcome is recorded in the
`alert` field of that check in `cron/last-check.json`, so the bucket itself shows whether the alert
left the building.

Transports are read from Worker secrets, and the payload matches `scripts/lib/alert.mjs` so one
transport configuration serves both:

- `ALERT_WEBHOOK_URL` — any endpoint that accepts `{"text": "..."}`;
- `TELEGRAM_BOT_TOKEN` plus `TELEGRAM_CHAT_ID` — a Telegram bot.

Neither is set on this Worker today, so alerts are written as `alert: "no transport"` in
`cron/last-check.json` and reach nobody. Setting one is the remaining step; it needs a value only
the owner can supply (the same webhook URL or bot token he would put in the repository secrets).

## Current deployment

- version 8 (the daily slot) is committed on branch `security/backup-cron-daily-slot` and NOT
  deployed: deploying a Worker needs the owner's word. The logic is proven by `node
  test/worker.test.mjs` (46 checks, clock injected) and by nothing else yet. Until it is deployed,
  production still runs version 7 and its 23-hour drift.
- version 7, deployed 2026-12-10T08:34:30Z from this directory's `worker.js`
- `etag` `b233aad087797629b1656da602b951d64f452a4ef01bea574a889872f8b115d7`
- `deployment_id` `102a0a2bf5a941438c578757026f019a`
- deployed payload sha256 `87b3d7223be0713f79481f5e187e5da345647d8faa9663b8d2e937bb5c0fbfed`, 6,628 bytes
  (read back from `GET /accounts/<account>/workers/services/pharmandi-backup-cron/environments/production/content`
  and byte-identical to the committed `worker.js`)
- compatibility date `2026-12-02`, no compatibility flags
- bindings: `BACKUPS` (R2 bucket `pharmandi-backups`), `GITHUB_TOKEN` (secret)
- cron trigger `17 * * * *`, created 2026-12-09T05:36:55Z, unchanged by the deploy

## How the source got here

Version 6 was obtained as the deployed artifact, exported from the Cloudflare API on 9 December 2026:

```
GET /accounts/<account>/workers/services/pharmandi-backup-cron/environments/production/content
```

That export was the esbuild output of a `wrangler deploy` (`__name` helpers, a `//# sourceMappingURL`
footer). It is what this file is derived from; the only changes since are `FRESH_HOURS` 25 → 23,
the stale-alert threshold, and the alert function and its call sites. The file keeps the bundle's
shape so that a diff against the old export shows exactly those changes and nothing else.

## Deploying

```
cd workers/pharmandi-backup-cron
node test/worker.test.mjs     # 46 checks, fakes R2 and GitHub, clock injected
wrangler deploy               # needs the account's Workers permission
wrangler secret put GITHUB_TOKEN
wrangler secret put ALERT_WEBHOOK_URL   # or TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
```

A deploy must keep the existing `GITHUB_TOKEN` secret. Uploading the script through the API replaces
the binding list, so pass `keep_bindings: ["secret_text"]` in the upload metadata (or deploy with
wrangler, which preserves secrets) and then read `/secrets` back to confirm it survived.

## The contract it depends on

`firestore-backup.yml` must keep accepting `workflow_dispatch` with an input named `mode` whose
value `backup` runs the dump. If that input is renamed or removed, GitHub rejects the dispatch with
HTTP 422, the Worker records `dispatch-failed`, and with no alert transport set the healing path
stops silently. The workflow keeps the input for this reason.
