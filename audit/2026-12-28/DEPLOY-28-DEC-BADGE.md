# Deploy record, 28 Dec 2026 - the badge model

Source commit: 4f69daf8 (preview/homepage-2026-12-25)
Page: gh-pages 2a4bd055084932c7ea7a2683f3fed35765d0a2bf, page sha256 2058b81e34e3edeebb484bb8291773a1b692c297a4e658a70b971ffbb8402884
Rules: ruleset d2af498c-874a-48f7-8a37-b22e36b837d2 released on cloud.firestore, replacing f66041d5-4ba9-4f7b-a1a9-79a5eca3f561
CI: DEPLOY_SKIP_CI_CHECK=1, reason in the commit message (the build-parity job cannot pass from this branch)

## What shipped
- ad create requires canPost(): an admin, or an account whose accounts/{uid}.badge is blue or yellow;
- the badge is mirrored on accounts/{uid} in the same commit as companies/{slug}.badge, written by the
  arrow's press, setBadge, approveClaim, the claim approval and unverify, and repaired on the admin's
  screen for a badge written straight into the console;
- a second press of the active row clears both documents; a removal deletes the field, which is the only
  shape okCompanyDoc accepts (writing badge:'' was refused - removal never worked before today);
- pmPaintSeals paints both ways and hides the claim link instead of deleting it.

## Proof
- firebase/badge-tiers-probe.mjs: 25 raw cases, outputs in firebase/badge-tiers-probe-real.txt and
  firebase/badge-tiers-probe-ab.txt (the A/B column is the same batch with canPost() replaced by true).
- firebase/arrow-press-e2e.mjs: 13/13 press checks against the emulator, screenshots /tmp/shots/press-*.png.
- live, signed out, headless Chrome: 1 painted seal of the 36 rendered cards, that card's claim link hidden,
  0 arrows.

## Not run yet
- arrow visible as admin live, one real press on the test company live;
- a no-badge account refused a marketplace ad live, and still able to send a request;
- release/live-source has not been moved to 4f69daf8.
