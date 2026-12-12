# RES-8 — removing the static BACKUP_TOKEN from the backup receiver

Prepared 9 December 2026. **Nothing has been deployed.** Removing the token changes a deployed
Worker, which needs the owner's word.

## What the receiver accepts today

`workers/pharmandi-backup/worker.js`, deployed as `pharmandi-backup-receiver`:

```js
async function authorized(request, env) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice('Bearer '.length).trim();
  if (env.BACKUP_TOKEN && token === env.BACKUP_TOKEN) return true;   // <- the static token
  if (!token.includes('.')) return false;
  return !!(await verifyGoogleJwt(token, new URL(request.url).origin));
}
```

Three credentials open the bucket: a Google service-account JWT, a GitHub Actions OIDC token, and
the static `BACKUP_TOKEN` secret. The first two are short-lived and scoped to a job. The third is a
long-lived shared secret: it never expires, it is not tied to a job or a repository, and it cannot be
traced to who used it.

## What was already done (this branch)

Every script stopped sending it. `scripts/lib/gcp-auth.mjs` mints either a service-account JWT or the
Actions OIDC token, and the `BACKUP_TOKEN` fallback is gone from `backup-firestore.mjs` and
`restore-firestore.mjs`. Nothing in the repository reads the variable any more:

```
grep -r BACKUP_TOKEN scripts/   -> no matches
```

## What would break if the static token were dropped

Checked against every caller, not assumed:

| Caller | Uses BACKUP_TOKEN? | Effect of removal |
|---|---|---|
| `firestore-backup.yml` (nightly dump) | No — `GOOGLE_ACCESS_TOKEN` for Firestore, OIDC for the receiver | none |
| `firestore-restore.yml` (drill) | No — same two credentials | none |
| `pharmandi-backup-cron` Worker | No — it reads the R2 bucket through its own `BACKUPS` binding and dispatches GitHub Actions; it never calls the receiver | none |
| `pharmandi-uploads` Worker | No — separate bucket, separate Worker | none |
| **A manual run from a laptop** | **Yes, today** | **This is the real cost.** Running `node scripts/backup-firestore.mjs` or the restore by hand on a machine with no service-account key would stop working. The replacement is to run the workflow, which needs no key, or to hold the service-account key locally and set `FIREBASE_SA_KEY`. |
| Anything outside the repository holding a copy of the token | Unknown | It stops working. That is the point: the value is not enumerable, so the only safe assumption is that some copy exists. |

So the answer to "what breaks" is: **no automation breaks; manual, key-less maintenance runs break,
and any unknown copy of the token stops being able to read or overwrite every backup.**

## The prepared change

`workers/pharmandi-backup/worker.js`, in `authenticated()`: delete the `env.BACKUP_TOKEN` branch and
the comment block that documents the two ways in, leaving only the JWT path.

The change is on branch `security/res-8-drop-static-token`, not on the main working branch, so that
deploying the receiver source cannot silently pick it up.

## The order to do it in

1. Confirm one workflow run succeeds end to end with no `BACKUP_TOKEN` in the environment. (Already
   true: the workflow does not set it.)
2. Deploy the receiver without the static branch.
3. Verify the old token is refused:
   ```
   curl -s -o /dev/null -w '%{http_code}\n' \
     -H "Authorization: Bearer $OLD_TOKEN" \
     https://pharmandi-backup-receiver.pharmandi9.workers.dev/list
   # expect 401
   ```
4. Verify a real job still works: run `firestore-backup.yml` with `mode=backup` and confirm the dump
   is written (`verify-backup.mjs` proves it, and it exits non-zero if the newest dump is short).
5. Delete the `BACKUP_TOKEN` secret in the Worker's settings, so the value stops existing rather than
   sitting unused.
6. Record the date here.

## Rollback

Re-add the branch and re-set the secret. There is nothing to migrate: the token grants bucket access
and nothing else.

## Why it matters

The receiver can list, download, overwrite and delete every backup in the bucket. A static secret
that opens it is the highest-value credential in this system after the service-account key, and it is
the only one that cannot be revoked per-job. With it gone, every request to the bucket is provably
made by a named Google service account or a named GitHub Actions run.

## Implemented on branch `security/backup-h6-integrity` (10 December 2026, not deployed)

The receiver, the verifier and their tests are changed in that branch. Nothing is deployed: deploying
the receiver needs the owner's word, and until it is deployed the live Worker still accepts the static
token.

What the branch changes:

- `workers/pharmandi-backup/worker.js`
  - the `env.BACKUP_TOKEN` branch is deleted; `authorize()` now returns the caller's proven identity
    (Google service account or GitHub OIDC) and nothing else opens the bucket;
  - an upload must carry `x-content-sha256`, the Worker hashes the bytes it received, and a mismatch is
    refused with HTTP 400 before anything is written, so a corrupted or tampered upload never lands;
  - a name that already exists is refused with HTTP 409 unless the caller sends
    `x-allow-overwrite: true`, and the overwrite is logged;
  - the stored hash, size, upload time and uploader are kept in the object's metadata and written to a
    sidecar at `meta/<name>.json`;
  - `GET /backup/<name>` returns `x-stored-sha256`, so a reader can compare instead of trusting;
  - `DELETE` needs `x-confirm-delete: <object name>`;
  - every mutation, every refusal and every failed authentication is appended to an append-only log at
    `ops/YYYY-MM-DD/<timestamp>-<random>.json`, readable through `GET /ops?limit=N`.
- `scripts/verify-backup.mjs` compares the recomputed sha256 against the stored one and fails the check
  when they differ; a dump with no recorded hash is reported as a warning instead of passing silently.
- `tests/backup-receiver.test.mjs` (12 checks, real RS256 token, fake R2) and
  `tests/stored-hash.test.mjs` (4 checks) prove each of those behaviours. Full suite: 77 checks green.

What is still needed to close RES-8:

1. Deploy the receiver (`wrangler deploy` in `workers/pharmandi-backup`), then delete the
   `BACKUP_TOKEN` secret from the Worker's settings so the value stops existing.
2. Confirm one nightly run end to end after the deploy: the upload must be accepted with only the OIDC
   token, and the watchdog must report `backup check: OK`.
3. Anything that used the static token for manual maintenance now needs a GitHub Actions run instead.

## PH-08, 12 December 2026: the hash is now compared, and the comparison is proved by corruption

Split of the item, because one half is ours and one half is the owner's:

- **Ours, done:** the verifier compares the bytes it downloads against the hash the receiver recorded, and
  fails the run when they differ. Code in `scripts/lib/backup-checks.mjs` (`compareStoredHash`), called by
  `scripts/verify-backup.mjs` before the dump is parsed, so a corrupted object never reaches the
  completeness checks.
- **His, untouched:** the static `BACKUP_TOKEN` in the deployed receiver. It is removed by deploying the
  hardened receiver, which is his Cloudflare secret and his word.

**The proof.** `tests/verify-backup-corruption.test.mjs` runs the real `scripts/verify-backup.mjs` as a
child process against a fake receiver and a fake Firestore on one local HTTP server, with a throwaway RSA
key and no network. The same dump is served twice and nothing else differs:

- bytes exactly as written, receiver's recorded hash = those bytes -> exit 0, `backup check: OK`.
- the same dump with one document removed, receiver's recorded hash unchanged -> exit 1:

```
backup check: FAILED
  FAIL: the bytes of firestore-2026-12-12T15-39-46-460Z.json.gz hash to 9b4ab941..., but the receiver
  recorded 7f2ce09c...: the object changed after it was written, or the download was corrupted
::error::no alert transport is configured ...
```

- and a third case flips a single byte inside the gzip stream, which also exits 1 with both hashes named.

Three tests, and the suite is 105 with them (102 before). No deploy.

**What this does not yet do in production.** The receiver running today stores no hash at all, so every
live run logs `the receiver recorded no hash for <dump>, so its bytes were not compared against a
recorded value` and the check has nothing to compare against. The comparison is armed and tested; it
starts protecting real dumps the moment the hardened receiver is deployed. Until then a good dump and a
corrupted one still look the same to the verifier, and the honest status of this item in production is
"implemented, waiting on his deploy".

## Deployed, 12 December 2026: the receiver is hardened and BACKUP_TOKEN is gone

The owner approved both halves in one message ("deploy the hardened version first and then delete it
yourself, and make sure everything is fine"), so they were done in that order, each verified before the
next.

**1. The hardened receiver deployed.** `workers/pharmandi-backup/worker.js` from `main` was deployed to
`pharmandi-backup-receiver` through the Cloudflare dashboard's quick edit, 2026-12-12T17:25:54Z, version
`dcf99c05`, active at 100%. The editor held 271 lines with 0 problems reported, and the `/ops` route from
the new file was visible in it.

**2. Bindings and secrets read back after that deploy**, unchanged: `RETENTION_DAYS` = `30` (plain
variable), R2 bucket binding `BUCKET` → `pharmandi-backups`, and `BACKUP_TOKEN` still present as a secret
(expected at this point). Nothing was dropped.

**3. `BACKUP_TOKEN` deleted**, 2026-12-12T17:26:45Z, version `9bdd831a` ("Deleted Secret binding
BACKUP_TOKEN"), active at 100%. Read back afterwards: `RETENTION_DAYS` and the `BUCKET` binding remain,
and the only secret is gone. With the branch removed from the code and the value deleted, the static
token can no longer open the bucket either way.

**4. The pipeline proved with no gap.** `firestore-backup.yml` dispatched with `mode=backup`, run
[49003837918](https://github.com/mahmoudmesrega/pharmandi/actions/runs/49003837918), success:

- authenticated with the job's GitHub OIDC token only; no static secret exists to use
- upload accepted with `x-content-sha256`, dump `firestore-2026-12-12T17-27-28-071Z.json.gz`, 5,521 bytes,
  8 collections, 89 documents, sha256 `102cc400f6ca07336c751bcbfbefb94496875d6268850308f6307c845ab2b3f6`
- the verifier then logged `backup check: OK` with **no** "the receiver recorded no hash" warning, which is
  the difference from every run before today: the receiver now stores the hash and the verifier compares
  it. The check that H6-1 asked for is live.

Rollback if needed: the previous versions `c44a86d2` (the 7 December receiver) and `dcf99c05` (the code
deploy, with the secret) are both still in the deployments list.

**One honest gap in the evidence.** For the cron Worker, the deployed payload could be read back from the
API and hashed against the committed file. For this Worker that read is not available through the
dashboard session (the API content endpoint returns 405 to the dashboard's proxy), so the proof that the
live code equals the committed file is the editor buffer (271 lines, 0 problems, `/ops` present) plus the
new behaviour that only the new code has: a stored hash compared on the next run. It is strong, and it is
not a byte-for-byte readback.
