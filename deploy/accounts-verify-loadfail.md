# Accounts bootstrap, admin verify action, load-failure message (10 Dec 2026)

Deployed to gh-pages as e886283 on the owner's word ("لا ظبطهم كلك النهارده عشان نعمل اختبارات").

- Base: the live artifact 3532ff20 (gh-pages 97d195d). The page patch applies to that file.
- Result: sha256 805ceb21a7d63ec10cefcd6e86eb7aa57a856cb2a1db54c248597e19cc4a8de7, 1,030,431 bytes.
- Diff: 22 insertions, 2 deletions, +2,713 bytes, nothing else touched.
- Rules: ruleset f84c859c-32c6-4ded-90a3-3e2265ccb2f2, released 2026-12-10T09:03:56Z, 37,000 bytes,
  sha256 f00f275102b2b5971c1db68c910981bddfaca575a674a44d258807283d1208a1.

Three changes:
1. BE.ensureAccount creates accounts/{uid} as free and unverified on sign-up and on a profile save
   that carries a company name. Rules allow an owner-scoped create of exactly four keys, plan
   pinned to 'free' and verified pinned to false.
2. A verify action in the admin CV-access list (BE.verifyAccount). Rules allow an admin update of
   the verified boolean and nothing else.
3. The three gstatic Firebase imports are wrapped; on failure the visitor sees a bilingual bar with
   a Retry button. A second CDN source was tested and rejected: jsdelivr and esm.sh both ship their
   own copy of the SDK core, so getAuth throws "Component auth has not been registered yet".

Proof: firebase/accounts-create.test.mjs (17) and firebase/accounts-verify.test.mjs (9) pass on the
new rules and fail on the previous ones. Full suite green. Parse gate ok on the served bytes.
Live note: the end-to-end click-through needs a company account with a verified email, or an admin
sign-in; the QA account's write is refused by the PHM-003 verified-email rule.
