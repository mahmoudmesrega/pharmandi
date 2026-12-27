# Phase One and Phase Two — status and evidence (27 Dec 2026)

Everything here is on branch `preview/homepage-2026-12-25`. Nothing is deployed. The live ruleset was
only read, never replaced.

## 1. The deployed ruleset, reconciled

The handover says production runs a ruleset whose hash matches no committed file. That is not what the
provider says. Read with the deployer's own read-only access:

| | |
|---|---|
| Release | `cloud.firestore` |
| Ruleset ID | `f66041d5-4ba9-4f7b-a1a9-79a5eca3f561` |
| Created | 2026-12-26T22:20:17.352431Z |
| Released | 2026-12-26T22:20:17.957152Z |
| Size | 81,911 bytes |
| SHA-256 | `46f2780017468bef345142577cc7d6d9fb3a85ddd97d0233c7edadf2d4f0e1f8` |
| Source | byte-identical to `firebase/firestore.rules` at commit **9a7b6062** (27 Dec 2026 00:15, branch `preview/homepage-2026-12-25`) |

Immutable copies: `audit/2026-12-27/deployed/firestore.rules` and `audit/2026-12-27/deployed/release.json`.

106 distinct committed blobs of every `*.rules` file in the repository's whole history (all branches) were
compared. Exactly one is identical to the live ruleset: `firebase/firestore.rules` at 9a7b6062. So the
live ruleset is not unknown; it is the branch's rules as they stood at that commit.

### What that means for the other files

* **vs. `main` (d92fa7d6):** main is behind production. Three collections exist only in the live ruleset
  (`adCaps`, `capRequests`, `companyClaims`), and `companyCards` create/update differ (live requires
  `verifiedUser()`; main does not). Deploying main's rules file would remove three collections' rules and
  loosen the card rule. Main's file must never be deployed over the live ruleset.
* **vs. the branch head (8fe30427):** the only match block whose `allow` lines differ is `companyOwners`
  (the write precondition added in this phase). The other changes between 9a7b6062 and the head are inside
  helper functions and the `counters` rule; the full diff is
  `audit/2026-12-27/deployed-vs-head.diff` (115 changed lines).

### Collections and operations affected by the pending change (live → branch head)

| Collection | Operation | Change | Why |
|---|---|---|---|
| `ads` | create | job ads must carry `companySlug`, and `companies/<slug>.badge` must be `yellow`; the owner is looked up by slug only | the owner's rule: only the sealed company posts jobs; the old fallback to the lowercased company name could only ever miss |
| `counters` | create, update | the `pendingGlobal` branches and the three `pendAd*` proof functions are gone | the pending cap lives on `adCaps/<uid>`; a proof with no caller invites a path nobody owns |
| `companyOwners` | write | a binding may be created, may stay, may be cleared, but may not be handed from one account to another in one write | approving a second claim used to move the page silently |
| `companyCards` | update (admin) | new transition: `claimState` + `claimCompany` + `listed`, slug must look like a path segment, and the claim for that account and page must be `approved` in the same batch (`getAfter`) | the approval now binds and lists the card itself |

## 2. What was built in Phase One and Two (branch only)

* `8fe30427` — approval binds and lists the card; refuses a page held by another account; the owner row
  cannot be handed over in one write. Plus the four review items: ownership precondition in the queue
  (the card shows who holds the page and the Approve button is dead), the old owner row cleared when a
  card moves page, the client's daily claim cap aligned to the rule's 5, and the unused `pendAd*` deleted.
* `90af7e45` — `getAfter` on the claim in the card rule, day cap alignment, slug pattern, re-bind allowed,
  `pendingGlobal` branches removed.
* `7eadb86d` — the yellow seal decides who may post a job; the approval binds the card to its page.

`firebase/firestore.rules` at the head compiles: draft ruleset `38dbbfe6-f8ec-4fde-a6b0-58b06c7e1f9e`,
no issues reported.

## 3. Emulator proof

`audit/2026-12-27/rules-proof.mjs` runs every acceptance test that the rules can decide, against the
Firestore emulator with the branch's own rules file. Result of the last run
(`audit/2026-12-27/emulator-results.log`): **20 passed, 4 failed.**

Passing: unverified account cannot post; account without an approved claim cannot post; approval in one
press; the approved card names its page and is listed with no separate switch; another account cannot
post under that company; a duplicate claim cannot take a bound page; a rejected claim grants nothing; a
signed-out write is refused; the owner row cannot be handed to another account; a page with no owner row
can still be bound; a company cannot write its own owner row; a normal account cannot list the claim
queue; a claimant cannot approve their own claim; the admin can list the queue; the admin can reject a
claim; a user cannot read another account's counter; the admin can change a cap; a company can create its
own cap request; a normal account cannot approve a cap request.

Failing, and why:

* **P1-5 / P1-6 / P1-6b — the approved owner posting a job is refused** with an evaluation error inside the
  `ads` create rule, not a plain denial. The same flow answered 200 in an earlier one-off script against
  the same rules file, so the difference between the two setups is the next thing to isolate. Until it is
  isolated this must be reported as **not verified**, not as fixed.
* **P2-5 — a user can reset their own `adCaps.pending` to 0** (HTTP 200). This is the AUD-08 requirement
  "users must not directly reset or manipulate their own limits", and it is a real gap: the counter's
  self-update allows any change to `pending`/`ts`. The fix needs the decrement proved by an ad of the
  caller's leaving pending in the same batch, which means the counter document naming that ad and the
  delete path sending it. Not built yet.

## 4. Reproducing

```
java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar \
     --host 127.0.0.1 --port 8085 --rules=firebase/firestore.rules &
EMU=http://127.0.0.1:8085 node audit/2026-12-27/rules-proof.mjs
```

The suite seeds its own documents, mints its own tokens, and exits non-zero if any case fails.
