# R2 object storage — what is protected today, and what is not

Status as of 9 December 2026. Everything below was read from the Cloudflare account that owns the
buckets, not assumed.

## What exists

Two buckets, both created on the free plan:

| Bucket | Holds | Created |
|---|---|---|
| `pharmandi-uploads` | every CV, photo and logo a user uploads | 2 Dec 2026 |
| `pharmandi-backups` | the nightly Firestore dumps | 7 Dec 2026 |

Measured storage for the whole account on 9 December 2026: **50.62 kB** (Cloudflare → R2 → Usage).

## Object versioning is not available here

The requirement was to turn versioning on with a lifecycle rule for non-current versions. It cannot
be done on this account. Two independent checks:

1. The bucket's Settings page offers General, Custom Domains, Public Development URL, CORS Policy,
   Object Lifecycle Rules, Bucket Lock Rules, Event Notifications, Data Access Logs, Local Uploads,
   On Demand Migration, Default Storage Class and Danger Zone. There is no versioning control.
2. The API has no versioning route:
   `GET /accounts/<account>/r2/buckets/pharmandi-uploads/versioning` → **404, code 10015,
   "No route matches this url."**

Lifecycle rules do exist and work. Both buckets carry only the default rule that aborts incomplete
multipart uploads after seven days:

```
GET /accounts/<account>/r2/buckets/pharmandi-uploads/lifecycle
{"success":true,"result":{"rules":[{"id":"Default Multipart Abort Rule","enabled":true,
  "conditions":{},"abortMultipartUploadsTransition":{"condition":{"type":"Age","maxAge":604800}}}]}}
```

So there is no version history, no soft delete and no copy of any uploaded object. If a CV is deleted
by its owner, deleted from the dashboard, or overwritten by a bad script, it is gone. This is the
one remaining unrecoverable loss in the system, and it is the only thing in the backup plan with an
RPO of "none".

## The copy-out strategy

Since the platform will not keep versions, the application keeps a copy itself.

`workers/pharmandi-uploads-mirror/` is a scheduled Worker that copies every object from
`pharmandi-uploads` into `pharmandi-backups` under `mirror/<key>`:

- a daily run lists the source and copies only objects that are new or whose size or etag changed;
- counters (`usage/`, `quota/`) are skipped: they are derived numbers, not user data;
- when an object disappears from the source, its mirror copy is **kept** and the state file records
  `missingSince`, so a deletion is recoverable by copying the object back;
- `mirror/state.json` holds the last 24 run reports, so the job can be audited without a log service;
- `MAX_MIRROR_BYTES` is 4 GB: at the cap the Worker stops copying and reports it rather than growing
  a bill;
- it answers any internet request with 404.

Recovery is one command per object:

```
# list what the mirror holds for a key, then copy it back
wrangler r2 object get pharmandi-backups/mirror/cv/<uid>/<file>.pdf --file ./restored.pdf
wrangler r2 object put pharmandi-uploads/cv/<uid>/<file>.pdf --file ./restored.pdf
```

The Worker is **prepared and not deployed**: deploying a Worker needs the owner's word.

It is tested without deploying. `tests/mirror-worker.test.mjs` runs the real Worker against a fake
R2: a first run copies user objects and skips counters, a second run copies nothing unchanged, a
changed object is copied again, and a deleted object keeps its mirror copy with `missingSince`
recorded.

```
node --test tests/mirror-worker.test.mjs   -> 6 pass, 0 fail
```

## The cost boundary

Nothing here costs money today, and the design stops before it could.

| Item | Free allowance | Used now | With the mirror |
|---|---|---|---|
| Storage | 10 GB-month | 50.62 kB | about 101 kB, doubling |
| Class A operations (writes, lists) | 1,000,000 / month | 203 in the current period | +24 lists and one read+write per new object |
| Class B operations (reads) | 10,000,000 / month | 172 in the current period | +1 read per new object |
| Egress | free | — | free |

R2 Standard is $0.015 per GB-month beyond the allowance. Cloudflare's dashboard notes a rise to
$0.0185 for new pay-as-you-go subscriptions from 1 January 2027, with existing pay-as-you-go
subscriptions keeping $0.015 until 15 March 2027. Neither applies while usage stays in the free tier.

The boundary is therefore explicit: this costs nothing until uploads exceed roughly 5 GB, at which
point `MAX_MIRROR_BYTES` stops the copy at 4 GB and the run reports the cap. The Worker cannot create
a bill on its own. The only way this starts costing money is if someone raises `MAX_MIRROR_BYTES` or
the free tier changes.

## Owner steps

1. Deploy the mirror Worker (the only step that needs the account):
   ```
   cd workers/pharmandi-uploads-mirror
   wrangler deploy
   ```
2. Confirm the two R2 bindings in the dashboard: `SOURCE` → `pharmandi-uploads`, `MIRROR` →
   `pharmandi-backups`.
3. After the first run, check `mirror/state.json` in `pharmandi-backups`: `copied` should equal the
   number of uploaded objects and `totalBytes` should be about the size the dashboard reports.
4. Optional, and the reason the mirror exists: prove it once by deleting a test object from
   `pharmandi-uploads` in the dashboard, waiting a run, and copying it back from `mirror/`.

If the owner would rather not deploy a Worker, the fallback is a monthly manual export of the bucket
with `rclone` or `wrangler r2 object get`, stored off Cloudflare. That is a weaker guarantee: the
gap between exports is unprotected, and it depends on someone remembering.
