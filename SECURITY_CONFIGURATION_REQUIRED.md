# Pharmandi — settings only the owner can change

Each item says exactly what to change, where, and how to tell it worked. None of these can be done
from code, and none were changed by this audit.

## 1. Administrator MFA (PHM-018) — blocks admin operations

- Where: the Google account that owns `pharmandi9@gmail.com`, and the Firebase console →
  Authentication → Sign-in method → Google.
- Do: enable 2-Step Verification on that Google account and store the recovery codes offline. In
  Firebase, restrict sign-in to the project's authorised domains only.
- **Timing constraint, not a failure:** Google blocks sensitive security changes for seven days after
  a password change, and the account password changed on 7 December 2026. 2SV therefore cannot be
  turned on before **15 December 2026**; every attempt before that bounces back to the same page.
  The console stays reachable in the meantime because the owner's own Gmail account is an Owner of
  the project and already has 2SV.
- Verify: sign in to the console; Google reports 2SV on. Record the date here: __________

## 2. App Check (PHM-003 remainder)

- Where: Firebase console → App Check → Firestore and Cloudflare.
- Do: register the web app with reCAPTCHA v3, then enable Firestore enforcement in **monitored** mode
  for 48 hours before enforcing. The site must send an App Check token; that needs a small client
  change, so treat this as a post-launch task.
- Verify: console shows requests with valid tokens > 95 % before switching to enforced.

## 3. Admin audit trail (PHM-019) — implemented in code, needs the site deploy

- Where: `firebase/firestore.rules` and the admin client in `artifacts/gh-pages/index.html`.
- Done on this branch: an append-only `/audit` collection. Every admin approve, reject, delete,
  CV status change, CV recount and company verification appends one row with `actor`, `action`,
  `target`, `before`, `after` and `at` (server time). Rules allow an admin to create a row and refuse
  every update and delete, so the trail cannot be rewritten from the site. Proven by 10 emulator
  tests (48/48 pass).
- What is left for the owner: nothing beyond shipping the rules and the site. Reading the trail is a
  Firebase console task for now; an admin screen can follow.
- Verify: approve a synthetic ad, then look at the `audit` collection in the console.

## 4. Repository hardening (PHM-031)

- Where: GitHub → Settings → Code security.
- Do: enable secret scanning with push protection, and Dependabot alerts. Consider making the
  repository private; if it stays public, keep push protection on.
- Verify: the security tab shows both features enabled.

## 5. Branch protection

- Where: GitHub → Settings → Branches.
- Do: protect `main` and `gh-pages`: require a pull request, require the CI check, disallow force
  pushes. This is what stops the "deploy from a stale branch" class of accident.
- Verify: a direct push to `main` is rejected.

## 6. HSTS (RES-4)

- Where: Cloudflare → SSL/TLS → Edge Certificates → HSTS.
- Do: once no subdomain needs plain HTTP, raise `max-age` to 31536000 and add `includeSubDomains`.
  Do not add `preload` unless the owner accepts that it is effectively permanent.
- Verify: `curl -sI https://pharmandi.com | grep -i strict`.

## 7. Staging project for the restore drill (PHM-011)

- Where: Firebase console.
- Do: create `pharmandi-staging`, grant the restore service account writer on it, then run the
  workflow as described in BACKUP_AND_RECOVERY_RUNBOOK.md.
- Verify: the workflow succeeds with `target_project=pharmandi-staging` and fails with `pharmandi`.

## 8. R2 versioning and lifecycle (PHM-011 remainder)

- Where: Cloudflare → R2 → the uploads bucket.
- Do: enable object versioning, add a lifecycle rule to expire non-current versions after 30 days.
- Verify: upload a test object, overwrite it, confirm two versions exist.

## 9. Backup failure reaches a human (PHM-038 remainder)

- Where: GitHub notification settings for the owner's account.
- Do: watch the repository with "Issues" notifications on, or add a step that emails the owner.
- Verify: a forced failed run produces an issue the owner actually sees.

## 10. Delete or adopt the unused React app (PHM-024)

- Where: repository.
- Do: either delete `src/`, `vite.config.ts`, `package.json` dependencies and `public/` (the live site
  is the single file in `artifacts/gh-pages/`), or commit the build pipeline that produces it. Leaving
  both in place keeps 7 npm advisories and an unused auth path in the tree.
- Verify: `npm audit` clean, or the build step documented and reproducible.
