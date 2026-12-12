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
