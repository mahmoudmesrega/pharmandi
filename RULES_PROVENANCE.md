# Which rules are authoritative, and what rolling back would cost

Written 18 Dec 2026 after an independent review asked whether the rules in the repository match the rules
production enforces. Read this before touching `firebase/`, before any rollback, and before quoting a
ruleset id from an older document.

## The authoritative release (read from the provider, 18 Dec 2026 20:05 UTC+2)

| fact | value |
|---|---|
| release | `projects/pharmandi/releases/cloud.firestore` |
| ruleset | `1ff860d2-618e-4f44-9afa-20bfdc28310b` |
| release updated | 2026-12-18T18:13:23Z |
| source file | `firestore.rules`, 72,989 bytes |
| source sha256 | `78b0438373bf0dab1e3a5c0c91590c6c22491e3b1197de4365009414c97c85cd` |
| matches the repo file | yes — identical to `firebase/firestore.rules` on `release/live-source` (75ca0626) |

Read it yourself, read-only: `node scripts/deploy-rules.mjs status`.

**The provider is the authority.** A `.rules` file in this repository, an export committed months ago, or a
ruleset id quoted in an older document is a record of what was once deployed, never proof of what is
enforced now.

## Files in `firebase/` that are NOT what production runs

These are historical exports kept for reference. Do not deploy them, and do not treat any of them as the
current rules:

| file | bytes | sha256 (first 16) |
|---|---|---|
| `rules-deployed.rules` | 59,132 | `2aa954bd6981986a` |
| `rules-final.rules` | 60,526 | `16f4066b3e3d4d1b` |
| `rules-free.rules`, `rules-v3.rules`, `rules-after-seal.rules`, `rules-before-seal.rules`, `rules-susp.rules` | — | older still |

Only `firestore.rules` is deployed, and only by `scripts/deploy-rules.mjs`.

## Rolling back: what it would undo

| ruleset | what it is | rolling back to it loses |
|---|---|---|
| `1ff860d2-618e-4f44-9afa-20bfdc28310b` | live now | — |
| `7ca884b3-d499-4074-afd0-ccdfa6688eda` | the ruleset live before 18 Dec 20:13 | SEC-10: the slug as the canonical company key, which the page now sends. Reverting without also reverting the page breaks company claims. |
| `218b59f1-325e-4bb4-8158-6cbc45b1c34f` | live before 18 Dec 19:54 | SEC-03 (ad and claim day counters), SEC-05 (suspension on card and plan requests), SEC-09 (field caps, ad logo host) — and SEC-10 as above. |
| `03ed54f7…` (quoted in DEPLOYMENT_AND_ROLLBACK_PLAN.md) | the ruleset the December audit tested | every security fix since: SEC-03, SEC-05, SEC-09, SEC-10. This is a pre-audit-fix ruleset and must not be described as "known good". |

So a rollback is not a free undo: each step back re-opens named, fixed findings. If a rollback is ever
needed, the smallest step is to the ruleset immediately before the change, and the record must say which
findings that step re-opens.

## Correction to DEPLOYMENT_AND_ROLLBACK_PLAN.md

Its rollback section calls `03ed54f7…` "the known-good file" and its "Known-good release to preserve"
line pairs that ruleset with a Worker sha256 `398fedcf…` and `gh-pages 1dc85a0`. All three predate the
security work of 18 Dec. Treat that section as history: the current known-good state is
rules `1ff860d2`, upload Worker v19, backup Worker v8, and the page on `gh-pages 7bf56a9`. The plan is
left as written, with this file as the correction, because rewriting a rollback plan without the owner
reading it is its own risk.

## Storage rules

`firebase/storage.rules` exists in the repository, and the project has no storage release at all
(`firebase.storage/pharmandi.firebasestorage.app` does not exist). Uploads go to R2. Either the file should
be removed or a storage release should be created deliberately; nothing here should imply it is deployed.
