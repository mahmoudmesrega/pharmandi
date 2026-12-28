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
| Size | 81,937 bytes (an earlier note said 81,911; that was the character count of the string, not the bytes on disk) |
| SHA-256 | `46f2780017468bef345142577cc7d6d9fb3a85ddd97d0233c7edadf2d4f0e1f8` |
| Source | byte-identical to `firebase/firestore.rules` at commit **9a7b6062** (27 Dec 2026 00:15, branch `preview/homepage-2026-12-25`) |

Copies: `audit/2026-12-27/deployed/firestore.rules` and `audit/2026-12-27/deployed/release.json`.
A file on a branch is only as immutable as the branch, so the anchor is not the file: it is the ruleset
ID, which the provider keeps and will serve again on demand, and the SHA-256 above, which is recorded
outside the branch in the programme's own record. Anyone can re-derive it at any time:

```
GET https://firebaserules.googleapis.com/v1/projects/pharmandi/rulesets/f66041d5-4ba9-4f7b-a1a9-79a5eca3f561
```

If that content ever stops hashing to `46f27800…`, the local copy has drifted and the provider is right.

106 distinct committed blobs of every `*.rules` file in the repository's whole history (all branches) were
compared. Exactly one is identical to the live ruleset: `firebase/firestore.rules` at 9a7b6062. So the
live ruleset is not unknown; it is the branch's rules as they stood at that commit.

### What that means for the other files

* **vs. `main` (d92fa7d6):** main is behind production. Three collections exist only in the live ruleset
  (`adCaps`, `capRequests`, `companyClaims`), and `companyCards` create/update differ (live requires
  `verifiedUser()`; main does not). Deploying main's rules file would remove three collections' rules and
  loosen the card rule. Main's file must never be deployed over the live ruleset. One precision from the
  auditor: main's `companyCards` create rule is identical to what is live today, so deploying main would
  not loosen that rule relative to production, it would merely fail to tighten it.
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
(`audit/2026-12-27/emulator-results.log`): **31 passed, 0 failed.**

Passing: unverified account cannot post; account without an approved claim cannot post; approval in one
press; the approved card names its page and is listed with no separate switch; another account cannot
post under that company; a duplicate claim cannot take a bound page; a rejected claim grants nothing; a
signed-out write is refused; the owner row cannot be handed to another account; a page with no owner row
can still be bound; a company cannot write its own owner row; a normal account cannot list the claim
queue; a claimant cannot approve their own claim; the admin can list the queue; the admin can reject a
claim; a user cannot read another account's counter; the admin can change a cap; a company can create its
own cap request; a normal account cannot approve a cap request.

Added after the auditor's passes: P1-14 (an ad cannot borrow another company's name), P1-15/15b (a
company's second ad is accepted and the counter rises to two), P1-16 (a sixth ad in one day is refused by
the daily cap), P2-10/10b (an owner deleting a pending ad moves the counter down and it lands exactly one
lower), P2-11 (a decrement that names no ad is refused).

### The lockout the first fix caused, and how it is fixed

The first version of the `adCaps` rule permitted only a decrement. The create branch covers the first ad
(`pending == 1`) and nothing permitted the increase the client sends for every ad after that, so a company
posted once and was locked out of its second ad until an admin acted on the first. The auditor caught it on
the emulator. My suite missed it for a reason worth writing down: every case dropped the account's counter
first, so no case ever posted a second ad for an account that already had one.

Fixed the way the auditor specified: two moves, two proofs, and no free reset in either direction.
An increase must be the ad the same batch creates (or republishes) in the caller's own name, must land
exactly one above where the counter was, and must stay inside the cap (`ownAdEntersPending`). A decrease
must be the caller's own pending ad leaving pending in the same batch, and must land exactly one below
(`ownAdLeavesPending`). The client names the ad in both increase paths (a new ad, and the republish of an
edited one) and in the delete path.

The blind spot itself is now a rule for the suite: no case may reset state the previous case established
unless the case is about a first action.

The four failures in the first run, and what they turned out to be:

* **P1-5 / P1-6 / P1-6b** were a defect in this fixture, not in the rules. The test posted a job whose
  `company` was "Proof Company" while the card it had approved was named "Proof Sealed Company", and the
  pre-existing SEC-10 binding requires those to be equal. The client sets the ad's company from the card,
  so the fixture never sent what the client sends. The fixture now does, both cases pass at 200, and
  P1-14 proves the name binding is still load-bearing. The rule was not touched for the test.
* **P2-5 was real, and it is live.** `adCaps` allowed an account to set its own `pending` to any value, so
  a company could zero the counter and post past its 20-ad cap (AUD-08). Fixed in the rules: a decrement
  must name the caller's own pending ad that leaves pending in the same batch, and the counter must land
  exactly one lower. Proved by P2-5, P2-10 and P2-11.
  One thing learned while doing it: a write carrying a numeric `increment` cannot be proved in rules -
  `affectedKeys()` errors on it and the computed value is not visible - so the client now reads the
  counter and sends the number, and the rule refuses a stale number instead of applying it.
* Two rule fragilities fixed on the way: `companyCards.data.name` is read with a default so a card with no
  name denies cleanly instead of erroring, and the `companyOwners` write rule tolerates create and delete
  (`resource == null`) without erroring.

## 3a. The claim a company cannot re-submit (auditor's live finding, 27 Dec)

Root cause: `companyClaims/<uid>__<slug>` has a deterministic id and the client wrote it with `setDoc`
alone. The second time the document exists, so that call is an update, and the update rule is admin-only;
the client's error handler only tolerated an "already-exists" answer, which `setDoc` never gives. So a
claimant who had been rejected, or who pressed twice, met a bare permission-denied with nothing on screen.

Fixed in the client, not the rules (opening the update rule to claimants would make a rejected claim
self-editable): one `BE.createOnce(ref, data)` helper reads first, creates only when nothing is there, and
otherwise returns the existing record so the page can show its real state - pending, approved or rejected.
`claimSubmit` and `requestCapIncrease` both go through it, because both use the same deterministic-id
pattern; `companyCards` and `users` already read before writing.

Still open, and a product decision rather than a bug: a claimant whose claim was **rejected** cannot apply
again, because the id is fixed and only an admin can change or delete the row. The page now says the claim
was not approved instead of failing silently, and the queue shows it. Allowing a re-application needs an
owner decision (delete-and-reapply, or a versioned claim id).

## 4. Reproducing

```
java -jar ~/.cache/firebase/emulators/cloud-firestore-emulator-v1.19.8.jar \
     --host 127.0.0.1 --port 8085 --rules=firebase/firestore.rules &
EMU=http://127.0.0.1:8085 node audit/2026-12-27/rules-proof.mjs
```

The suite seeds its own documents, mints its own tokens, and exits non-zero if any case fails.

## 5. Phase Three — investigation opened (AUD-17, AUD-07)

Two concrete leads, found by reading the code rather than the handover:

* **The badge vocabulary does not match.** The claim approval writes `companies/<slug>.badge = 'yellow'`
  (the value the job rule reads, and the value the yellow seal on the company page is meant to be), but
  `company-pages/template/co_page.py` draws the page seal only when the record carries
  `badge == "verified"`, and it refuses to draw anything unless `BADGE_OK` is set in the build
  environment. So an approved claim can write a badge the page never shows. This is AUD-17's shape: the
  approval and the page disagree about what a verified company looks like. Next step is to settle which
  value is the one production data actually carries, then make the approval write that value and the page
  read it, with the seal still gated on a value only the admin can write.
* **The build's integrity line is not a check.** `scripts/build-site.mjs` prints "0 cards without a page"
  as a hardcoded string and lists orphan pages after it; nothing fails the build, and the zero is written
  into the message whether or not it is true. AUD-07 asks for a check that fails the build, so this line
  becomes a real count and a non-zero exit, with a test fixture that deliberately orphans an entry.

### AUD-07 — done and tested (corrected 27 Dec, after the auditor found the first version was not wired)

What the auditor found, and it was right: the first version added `scripts/lib/index-integrity.mjs` and a
test for it, but the build never imported the module - the guard that actually fired was the old inline
check, and the printed line still carried "0 cards without a page" as a string. The module was dead weight
and the claim that the build prints measured counts was not true of the shipped code. Cause: the edit was
made and not committed before the sandbox restarted, and the restart restored the older file; the evidence
file was written from what I intended rather than from what the committed tree contained.

Fixed in 973b4201: `scripts/build-site.mjs` imports `checkDirectoryIntegrity`, the printed counts come from
what it measured, and the inline duplicate is gone. Proved end to end, the way the auditor asked:

* a normal build prints `directory cards: 1002 cards, 1002 pages, 0 cards without a page` and exits 0;
* `PM_ORPHAN_TEST=1 node scripts/build-site.mjs` deletes one built page just before the guard, and the
  build stops with exit code 1 and `Error: directory cards with no page behind them: masragawy-test`.
  The hook exists only for that proof and cannot fire in a normal build.

`tests/company-index-integrity.test.mjs` still covers the function directly: a clean set passes, a
deliberately orphaned card throws with the slug named, a page with no card is reported rather than dropped.

### AUD-17 — the seal never reached a shipped page (fixed on the branch)

Root cause, and it is not the one the handover describes. The site build renders company pages through
`company-pages/template/preview_page.py`, which hands each record to `build.py`'s `page()`. The badge slot
and the runtime reader lived in `co_page.py`, a template the build does not use - its own docstring says it
is the renderer, which is how the mistake survived. So an approval wrote `companies/<slug>.badge` and no
shipped page had anything to read it: the seal could not appear on any company page, whatever the claim did.

What was done:

* `build.py` now carries the slot (`badge_slot(slug)`, next to the title), the reader (`BADGE_JS`) and the
  seal's own CSS (`BADGE_CSS`). `co_page.py` uses those same two names instead of its own copy, so there is
  one implementation and it cannot drift again.
* The reader draws yellow or blue and nothing else, from the company's public document - the same single
  field the directory card reads - so the page and the card cannot disagree. It refuses to draw a badge the
  record claims for itself.
* The read is cached per tab for ten minutes: 1,000 page views a day from 500 tabs costs 500 Firestore reads
  instead of 1,000, against a 50,000-a-day free budget. A revoked seal can linger in one open tab for at most
  ten minutes; that trade is deliberate and short.
* The invented audit line under the claim bar (a made-up address and a made-up edit time) is gone. The bar
  itself stays, because it is the way into the claim flow, and it draws the audit line only when the record
  carries real `last_edit_by`/`last_edit_at` fields.

Proved by rendering: all 1,002 built pages now carry the slot and the reader. A local render of a real page
with the read answered as "yellow" shows a small gold seal after the company name at 1280 and at 390, and
the same page answered as "no badge" shows nothing at all. Screenshots: `seal-yellow-1280.png`,
`seal-yellow-390.png`, `seal-none-1280.png`. These are local renders with a stubbed read - sample data, not
a production page.

Not yet verified, and it needs his approval to verify: that an approval on a real claim makes the seal appear
on the real page. That needs a claim approved on production, which is his decision.

### A standing test failure, found on the way (Phase Four)

`tests/cv-page-gate.test.mjs` fails 5 of 17 cases, and it failed the same 5 on the commit before this work,
so it is not a regression: the page's `cvViewer()`/`menuCvs()` no longer match the rule the test encodes
(the test was written to catch exactly this drift). That belongs to AUD-09/10/11 and is recorded for Phase
Four rather than fixed here.

### Republish, and a real bug in the admin publish path (P1-17)

The republish case is green, and finding out why it was red uncovered a defect that is in production today.

Symptom: the admin's publish batch (the ad's status plus the counter decrement) was refused with
"evaluation error" against the ads update rule. It failed identically on the rules as they stand in
production (byte-identical deployed copy), so it was not a regression from this work.

Isolation, three variants of the admin update statement run against the emulator: `isAdmin()` alone
accepted (200), `isAdmin()` plus the `diff().affectedKeys()` check accepted (200), `isAdmin()` plus
`pendDecOk()` refused (403). So `pendDecOk()` was the fault.

Root cause: `pendDecOk()` proved `adCapDoc()`, which is the **caller's** counter, while the client moves the
counter of the **ad's owner**. For an admin publishing somebody else's ad those are different documents, so
the rule read a document that does not exist for the admin (which errors rather than denying) or, worse,
proved the wrong counter. The same mistake sat on the delete statement.

Fix: `pendDecOk(ownerUid)` takes the owner the ad names (`resource.data.ownerUid`) and proves that counter
moved down by exactly one, which is the document the client writes in the same batch. Both call sites
updated. Proved: the admin publish with the owner's counter moving 2 to 1 is accepted (200); the same
publish with no counter move is refused (403); the owner's republish is accepted (200) and the counter
lands on exactly two, not three.

Two smaller things fixed on the way, both of the same family - a partial write made a rule throw instead of
denying, and a throw inside any statement denies the whole write with a message that reads like a broken
rule: the renewal rule's `ts`/`day` reads now use `.get()` with a default, and the `adCaps` self rule no
longer reads its own document twice.

And the correction the auditor asked for: P1-17c used to report PASS after a refused setup because it
asserted a value it had not caused to change. It now requires the republish itself to have been accepted
before it reads the counter, so a refused setup shows as three failures, not one.
### A standing test failure, found on the way (Phase Four)

`tests/cv-page-gate.test.mjs` fails 5 of 17 cases, and it failed the same 5 on the commit before this work,
so it is not a regression: the page's `cvViewer()`/`menuCvs()` no longer match the rule the test encodes
(the test was written to catch exactly this drift). That belongs to AUD-09/10/11 and is recorded for Phase
Four rather than fixed here.

### Open case: republish (P1-17)

The republish path has a case now, built the way the client builds it: post an ad, publish it as the
admin, clear the sixty-second gap, then the owner's republish batch, and read the counter back. The case
does not pass yet, and the emulator's answer is ambiguous: the admin's publish batch (ad status plus the
counter decrement) comes back 403 with "evaluation error" against the `ads` update rules and the `adCaps`
admin rule, which is the same shape of message that once turned out to be a fixture fault rather than a
rule fault. It is recorded as **not verified** until it is resolved. The two related cases that were added
with it do pass: P2-12 (a second claim by the same account for a different page) and P2-13 (a second cap
request is refused by the rules, which is exactly why the client reads first).

### AUD-17, second half — the claim box now follows the claim

A company page is a static file, so the "Is this your company? Claim this page" line and the claim panel
were drawn at build time and stayed after the claim was approved: the page went on telling a company to
claim the page it already owned. The same single read that draws the seal now answers this too - the
company's document carries `approvedAt` (or a seal) once a claim has been approved - and the page drops the
line, the panel, and gives the contact facts the full width instead of half a page.

Proved by render at 1280: `claimline-unclaimed.png` shows the line and the panel; `claimline-claimed.png`
shows the gold seal, no line, no panel, and the contact facts across the full width. Both are local renders
with the read stubbed - sample data, not a production page.

## 6. Phase Four — the CV counter, measured on production (27 Dec, 21:35 and 21:38)

Two runs, both with the user's authority to create and remove test CVs, account pharmandi9+qa.user2.
Production is back to the state it was found in both times: `cvs` and `cvs_private` empty, `cv_stats/pharmacy` 1.

**Run one** added a CV and showed the counter at 2 with one document, then appeared to show a delete that
left the counter at 2. **That reading was wrong**: a stray press of "Add your CV" had created a second CV,
so the arithmetic was 1 + 2 creates - 1 delete = 2. The counter had moved correctly. Recorded here because
the first version of this section claimed a defect that the data does not support.

**Run two** isolated one create and one delete:

| Step | cvs documents | cv_stats.pharmacy |
|---|---|---|
| before | 0 | 1 |
| one CV added through the page | 1 | 2 |
| after two presses of Remove my CV | 1 | 2 |

The create moves the counter correctly (+1). The delete does not remove the record, and the counter stays.

### Root cause of the delete (AUD-09/AUD-10)

`deleteCvFile()` deletes the uploaded file first, and the record is removed only if that file delete
succeeds. Any answer other than ok - including **404, a file that is already gone** - counts as a failure:
the record is kept and the user is told "Your CV was not removed: its file could not be deleted just now."

Proved directly: calling the worker's DELETE on the CV's own file URL from the signed-in page returned
`200 {"ok":true,...}`. So the worker works; the failure is in the ordering rule. Once the file is gone by any
route - a previous attempt, a retry, an admin action - the record can never be removed by the candidate and
the counter never falls. That is the state I put the record in by deleting its file out of band, and it is
exactly the state a real candidate reaches when one attempt half-succeeds.

Fix on the branch: a 404 on the file is the state the delete was asking for, so it counts as done and the
record goes with it. Everything else still refuses and says so, which is the right behaviour for a real
failure.

### The "Which one are you?" chooser on the CV page: the exact sequence (27 Dec, 22:22)

Condition, measured on a clean page load, not inferred: **signed in, and `accounts/{uid}` does not exist.**
That is every brand-new account for its first minutes, and it was the state the QA candidate was in during
the first CV run.

Measured on the deployed site with that row removed for the test (reload of `https://pharmandi.com/?cb=...#cvs`):

| What was read | Result |
|---|---|
| `BE.uid()` | the QA candidate's uid - signed in |
| `ACCT` | **set**, keys `name, email, uid, verified` - built from the auth user, not from the accounts row |
| `BE.acctExists(uid)` | `false` |
| open dialogs three seconds after load | **`kind-dlg`** - "Which one are you? Company / Personal", opened with no press at all |
| `elementFromPoint` at the centre of the "Add your CV" tile while that dialog is up | a `DIV` **outside** the tile - the press lands on the dialog's backdrop |
| the same point after dismissing the dialog | inside the tile; pressing it opens `#cv-dlg` |

So the sequence is: a signed-in person whose account row is missing lands on the CV page and the
**Company / Personal** question is already on top of it. The "Add your CV" tile is covered, so a press there
does nothing and the chooser is what the person sees - the form never opens. Answer or dismiss the question
and the same press opens the form normally.

**Withdrawn, because it was my own harness:** the earlier note said the CV entry point opens the *sign-in*
dialog for a signed-in person. It does not. `ACCT` is set for any signed-in user, and my test had set it to
null by hand on a page that was never reloaded, so the press I measured was against a state the site never
produces. The sign-in dialog in the first screenshot came from that press.

**Not reproducible, and now explained:** "a CV was written anyway". In this state the form cannot be opened,
and two presses of the tile with the account row present open only the CV form, twice, with no console error.
The CV written in the first run belongs to the ordinary upload that followed the chooser being answered, not
to the press.

The fix belongs in the entry point: when `acctExists` is false, the question should be asked at the moment the
person acts (and the CV form opened straight after it is answered), instead of a dialog covering the page they
arrived on. Not built yet - it changes the path a new account takes on first use, so it needs its own test.

Production was restored after both runs: the QA candidate's account row is back with its original fields and
`created` stamp, `cvs` and `cvs_private` are empty, `cv_stats` untouched.

### NEW-07: the missing row was the defect, his design stands (27 Dec, 22:29)

**The cause, in the code.** Sign-up writes a `users/{uid}` profile and never an `accounts/{uid}` row:
`BE.signUpFinish` calls `ensureProfile`, which writes `users/{uid}` only, and the accounts row is written by
exactly two paths - the "Which one are you?" question (`ensureAccount`) and a claim arrival. So the row exists
only for accounts that answered the question or arrived from a claim, and for everyone else `acctExists(uid)`
is false on every load, which is what `maybeAskKind` reads. `showModal()` makes the rest of the page inert, so
the question covered the page each time and the CV tile could not be pressed.

**Which accounts are in that state, and how I checked.** Enumerated all 11 Auth users from the Identity
Toolkit and compared them with every `accounts` and `users` document:

| Auth user | email | accounts row | users profile |
|---|---|---|---|
| MLlJJfXLyrdSn54SDRjvb3ywRa93 | pharmandi9@gmail.com (the owner) | **no** | yes |
| eEkCktj04MWbLD7TDfdViq1xBb43 | rehabead66@gmail.com | **no** | **no** |
| bDXtZAjh07QjzqS4wU2w1wRY2nI2 | nassarsara532@gmail.com | **no** | **no** |
| ordpk0IwlOSR5k8HnsTHSP32lks2 | mahmoudmesreaga@gmail.com | **no** | **no** |
| 8x3bDQg8xGeqW9h6mWwyqsMzh6l1 | pharmandi9+mahmoud2626@gmail.com (QA admin) | **no** | yes |

Six accounts have the row. The owner is exempt from the question in code, so his missing row never showed; the
others were asked it on every load. Two of them are real people's Google accounts, **rehabead66@gmail.com** and
**nassarsara532@gmail.com**, which have neither an accounts row nor a users profile: the site does not know
their names, and nothing has ever backfilled them. That is a data gap, not something to invent names for - it
is recorded for the report, and the fix would be a profile write for accounts made before PH-38 plus their
owners signing in once.

**The fix, and what it is not.** `ensureProfile` now writes the `accounts/{uid}` row in the shape the rules
already allow a person to write for themselves (free, unverified, empty company, int created) at the moment the
profile is created, so the row exists from the moment the account is signed in and the question is asked once,
answered, and never comes back. **His design is unchanged:** the question still comes straight after sign-in,
at the end of the auth chain, exactly as he set it on 13 Dec. What changed is only that it can no longer
recur.

**The guard, for the case where the row write fails.** A write can fail - a rules change, a network drop, a
refused request - and the old behaviour would then ask the same question on every load for ever. `maybeAskKind`
now asks at most once per session (`sessionStorage` flag, cleared when the question is answered) and logs the
failure instead of swallowing it, so a failed write costs a person one question, not a loop.

**One door to the CV form.** The tile and the panel button now share `cvEntry()`, so they cannot drift apart;
it asks for sign-in when signed out and opens the form otherwise. It does not raise the question - that stays
where he put it.

Not yet proved live: the row write and the guard are branch-only and the site is deployed from another
commit, so the proof is a deploy plus one pass as a new account. The build passes.

### AUD-05: the four empty sections (27 Dec, 22:40)

Checked in the renderers rather than by eye, and each of the four has a defined empty state:

| Section | Empty state | Where |
|---|---|---|
| Marketplace | "no listings yet" for an unfiltered board, and a separate "no results" for a filtered one that matches nothing | `renderMarket()`, keys `mkt_empty` / `no_results` |
| Supplies | a one-line note across the grid instead of a hidden section - the section used to disappear and the nav link then opened a blank page | `renderSupplies()`, key `sup_empty` |
| Jobs | a one-line note across the list | `renderJobs()`, key `jobs_empty` |
| Home Featured strip | hidden entirely until it has items, so an empty strip leaves no gap | `#featured{display:none}` plus the `hidden` attribute in the markup |

No listing was created to fill any of them. The sample rows that Marketplace shows when the live board is empty
carry an explicit "Example listing" badge in the renderer (`pick(0,'Example listing',…)`), so they cannot be
mistaken for a real listing - but that is a source-level reading, not a screenshot: the visual proof of each
empty state needs a deploy, and it is the first thing to capture when the branch goes up.

## Phase Six: company data quality (27 Dec, 22:31)

### AUD-01 and AUD-02: the handover's numbers, reproduced from the records

`scripts/company-coverage.mjs` reads the 1,002 company records the pages are built from and counts what each
one carries. It writes nothing to a record: the brief forbids inventing contact details, descriptions or
names, so it reports the gap and stops. Output also saved as `company-coverage.json`.

| Measure | Count of 1,002 |
|---|---|
| **no contact of any kind** (no site, email, phone, address or note) | **587** |
| with a website | 251 |
| with at least one email | 107 |
| with at least one phone | 185 |
| with an address | 302 |
| with a note | 1 |
| **no description at all** (no about paragraphs and no one-line) | **386** |
| about paragraphs | 54 |
| one-line only | 562 |

587 and 386 are exactly the handover's figures for AUD-01 and AUD-02, so the finding is confirmed from the
data rather than taken on trust. What the site shows for those pages today needs checking page by page (the
brief asks for a clear unavailable or unverified state); that check is the next step in this phase, and no
contact detail or description will be added unless a verified source supplies it.

### AUD-01 and AUD-02: what those pages actually show (27 Dec, 22:34)

Checked on a built page from the gap - `brenntag`, which has no contact, no description and no country code -
before and after:

* **Before.** The "Contact details" heading sat over nothing but the claim box, and "About the company" drew
  an empty card. Nothing said the data was missing, so the page read as broken rather than honest.
* **After.** Each section states it in one line, and nothing is added that cannot be sourced:
  * contact: "We have no verified contact details for this company yet. Contact details are added only from a
    source we can verify."
  * description: "There is no published description for this company yet, and we do not write one ourselves."

Arabic written for those two states, in Modern Standard Arabic per his 18 Dec rule ("خلى اللغة العربية فصحى مش
عامية"), listed line by line for his read:
* «لا تتوفر لدينا بيانات تواصل مؤكدة لهذه الشركة حتى الآن. لا نضيف بيانات التواصل إلا من مصدر رسمي نتحقق منه.»
* «لا يوجد وصف منشور لهذه الشركة حتى الآن، ولا نكتب وصفًا من عندنا.»

**Sweep of every Arabic line this programme wrote** (27 Dec, 22:38). The first draft of those two lines was in
Egyptian dialect - مفيش, مش بنضيف, لحد الآن - which is exactly the register his rule removed. All new Arabic in
Phases One to Six was checked in one pass and corrected to فصحى:
* the contact empty state, as above;
* the description empty state, as above;
* the CV delete message: «لا توجد سيرة ذاتية على حسابك.» (was «مفيش سيرة ذاتية على حسابك.»);
* the verification banner (Phase Five): «أكّد بريدك الإلكتروني. تستطيع إعادة إرسال رابط التأكيد من هنا.»
  and «أعد إرسال الرابط»;
* the resend rate-limit message: «طلبات كثيرة الآن. انتظر بضع دقائق ثم حاول مرة أخرى.» (was dialect).

One dialect line remains that is **not mine** and that I have not touched, because his own copy is his to
change: line 3547 of `site/index.html`, «الصفحة لسه بتحمّل. استنى لحظة واضغط تاني.» - it breaks the same 18 Dec
rule and is recorded here for him to decide.

Both are in `company-pages/template/build.py` (`contact()` and `about()`), applied only where the section has
nothing to show, so a page with real data is untouched.

### AUD-03: Arabic names in the English interface

Zero of the 1,002 English names contain Arabic characters, and zero are byte-identical to the Arabic name. The
earlier work that filled the English names from evidence (`english-name-evidence.csv`,
`english-names-2026-12-25.json`) holds: nothing here needs re-transliterating, and no transliteration was
invented.

### AUD-04: flags

Every country code that has a page also has its flag asset: 0 missing. The 17 Dec fix stripped four codes
(`tw, si, id, sk`) that had no file; the build now **names** every stripped code in a warning
(`build-company-pages.mjs` collects them, `build-site.mjs` prints them), so a new country without an asset is a
build message rather than a 404 a visitor finds. The remaining gap is different: **39 records carry no country
code at all**, so those pages show no flag and no country. They are listed by slug in `company-coverage.json`;
the fix is a country on each record from a verified source, not a guess from the company name.

## Phase Seven: mobile, RTL and localization (27 Dec, 22:46)

Measured with the page's own numbers, not by eye: `document.documentElement.scrollWidth` against
`clientWidth` at 360, 390, 768, 1024 and 1440, in Arabic (dir=rtl) and English (dir=ltr), on the branch build,
with every element outside the viewport listed by its own rect. Scripts: `/workspace/shot/rtl-audit.cjs`
(home page) and `co-rtl.cjs` (company page). Screenshots and the raw numbers are in
`audit/2026-12-27/phase7/`.

### AUD-19 - the Arabic company header: does not reproduce on the current template

Company page (`/co/brenntag.html`), both directions:

| Width | AR overflow | EN overflow | Search box (AR) | Sign-in (AR) |
|---|---|---|---|---|
| 360 | 0 | 0 | 227 px | 44 px box at x 28-72, inside |
| 390 | 0 | 0 | 257 px | 44 px box at x 28-72, inside |
| 768 | 0 | 0 | header search not rendered at this width | inside |
| 1024 | 0 | 0 | same | inside |
| 1440 | 0 | 0 | same | inside |

Home page, both directions: **overflow 0 at every one of the five widths.** The only elements outside the
viewport are the user drawer and the sections carousel, both deliberately off-canvas inside their own scroll
containers, and the document itself never scrolls sideways.

The fixed-width search box the finding names is no longer fixed: it is 227-257 px at phone widths and inside
the column. The header rules that fix it are **byte-identical on production and on the branch** (the CSS window
around `header.top` compares equal between `https://pharmandi.com/co/brenntag.html` and the built page), so this
measurement describes production as it stands, not only the branch: AUD-19 was closed by the earlier header
work already in the deployed commit.

One correction to my own harness: a first run reported a `span.t-ar` 26 px outside the viewport at 360 and 390.
That was measured before the mobile rules and the Arabic web font had settled; re-measured after
`document.fonts.ready`, the label is clipped as designed (1 px, hidden) and the button sits at 28-72 px inside a
390 px viewport. No defect.

### AUD-21 - the wrong CV banner: fixed

The CV tile in the sections row carried the English banner in its markup
(`assets/home/cvs-banner-en.webp`), so an Arabic visitor saw the English picture in that tile while the CV
section below it showed the Arabic one - the section already chose its picture in a script placed at the image.
Both pictures are in the tile's markup now and **CSS** keeps the one the document's own language asks for
(`html[lang="ar"] .hp-cc .cc-img-ar{display:block}` and the reverse), so the choice is made at parse time, before
any fetch, and no script decides it.

Verified in both directions on the branch build: in Arabic the tile renders `cvs-banner-ar.webp` with the
English file hidden; in English the reverse. Screenshots `phase7/cvtile-ar.png` and `phase7/cvtile-en.png`.

**The honest limit on the "JavaScript disabled" acceptance test.** This is one static document that decides its
language at runtime: the `<html lang>` attribute is set by an inline script in the head, and there is no
server-side language negotiation on GitHub Pages. So with JavaScript switched off the document stays
`lang="en"` and shows the English banner - the correct banner for the language that document is actually in, but
not an Arabic page. A true Arabic initial render without JavaScript needs a separate Arabic document (for
example a built `/ar/` copy), which is a decision about the site's structure, not a fix I should make on my own.
Recorded for him with that framing.

### Arabic register sweep, second pass (27 Dec, 22:48)

The claim line and panel on the company page were still colloquial - agent copy from the claim build, not his
words. Fixed, in both template files that render them (`build.py`, `co_page.py`):

| Was | Now |
|---|---|
| «هل دي شركتك؟» | «هل هذه شركتك؟» |
| «الدخول بإيميل شغل، مش إيميل مجاني، والطلب بيتراجع قبل ما أي حق تعديل يتفتح.» | «الدخول ببريد عمل، وليس بريدًا مجانيًا، ويُراجع الطلب قبل فتح أي حق تعديل.» |
| «الصفحة دي معمولة من بيانات شركتكم المنشورة على موقعكم الرسمي. استلموها في دقيقة، وعدّلوا أي حاجة تحبوها.» | «هذه الصفحة مبنية على البيانات التي تنشرها شركتكم على موقعها الرسمي. استلموها في دقيقة، وعدّلوا ما تشاؤون.» |
| «الصفحة دي معمولة من قائمة رسمية منشورة، والاسم زي ما هو مكتوب فيها… بتاعتكم.» | «هذه الصفحة مبنية على قائمة رسمية منشورة، والاسم كما هو مكتوب فيها… الخاصة بكم.» |
| «اكتب بريدك على دومين الشركة. هنبعت رسالة تأكيد، وبعدها الصفحة تبقى تحت إيدك.» | «اكتب بريدك على نطاق الشركة. سنرسل رسالة تأكيد، وبعدها تصبح الصفحة تحت إدارتكم.» |
| «معاينة فقط: مفيش أي حاجة بتتبعت فعلاً من الصفحة دي.» | «معاينة فقط: لا يُرسَل أي شيء فعليًا من هذه الصفحة.» |
| «الصفحة دي بقت تحت إيدكم» | «هذه الصفحة أصبحت تحت إدارتكم» |
| «كل اللي مكتوب هنا جاي من بيانات شركتكم…» | «كل ما هو مكتوب هنا مأخوذ من بيانات شركتكم…» |
| «كل تعديل بيتحفظ باسم الحساب اللي عمله ووقته.» | «كل تعديل يُحفظ باسم الحساب الذي أجراه ووقت إجرائه.» |
| «الاستلام من الزرار اللي فوق…» | «الاستلام من الزر أعلاه…» |
| «الصفحة دي مبنية من بيانات عامة» | «هذه الصفحة مبنية من بيانات عامة» |
| «جمعناها من موقع الشركة الرسمي… ومفيش فيها حاجة من عندنا. لو دي شركتك…» | «جمعناها من موقع الشركة الرسمي… وليس فيها شيء من عندنا. إن كانت هذه شركتك…» |
| «شركات تانية» / «انتقل لصفحة شركة تانية من غير ما ترجع للقائمة» | «شركات أخرى» / «انتقل إلى صفحة شركة أخرى دون الرجوع إلى القائمة» |
| «الصورة دي رفعتها الشركة بنفسها…» | «هذه الصورة رفعتها الشركة بنفسها…» |

**The inventory the sweep should have produced the first time.** Every Arabic string in the three files this
programme edits (`company-pages/template/build.py`, `co_page.py`, `site/index.html`) was scanned for dialect
markers (مفيش، مش، تاني، استنى، خلاص، بتاع، حاجة، عشان، لسه، اللي، دي، ده، تبقى…). The result is
`audit/2026-12-27/arabic-register-inventory.json`: **54 strings remain**, each with its file and line. They are
**not this programme's copy** - they are the site's existing text (error messages, auth feedback, the CV section
intro, drug-list notes) and I have not rewritten them, because his own words are his to change and a bulk
rewrite of live copy by an agent is exactly the kind of silent change he objected to. They are listed for him,
with the file and line, so he can decide string by string.

One of them is worth naming here because it is the same class of copy as the claim line:
`site/index.html:3554` «الصفحة لسه بتحمّل. استنى لحظة واضغط تاني.» - a backend-not-ready message. Its فصحى form
would be «الصفحة قيد التحميل. انتظر لحظة ثم اضغط مرة أخرى.»

## Phase Eight: performance, first measurements (27 Dec, 22:46)

Setup: headless Chrome 1440x900, cold cache, three runs, median, `https://pharmandi.com/index.html`. Script
`/workspace/shot/perf.cjs`. **These are the "before" numbers, production as it stands.**

| Measure | Production now | Target |
|---|---|---|
| HTML document (wire, gzip) | **212 KB** | below 200 KB |
| DOM nodes | **36,326** | below 5,000 |
| DOMContentLoaded | **1,319 ms** | below 1 s where achievable |
| Total transfer | 1,077 KB | - |
| Requests | 60 | - |
| JavaScript | 210 KB | - |

The handover's 1.9 MB document is 1,979,764 bytes uncompressed and 207,797 bytes gzipped, so it is the DOM and
the gzipped size that miss the targets, not the raw file alone. The 36,326 nodes are the company directory
rendered into the home document, which is the item the brief names first: moving the directory to paginated
loading is the change that moves both numbers, and it is not built yet - it is the next piece of work in this
phase, not a claim.

### The directory: what the nodes are, and the constraint that decides the fix (27 Dec, 22:50)

Measured on the branch build in the browser, not guessed:

| Part of the page | DOM nodes |
|---|---|
| whole document | 36,350 |
| `#companies` section, of which `#co-static` holds the directory cards | **30,241** (`#co-static`: 30,239) |
| `#production` | 2,819 |
| `#cvs` | 1,221 |
| `#quality` | 367 |

So 83% of the DOM is the company directory: 1,002 cards at roughly 30 nodes each.

**The crawl path, proved before anything is changed.** In the served HTML, with no JavaScript run at all, the
home page carries **1,002** `href="/co/<slug>.html"` links, and `sitemap.xml` lists **1,002** company URLs
(1,005 addresses in total). Those links are the crawl path to the company pages, and the brief requires them to
stay in the HTML rather than appear only after a fetch.

**What this means for the fix.** The node target (5,000) and the HTML target (200 KB gzipped) cannot both be met
by the simplest pagination - fetching cards on demand - without moving those 1,002 links out of the served HTML.
Two designs keep them and are the candidates for the build:

1. **Compact links plus a first page of cards.** The build replaces the 1,002 rendered cards with cards for the
   first page only, and keeps every company in the HTML as a plain `<li><a>` list inside a collapsed container
   that costs no layout (about 2 nodes per company, ~2,000 instead of 30,239). The rest of the card markup moves
   into a JSON block the page renders on "show more" or on a search. This reaches the node target; the gzipped
   document barely moves, because the card markup is still in the file, so the 200 KB target is likely still
   missed.
2. **Real static directory pages.** The directory splits into static pages of ~50 companies each, with
   `rel="next"`/`rel="prev"`, linked from the home page, and the home page keeps only the first page's cards.
   Both targets move, and every company stays linked in static HTML - but the home page stops carrying the
   whole directory, which is a visible change to a page he designed.

Neither is built. Both change the home page's structure, and the first one changes how search behaves (it would
run over the JSON rather than over cards already in the DOM), which needs its own test rather than a rushed
edit at the end of a run. Recorded here with the numbers so the next step starts from facts, and the current
numbers stand: **212 KB gzipped, 36,326 nodes, 1,319 ms DOMContentLoaded.**

### AUD-13 design 1: the extractor is built and measured, the client side is next (27 Dec, 22:51)

`scripts/paginate-directory.mjs` takes the built home page and splits the directory: cards for the visible page,
the rest as data, and **every company kept as a plain `<li><a href="/co/<slug>.html">` link** in a collapsed
container. Dry run on the current build:

| Measure | Result |
|---|---|
| cards found in the served page | 1,002 |
| cards kept for the visible page (36) | 36 |
| cards carried as data | 966 |
| **static company links kept in the HTML** | **1,002** |
| card markup taken out of the rendered DOM | 1,449 KB |
| data block | 1,534 KB |

The link count is the point: the crawl path is unchanged, which is the constraint that decided the design.

**It is deliberately not wired into `build-site.mjs` yet**, and the page is unchanged. The reason is in the
page's own code: the directory search filters cards that are already in the DOM, so with only 36 cards present a
search would quietly return a subset. The client side has to render more cards from the data block and search
over it, and that is the next piece of work - with the search test the reviewer set: a name query, a country
query, both together, a query with no results, and the Egypt-first default, each returning the same set the
current search returns.

Prediction, recorded before it is measured: the node count falls by about 29,000, and the gzipped document stays
near 212 KB, because the card markup is still in the file as data. The 200 KB target will very likely still be
missed, and that will be reported as it measures.

### AUD-13 design 1, deferred-JSON version: the document target is met (27 Dec, 22:52)

Changed on the reviewer's instruction: the card markup is **not** embedded in the page. It is written as a
static asset, `dist/data/co-cards.json`, fetched the first time the page needs it (first search, first "show
more"), and the 1,002 plain `<li><a>` links stay inline. Measured on the built file, applied to a copy and
reverted afterwards (the page in the repo is unchanged):

| Measure | Before | After (measured) | Target |
|---|---|---|---|
| home document, raw | 1,933 KB | **469 KB** | - |
| home document, gzipped | 205.5 KB | **97.0 KB** | below 200 KB - **met** |
| company hrefs in the served HTML | 1,002 | **1,038** (1,002 in the link list plus the 36 rendered cards' own links) | must stay 1,002 |
| DOM nodes | 36,350 | **9,348** | below 5,000 - **not met** |
| `#companies` section | 30,241 | 3,239 | - |

**The node target is not reachable by this change, and the arithmetic says so.** With the directory reduced to
36 cards and 1,002 links, the section is 3,239 nodes and the rest of the page is **6,109** - so even a page with
no directory cards at all stays around 6,100 nodes, above the 5,000 target, with `#production` at 2,819 the next
largest. Meeting 5,000 would mean cutting sections he designed, which is not this programme's business.

Cost to record with the win: the deferred asset is 1.67 MB raw (about 1,534 KB of card markup plus JSON
escaping). It is fetched once per session, on first need, and it is cached like any other static file - but it
is a cost, and the request count and bytes on the wire have to be measured with it counted in when the client
side is finished.

Not wired into the build yet, and the page is unchanged: the client side still has to fetch the asset, render
more cards, and search over it - the page's search reads the cards that are in the DOM at load.

### AUD-13: exactly what the client side has to change, so it is one job not three (27 Dec, 22:54)

Written down because it is the piece that decides whether the gain ships, and because the page's search is the
one part that cannot be bolted on:

* `site/index.html` line ~11795 holds the directory search. It collects `cards` from the DOM **once, at load**,
  builds `meta` from them, sorts Egypt first, and the filter handlers then read `meta`. So appending cards later
  without rebuilding `meta` would give results that silently ignore the new cards - the failure mode that makes
  a search look broken rather than slow.
* The fix is to make that collection step a function that can run again (`collect()`), have the deferred fetch
  call it after appending, and recompute the country and role counts in the same pass so the two selects keep
  their numbers. That is a contained edit inside one IIFE, but it has to be done in one go with the search test
  attached, not in halves.
* Then: `#co-more` appends the next page from `data/co-cards.json`, the fetch is cached for the session, and the
  five search cases the reviewer set are run against the paginated page - name, country, both, no results, and
  the Egypt-first default - each compared with what the current page returns today.

Nothing of this is applied. The page in the repo is exactly as it was before the measurement.

### The no-JavaScript trade-off, stated plainly (27 Dec, 23:05)

This is the honest cost of design 1 and it belongs in the report in these words:

* **With JavaScript on** - which is every ordinary visitor - the directory is complete: 36 cards render at once,
  the rest arrive from `data/co-cards.json` on the first search or the first "show more", and every filter
  returns the same set the unpaginated page returned. Verified: search, clear, search again, and the country
  filter, with no double rendering and no cards lost (card count and distinct slugs agree at every step).
* **With JavaScript off** - a crawler, or a person with scripting disabled - the page offers the **36 rendered
  cards as browsable** entries, and the other **966 companies as links only**, inside a list that is hidden
  because its job is the crawl path, not the reading experience. They are reachable, not browsable.

So the sitemap and the link list keep every company discoverable, which is what the brief required, but a
no-JavaScript visitor cannot page through the directory the way a normal visitor can. If that is not acceptable,
the alternative is design 2 (real static directory pages), which is a structural change to the home page and his
decision.

NEW-09 is fixed: the link list was escaping an already-escaped attribute, so three names read `&amp;amp;` in the
anchor text - the text a crawler reads. The name now goes in as it is, and the built page contains zero
`&amp;amp;`.

Screenshots of the directory itself, cropped to the section, captured the same way for both states (headless
Chrome, the section's own rectangle, the same clip height, `#companies` route so the view is active):

| Pair | Live site (before) | Branch (after) |
|---|---|---|
| Arabic 1440 | `sec-live-ar-1440.png` d5874d8c | `sec-branch-ar-1440.png` b41b62be |
| English 1440 | `sec-live-en-1440.png` 05828482 | `sec-branch-en-1440.png` 78428d51 |
| Arabic 390 | `sec-live-ar-390.png` 2c423671 | `sec-branch-ar-390.png` 1f2147f4 |
| English 390 | `sec-live-en-390.png` 9bacc066 | `sec-branch-en-390.png` 03606c48 |

Every pair differs, checked by md5 rather than by eye. The live pictures read "1002 of 1002 companies" with no
load-more control; the branch pictures read "36 of 1002 companies" with the control beside the cards, which is
the change. An earlier attempt at these pictures produced three identical pairs and a crop of the hero, because
the section is only laid out on its own route and the clip was computed by hand; that attempt is discarded and
the files are gone.

The load-more control is bilingual in the same way as the rest of the page (`t-ar` / `t-en` spans), because the
first version rendered "Show more companies" on the Arabic page - caught in the screenshot before it went
anywhere.

### The "reorder" was the load-more tile, and the order is now proved identical (27 Dec, 23:18)

The first Arabic pair appeared to reorder the directory: live opened on الأندلس (AA), Al-Mottaheda (AM), Adwia
(AP), Masragawy (MT), and the branch seemed to start one company later. The order had not changed. **The
load-more control was a full card-sized tile inside the grid**, so in right-to-left reading it took the fourth
cell of the first row and pushed Al-Andalous into the second row. A blue block where a company should be, and a
directory that looks like it reordered itself - both from the same mistake.

Fixed: the control is its own full-width row under the cards, centred, and it is ordered last whatever order the
cards are appended in (`#co-static .cogrid #co-more{grid-column:1/-1;justify-self:center;order:9999}`). It also
carries both languages now, so the Arabic page shows «اعرض المزيد من الشركات».

Proof that the order matches production, taken from the served HTML of both, not from a picture - the first
twenty slugs are identical:

```
1. masragawy-test                     11. amcomed-for-pharmaceutical-and-chemical-industries
2. adwia-pharmaceuticals              12. amoun-pharmaceutical-company
3. al-mottaheda-for-chemicals-medical-products   13. amriya-for-pharmaceutical-industries-formerly
4. al-andalous-pharmaceutical-industries          14. apex-pharma
5. alawael-for-pharmaceutical-industries          15. arab-drug-company-for-pharmaceuticals-and-chemical-industries-adco
6. alexandria-pharmaceuticals-...                 16. arab-caps
7. alfacure-pharmaceuticals                       17. art-pharma-for-pharmaceutical-industries
8. aljamjoom-pharma-for-pharmaceutical-industries 18. astrazeneca-egypt-for-pharmaceutical-industries
9. allmed-middle-east                             19. atco-pharma-for-pharmaceutical-industries
10. alpha-chem-advanced-pharmaceutical-ind-acapi  20. ateco-pharma-egypt-for-pharmaceuticals
```

**Masragawy Test Company is live and publicly visible in the directory** with its "TEST LISTING" badge. It is
not deleted, because the claim flow still needs it; it stays on the cleanup list with the other test artefacts,
and it is recorded here so it is not mistaken for a real company.

### CV access: his rule is the gold seal, and the rules file is what is stale (27 Dec, 23:45)

The five failing tests were a symptom of a three-way disagreement, and the direction matters: **his rule is the
gold seal alone** (stated 12 Dec, restated 17 Dec, and it is what the approved site wording says; subscriptions
were paused on 12 Dec). So:

* **The page** (`cvViewer()`, narrowed on 26 Dec) is right: gold seal opens, nothing else does.
* **`firestore.rules` `cvAccess()` is stale.** It still opens CVs for `goldSealed()` **or** a verified company on
  `premium`, `plus`, or with `cvGrant` - the paused subscription model. That is a server-side defect: the moment
  subscriptions resume, a plan company reads CVs his rule says it may not. It needs a rules change and a deploy,
  which is his decision, and it is recorded as one.
* **The page's own card menu** still answered from the paused plan and grant, so a Premium company was told CVs
  were open on its card and then refused when it tried. The menu now reads the same gold seal the directory
  paints on the card (from `companies/{slug}.badge`, the only document he writes), and answers Closed when no
  seal is painted - the safe direction.
* **`cvViewer()` was also missing `!suspended`**, which the rules do carry, so a suspended gold-sealed company
  was shown a list the rules would refuse. Added.

Two things the auditor asked for, answered read-only and by count only:

* **Accounts on `premium`, `plus`, or with `cvGrant` true today: 0, 0 and 0.** Six account documents exist, all
  `plan: free`. The rules path is dormant, not live exposure, today.
* **Can a company write `plan` or `cvGrant` to its own account document?** **No.** `accounts/{uid}` allows
  `update` only for `isAdmin()`, and only for `cvGrant` (bool) or `plan` (in basic/premium/plus, and only with
  the company's own card moving to the same plan in the same batch). `create` allows only `plan: 'free'` and
  `verified: false`. So the dormant path cannot be opened by a company itself.

The test matrix now encodes his rule with the seal as a dimension: gold opens on basic, premium and plus; no
seal refuses premium, plus, basic-with-a-grant and free; a suspended gold seal refuses. **167 tests pass, 0
fail.**

## Phase Nine: security and repository hygiene (27 Dec, 23:46)

### AUD-18 - the exposure inventory, for his decision. Nothing changed.

Read-only, through the GitHub API and the local tree. No pull request, branch, history or visibility was
touched.

**The repository.** `mahmoudmesrega/pharmandi` is **public**. 0 forks, 0 watchers, 100 branches, 64 pull
requests (all but one closed; #65 is open), default branch `main`, created 2026-11-28, history pack ~56 MB,
12 open issues.

**What is exposed in it, by type and count - no personal data printed here or in the report:**

| Type | Count | Where |
|---|---|---|
| Company records carrying an email address | 107 (71 generic mailboxes such as info@, 38 named mailboxes) | `company-pages/records/*.json`, and the served company pages built from them |
| Company records carrying a phone number | 185 | same |
| Company records carrying a website | 251 | same |

These are company contact details gathered from official sites and public rosters - the directory's own data,
not private customer data. There is no CV, no applicant record and no private document in the repository: CVs
live in Firestore and R2, and the CV directory is a client of them, not a copy of them.

**Credential exposure: none found.** No private key, token, password or service-account JSON is committed; the
workflows reference a `service_account` secret by name only. One thing to check rather than assume: the Firebase
**web** API key is committed in six files (it is a public client key by design, and is only safe if it carries
HTTP-referrer and API restrictions in Google Cloud). Verifying those restrictions is a console check for him.

**Impact if the repository is made private:** forks and clones keep working with their existing copies; the
GitHub Pages site served from it is the deployment path and would need checking before the switch; open PR #65
would stay but its CI may lose its token; nothing on the live site changes by itself.

**The two options, with consequences:**

* **A - make the repository private.** Immediate: new exposure stops, the 38 named mailboxes stop being
  crawlable from GitHub. Existing clones, forks (there are none) and the history keep the data. Cost: if Pages
  is served from this repository, the site's publishing path must be re-pointed first, and any CI that assumes a
  public repository needs a token. It also removes the public record of the work.
* **B - remove the data from the refs and rewrite history under an approved plan.** Removes the data from the
  default branch and the reachable history, and needs a coordinated force-push across 100 branches and 64 pull
  requests - the highest-risk operation in this programme, with a full bundle backup and a rollback rehearsal
  before it starts. Forks and clones keep whatever they already have, so it is only complete if the repository
  is also made private (or the data is rotated/removed at source).

Recommendation, stated as a recommendation and not a decision: **A first** (it is reversible and immediate),
and B only if he wants the history clean as well - with the caveat that B without A does not remove anything
from copies that already exist.

### AUD-16 - DMARC: the current state and a staged plan. No DNS change made.

Measured over DNS-over-HTTPS today:

* **SPF:** `v=spf1 include:_spf.mx.cloudflare.net ~all` - present, one include, soft fail.
* **MX:** three Cloudflare routes (`route1/2/3.mx.cloudflare.net`) - mail is received through Cloudflare Email
  Routing.
* **DMARC:** `_dmarc.pharmandi.com` returns **no record** (NXDOMAIN). That is the finding, confirmed.
* **DKIM:** selectors are not enumerable from outside; Cloudflare Email Routing's DKIM must be confirmed in the
  dashboard before any policy is enforced, or a `quarantine`/`reject` policy could discard legitimate mail.

The staged plan, each stage needing his approval before it happens:

1. **Inventory the senders.** Every legitimate sender of `@pharmandi.com` mail: Cloudflare Email Routing
   forwarding, any mailbox he sends from, any transactional sender. The site publishes `pharmandi9@gmail.com`
   as its contact address, which is a Gmail address and not a sender from this domain - so it does not affect
   DMARC, but it should be named in the inventory so nobody assumes it does.
2. **Confirm DKIM.** Enable/verify Cloudflare's DKIM for the domain and record the selector. Without it, SPF
   alone gives no alignment guarantee.
3. **Publish `p=none` with a reporting address** (`rua=`), and collect aggregate reports for two to four weeks.
   Nothing is blocked at this stage; it only measures.
4. **Review the reports** and fix every legitimate source that fails alignment.
5. **Move to `p=quarantine` with a small percentage**, then to full quarantine, then to `p=reject`, each step
   after a clean reporting period.
6. **Keep SPF aligned** with whatever the final policy says, and re-check after any sender change.

Nothing in that plan is a change I can make: DNS is his, and a wrong DMARC policy silently drops his mail.

## The 28 Dec brief: Gold Seal as one entitlement (28 Dec, 07:16)

His new brief (received 28 Dec, `/workspace/brief-2026-12-28.txt`) settles two things that were parked and
makes the Gold Seal one central entitlement. Work done on the branch, nothing deployed.

**Settled by the brief, so no longer open:** the repository stays **public** (no visibility change, no history
rewrite, no PR deletion); and the paid-plan/`cvGrant` CV path is **obsolete and comes out**.

### 1. The CV path is removed from the rules and the Worker

* `cvAccess()` in `firestore.rules` is now `signedIn() && notSuspended() && goldSealed()`. The plan and
  `cvGrant` branches are gone.
* `cvReader()` in `workers/pharmandi-upload/worker.js` returns `goldSealed(user)` and nothing else.
* Counts taken before the change, kept in the record: **0 accounts on premium, 0 on plus, 0 with cvGrant
  true** - the removed path opened nothing for anyone, and a company cannot open it itself because only an
  admin can write those fields.

### 2. One entitlement, with its source and its lapse

The seal lives on `companies/{slug}` and stays admin-written only. Two fields join the badge:

| Field | Values | Meaning |
|---|---|---|
| `sealSource` | `manual` or `subscription` | the owner's trial approval today; the highest paid tier when subscriptions exist (nothing writes it yet) |
| `sealUntil` | int, epoch seconds | `0` = no expiry (the manual trial seal); otherwise the moment a subscription-derived seal lapses |

`goldSealed()` is the one test: the owner binding on `companyOwners/{slug}`, a yellow badge on the same page,
and `sealLive()` (`sealUntil == 0 || sealUntil > request.time`). The Upload Worker makes the same three checks
with the caller's own token, and now honours the lapse too. The page keeps drawing from the yellow badge.

The seal never carries admin rights: `isAdmin()` reads `admins/{uid}` and nothing in this path touches it, and
a company cannot write `badge`, `sealSource` or `sealUntil` because the company document's create and update
allowlists are admin-only.

`tests/gold-seal-entitlement.test.mjs` (new, 6 cases) reads the rules, the Worker and the page and fails if any
layer grows its own answer again: a plan path, a grant path, a seal without a lapse, or a seal that reads the
admin collection. Full suite: **173 pass, 0 fail**.

**Rules compile, nothing released.** The narrowed and extended ruleset compiles against the Firebase Rules API
(`CREATE RULESET 200`, ruleset `9e3e1a2a-ea2d-4376-a144-3eb63b39abeb`). The live release still points at
`f66041d5-4ba9-4f7b-a1a9-79a5eca3f561` from 26 Dec - unchanged, as it must be until he approves.

### 3. Deliberately not done

**Which sections require the seal is unchanged.** The brief lists Marketplace, Production, Quality and Supplies
as Gold Seal services, but his standing rule is that the site is open to everyone except CVs and APIs and that
anyone may browse Marketplace. Locking those sections behind the seal would close the site to every visitor who
has not registered. The mechanism is built; the requirement list waits for his answer.

### Still open from this phase

* The counters disagree with the data before any test. `scripts/reconcile-cv-stats.mjs` counts the CV
  documents and compares them with `cv_stats`; on production today it reports **0 CV documents** against
  counters of pharmacy 1, technical 1, bachelor 4 - six CVs published in the totals that do not exist.
  The script writes nothing without `--apply`; correcting the totals changes what the public sees, so that
  is his decision, not mine.
* A second press of "Add your CV" opened a "Which one are you? Company / Personal" chooser instead of the
  form, and a CV was written anyway. Two defects in one path.
* With the 404 fix in, the create-then-delete cycle needs re-running to show the counter falling 2 to 1 and
  the record going. That is the next step, not a claim.

Side findings:
* The vault entry "Pharmandi QA cand 2" holds a password for pharmandi9+qa.cand@gmail.com, an address that
  is not one of the eleven accounts in the project: the site answers "Wrong email or password". Left in
  place, flagged for correction.
* `/cvs.html` is a 404. The CVs section is the home page anchor `#cvs`. Checked: nothing in `site/` or
  `scripts/` links to it, so it is a missing convenience URL, not a broken link.

### The counter increment on delete: why it has never executed (27 Dec, 22:02)

Third run, one CV, create then delete, on the deployed site:

| Step | cvs documents | cv_stats.pharmacy |
|---|---|---|
| before | 0 | 1 |
| one CV added through the page | 1 | 2 |
| two confirmed presses of Remove my CV | 1 | 2 |

The create path moves the counter correctly. The delete path never reaches its counter write, and the
reason is now known rather than guessed:

* The page's `cvRemove` deletes the uploaded file first and only then the record, and it takes the file
  URL from the row `cvMine()` returns.
* `cvMine()` only looks at the CVs the page has loaded, which is the public directory - approved CVs only.
  A pending CV is not in it.
* The fallback for that case calls `BE.myCv()`, and on the deployed page **`BE.myCv` is not a function**.
  Proved directly from the signed-in page: `typeof BE.myCv` throws `BE.myCv is not a function`.
* So the file URL is empty, `deleteCvFile('')` answers false without trying, and the page says "Your CV was
  not removed". The record and the counter are never touched.

The worker is not the problem: the same signed-in page calling the worker's DELETE on the CV's own file URL
got `200 {"ok":true,...}`.

So AUD-10's real body is not the increment - the increment works on create - it is that a candidate cannot
remove a pending CV at all, and the counter therefore cannot fall. The 404 fix from 5d376758 is still
correct and needed, but it is not the cause of this.

Fix needed, on the branch: give the delete path the CV's own row. Either the page keeps the row it wrote at
upload time (it has the id and the URL), or `BE.myCv` is restored. Both are small; the first is the smaller
change and does not add a read.

### A test hook in the build script, recorded on purpose

`scripts/build-site.mjs` carries `PM_ORPHAN_TEST`, which deletes one built page just before the directory
integrity check runs. It exists so the refusal can be proved end to end (`PM_ORPHAN_TEST=1 node
scripts/build-site.mjs` stops with exit 1 and names the slug). It cannot fire without the variable set, and
it is written down here so nobody finds it later and wonders what it is for.

## 28 Dec 2026 - build stages, and the API gate brought to parity

**Build time (parent instruction: treat it as a defect).** `scripts/build-site.mjs` now runs as named stages -
copy, cards, minify, pages, paginate, guard, sitemap, index - with `--stage` to run any subset into the dist/
that is already there, and `--clean` for CI. Each stage prints its own wall time as it ends.

Measured on this box, 1,002 company pages in dist/:

| stage | time | note |
|---|---|---|
| copy, clean (`--clean`) | 100,275 ms | dominated by deleting the previous dist/ (34 s for a 2,000-file tree, 100 s once it held the 1,002 company pages) |
| copy, incremental cold | 39,583 ms | 558 files copied, nothing matching yet |
| copy, incremental warm | 80 ms | 557 unchanged, 1 copied, 0 pruned |
| cards | 457 ms - 51,441 ms | same code, same input; this box's write latency varies wildly |
| minify | 2,952 - 4,150 ms | 19 inline scripts |
| pages | 6,326 - 6,830 ms | 1,002 pages |
| paginate | 135 - 142 ms | |
| guard | 14 - 48 ms | |
| sitemap | 19 - 67 ms warm, 2,943 ms cold | |
| index | 604 - 699 ms | |

Root cause of the overrun: the copy stage, and inside it the delete. Not the directory work - cards, paginate
and guard together are under a second on a normal run. The fix is incremental copy: files are left alone when
size and preserved mtime match, and the prune deletes only paths this stage copied last time that no longer
exist in site/, tracked in a manifest outside dist/ and gitignored, so generated trees (co/, data/, js/,
sitemap.xml) are never touched.

**Full build verified end to end** (stage by stage, after the change): 36 visible cards + 966 as data, 1,002
company pages, "0 cards without a page, 1002 linked from the directory list", sitemap 1,005 addresses with
1,002 company pages, company index 1,002 names, home page 457 KB raw / 96.8 KB gzipped, `id="co-more"` present.

**API gate parity (commit 57715375).** The rules' apiData read is `isAdmin() || (signedIn() && notSuspended()
&& goldSealed())` (:852). The page's `apiGateState()` added `ACCT.verified === true` on top. Since
`goldSealed()` (:825) calls `ownsCompanyPage()` (:638), which requires `email_verified == true`, the page's
extra test was dead code: the seal already implies a verified caller. The page now makes the same test as the
rules. `tests/api-gate-parity.test.mjs` pins one seal function per runtime, both restricted services reading
it, and no separate verification test on either side.

Corrected statement for the report: email verification is not a separate API or CV entitlement - it is implied
by the seal, because the seal test requires it. Job ads additionally require `verifiedUser()` outright (:135).

## 28 Dec 2026 - section E acceptance matrix, run against the real rules

The Firebase CLI is not installed here and cannot be installed (no npm network), but the emulator jar takes
the rules file directly (`--rules`), and the emulator accepts tokens minted in the page's own shape. So the
matrix runs here without the CLI:

    node firebase/cv-acceptance-matrix.mjs      (java + the cached emulator jar; FIREBASE_JAR / EMU_PORT override)

12 cases, 12 pass, against `firebase/firestore.rules` as committed:

| case | expected | got |
|---|---|---|
| sealed verified company reads another applicant's approved CV | allow | 200 |
| sealed verified company reads a pending CV | refuse | 403 |
| blue seal reads a CV | refuse | 403 |
| suspended sealed company reads a CV | refuse | 403 |
| applicant reads their own pending CV | allow | 200 |
| another account reads that CV | refuse | 403 |
| signed out reads a CV | refuse | 403 |
| admin reads a pending CV | allow | 200 |
| another account deletes my CV | refuse | 403 |
| owner deletes their own CV, counter in the same batch | allow | 200 |
| the public counter after that delete | 5 -> 4 | 4 |
| replaying the same delete | refuse | 403 |

The last two together are the "exactly once" proof: the counter moved by exactly one on the real delete, and
the replay that would move it again is refused because the CV is already gone.

## 28 Dec 2026 - Phase Two acceptance matrix (companyClaims, adCaps, capRequests)

`node firebase/claims-acceptance-matrix.mjs` - same harness as the CV matrix: emulator jar with `--rules`,
synthetic records, tokens minted in the page's shape. 19 cases, 19 pass against the committed rules.

companyClaims: the claimant creates their own pending claim (allowed); a claim naming another account
(refused); a claim created already approved (refused); the claimant approving their own claim (refused); the
admin approving it (allowed); a stranger reading it (refused); the claimant reading their own (allowed); a
stranger listing the queue (refused); the admin listing it (allowed).

adCaps (AUD-08): an account reads its own caps (allowed); another account reading them (refused); an account
resetting its own pending counter to zero (refused); an account raising its own cap (refused); the admin
setting a cap (allowed).

capRequests: a company asking in its own name (allowed); asking in another account's name (refused);
approving its own request (refused); the admin approving it (allowed); another company reading it (refused).

Two harness notes, both mine and not the rules: a document update has to carry an updateMask or the emulator
replaces the document and the diff checks refuse it, and a field cannot be both written and transformed in
the same update. Both were fixed in the script, not in the rules.

## 28 Dec 2026 - the ad path: guards added, and one unexplained evaluation error

`pendIncOk`, `adDayOk` and `gapOk` now guard every `getAfter()` with `existsAfter()` and read fields with
defaults, so a batch that does not write one of the counters compares against a default instead of
dereferencing a missing document. That is a clarity and denial-quality change; it does not alter who may post.

It did NOT remove the emulator's evaluation error on the ad create path: a minimal marketplace ad that writes
only the ad document still returns 403 with "evaluation error at L135" rather than a plain denial, after the
guards. So the error comes from another clause in `okAd` or from a helper it calls, and it is not yet
identified. What that means for the report:

- the guards stay (they are the right shape and they make the counter proofs readable);
- the claim "a batch missing a counter write is refused cleanly" is NOT yet proved, so it is not claimed;
- the next step is a bisect of `okAd`'s clauses against the emulator: create the ad with each optional field
  removed in turn and see which clause raises. That is a 20-minute job with the harness already in place,
  and it is the first thing to do next window.

### The ad-create evaluation error: what has been tried

Attempts so far, all against the emulator with the committed rules:
1. hand-assembled batch, counters as transforms - evaluation error at the ads create rule (L135);
2. the same with `existsAfter()` guards on every `getAfter()` in pendIncOk, adDayOk and gapOk - the same error;
3. a batch mirroring the page's own createAd write for write (ad, adCaps{pending+1, ad}, counters/adDay,
   adCounters, counters/lastAd, audit row) - "Payload isn't valid" (400), which is the REST shape, not the rule;
4. the same batch without updateMask/transform mixtures - back to the evaluation error at L135.

So the raise survives every variation of the write shape, including one that writes all five documents the rule
reads. That points at a clause inside `okAd` itself rather than at a missing document. Next: bisect okAd's
clauses (create the ad with one optional field removed at a time, starting with `dayStart`, `images`, `logo`,
`price`, `cur`, `cond`), and check `duration.value(24, 'h')` against the emulator's clock handling. Nothing in
the rule has been changed to make a case pass.

## 28 Dec 2026 - the company flow, run on the live site

Run against https://pharmandi.com as it stands (live ruleset f66041d5, live build from 26 Dec), signed in
through the site's own dialog as the test company account. Nothing deleted; one field saved in the test
company's dashboard as the company itself.

| step | result | evidence |
|---|---|---|
| 1. company signs in | PASS | signed in as pharmandi9+qa.company@gmail.com through the site dialog; the page reports that account |
| 2. claims its page | PASS in the database, FAIL on the page | companyClaims holds the claim and a second account's rejected claim on the same company; the public page still shows the "claim this page" invitation |
| 3. admin approves in one press | PASS | companies/masragawy-test (badge yellow) and companyOwners/masragawy-test (approvedUid) share approvedAt 1798373380525 and the same approvedBy - one batch, two documents |
| 4. seal shows on the public page | FAIL | no badge, seal, gold or verified element on /co/masragawy-test.html; the word appears only in stylesheet and script text. Screenshot: cloud-browser-20261228-071304.png |
| 5. company edits its page and it saves | PASS in the dashboard, FAIL on the page | one-line saved, "Saved", value still there after a reload; the same line is absent from the served /co/masragawy-test.html |
| 6. a second account cannot edit | PASS at both levels | page answers "This account is not approved for a company page"; against the live ruleset the owner write is 200, the second account 403, signed out 403 |

Two defects found while running it:

- **The dashboard opens empty.** Every field - name, one-line, address, phone, email, website, contact person -
  is blank for a company whose public page has content, so the form does not prefill from the record. A company
  that saves from it writes blanks over fields it never saw.
- **Edits never reach the public page.** The dashboard writes companyProfiles/{slug}; the public company page is
  built from the static records. The write is correct and the page cannot show it, so "a claimed company can
  edit its page and it actually saves" is true only of the dashboard today.

The live ruleset is saved verbatim at audit/2026-12-28/live-rules-f66041d5-4ba9-4f7b-a1a9-79a5eca3f561.rules
(1,203 lines) and the two profile-write cases were run against that file, not against the branch.

## 28 Dec 2026 - rendering the branch's company page (how, so it repeats)

This box has Chrome at /usr/bin/google-chrome; playwright is what went missing, not the browser. A branch
render is:

    python3 -m http.server 8125 --bind 127.0.0.1 --directory dist &
    google-chrome --headless=new --disable-gpu --no-sandbox --hide-scrollbars \
      --window-size=1280,900 --virtual-time-budget=9000 \
      --screenshot=/downloads/preview-co-page-edit-en.png \
      'http://127.0.0.1:8125/co/masragawy-test.html?lang=en'

`--virtual-time-budget` matters: the seal and the company's saved line are painted by the page's own script
after it loads, so a screenshot taken too early shows the built page without them.

What the render shows, and why it differs from live: the branch page paints the yellow seal beside the name
from companies/{slug}.badge, hides the claim box when companies/{slug} carries approvedAt or a badge, and
paints the company's own saved name and one-line from companyProfiles/{slug}. Live has none of that because
the deployed build is the 26 Dec one.

Not yet done: the dashboard reload proof (open the dashboard as the company, change one line, save, reload,
show the other fields intact). It needs a signed-in session in a browser that can reach this machine, and the
only signed-in browser available is the cloud one, which cannot reach a local server. Options: sign in inside
this box's headless Chrome with the vault credentials (a user-data-dir and the same vault fill through CDP),
or prove it on a preview URL once he allows one.

## 28 Dec 2026 - the separated cut (seal + dashboard only)

Branch `cut/seal-dashboard`, tip `98b1fcbd`, cut from `d1df27de`.

Base finding: ten commits built and compared against the gh-pages artifact. `d1df27de` reproduces it exactly in
size (1,974,504) and differs only in one script's hash - `/js/p18.js`, 2,002 bytes deployed against 1,942 built.
The difference is the start-up wrapper: the live script waits for `DOMContentLoaded`, the built one uses
`window.pmReady(...)`, the fix from e812293b (27 Dec 00:37). No commit after `d1df27de` touches that script, so
the deployed build was taken from a working tree that had the fix applied everywhere except that script - a
deploy mid-edit. The fix is carried in the cut rather than reverted.

The cut carries: `company-pages/template/build.py` (seal slot, claim-box hiding, profile overlay) and the
dashboard changes in `site/index.html` + `scripts/build-site.mjs`. Out on purpose: the job-ad seal clause, the
API gate, the CV gate, any ruleset change.

Proof against the gh-pages artifact: 8-line diff, 4 changed lines, both of them a script hash - `p3.js` (the
dashboard code the cut is for) and `p18.js` (the pmReady fix). The homepage markup is byte-identical.

Render: `cut-co-page.png` (same image as `preview-co-page-edit-en.png`), the cut's own build served locally -
yellow seal beside the name, the company's saved line in place of the record's, no claim box.

## 28 Dec 2026 - NEW-14: the second ad of a sealed company

Reproduced with `firebase/new14-second-ad-probe.mjs` against the committed rules: the first ad (no adCaps
document) is accepted, the second (adCaps exists) is refused with "evaluation error at L135" - a raise, not a
denial.

Eliminated by neutralising one function per run, probe unchanged: the adCaps update rule, ownAdEntersPending,
pendIncOk, adDayOk, gapOk. All five still fail on the second ad, so the raise is inside `okAd`.

Working hypothesis, not yet proved: the per-evaluation document-access limit. On the first ad the counter
documents do not exist, so each `exists()` short-circuits and its `get()` never runs; on the second they exist
and every read executes, taking the evaluation past the limit - which Firestore reports as an evaluation
error, exactly as the adCaps comment already records from 27 Dec. Next: count the accesses, then reduce them.

## 28 Dec 2026 - NEW-14: the design for the next window (not written yet)

Cause (the auditor's, and it holds): every rule evaluation has a budget of ten document reads, and the ad
create was spending it on three counter documents read before and after the batch, plus the company card.
Measurements that pin it:

- With the ad carrying companyUid (what the client sends for a company account) the next ad fails even with all
  five writes present; without companyUid the full five-write ad is accepted and the one after it fails.
- The engine short-circuits an OR: a true branch costs nothing further, a false one denies without raising. So
  the fix is fewer reads in the branch that wins, not a dispatch that has to prove itself safe.

The design, to be written and proved in one pass:

1. **One counter document.** `adCaps/{uid}` carries pending, cap, dayStart, count and the last ad's time. One
   read before and one after proves the pending step, the day cap and the 60-second gap. The client writes it
   in the same batch it already writes adCaps, and stops writing `counters/adDay_` and `counters/lastAd_`.
2. **Transition.** The deployed page in a visitor's cache still writes the old three documents. The new rule
   must accept both shapes for as long as the old page can be in use, or the deploy turns a cached page into a
   permission error for a real company. Decision: accept the old shape by treating a missing `count`/`ts` on
   adCaps as "not carried" and falling back to the old counter documents for that batch.
3. **The card read.** okAd reads `companyCards/{uid}` to compare the card's name with the ad's company text.
   Removing it must not let an ad name a company its poster does not own: the owner row for the slug the ad
   carries has to be checked instead, and the probe must show an owner posting under a different company's
   name refused.
4. **Probe cases**, all against the committed rules in the emulator: ad one accepted; ad two accepted with the
   counters already present; an ad past the daily cap refused by the cap, not by an evaluation error; a
   counter write naming none of the four documents refused; a non-owner refused; a suspended account refused;
   an owner posting under another company's name refused.

### The probe, run against the rules as they stand (baseline, 28 Dec 11:40)

`node firebase/ad-reads-probe.mjs` - 5 of 7 cases pass, and the two that fail are the defect:

| case | today |
| --- | --- |
| a company-bound ad with the counters present | PASS (200) |
| a second ad straight after it | **FAIL - 403, evaluation error** (this is NEW-14) |
| a sixth ad of the day refused by the cap | **FAIL - 403, evaluation error** (the cap never gets to answer) |
| a counter write naming none of the four documents | PASS (403) |
| a non-owner posting | PASS (403) |
| a suspended account | PASS (403) |
| an owner posting under another company's name | PASS (403) |

The last case is the one that matters for the fix: it passes today because the card read is still there, so it
is the case that has to keep passing once the card read is gone. Case eight - both counter shapes accepted -
cannot be written until the merged document exists; it goes in with the fix.

### NEW-15, the emulator-or-rules question (28 Dec 12:5x, incomplete)

Proved so far, each by a run rather than by reading:

- The emulator does deny cleanly in general: `allow create: if false` comes back as a plain denial, not an
  evaluation error. So the evaluation error on the ads create path is real.
- The raise appears as soon as the create rule calls `okAd()`; with the call removed the same write is
  accepted (200), and with the call in place it raises.
- It is not the shape of the expression: the same `keys().hasOnly([...23 names...])` written inline in the
  create line is accepted.
- It is not the definition order: a function defined after the match block that uses it works.
- It is not a truncated body artefact: an `okAd` whose whole body is that one `hasOnly` line still raises.

So it is narrowed to something about calling `okAd` itself in this ruleset, not yet identified. Next test
before anything else on the probe: call `okAd` from a scratch collection with the real body, then bisect
what inside the call the emulator objects to - the goal being a plain answer: emulator, or our rules.

## 28 Dec 2026 - NEW-14 closed as a deploy-order constraint, not a read budget

Settled by measurement: production accepts the shipped page's own ad payload. There is no read-budget defect
in the live rules. What is real is a deploy-order constraint:

- The branch's `adCaps` create rule demanded an `ad` field that the page serving the site today does not send.
- So the branch rules must never go live while an old page can still be cached: that combination refuses the
  first ad of every company.

What changed on the branch (rules, not deployed):

1. `adCaps` create accepts the old shape - `{pending: 1, ts}` with no `ad`. A create cannot reset a counter:
   the document does not exist yet and the count can only be 1. With the field present the old proof still runs.
2. `adCaps` update accepts an increase with no `ad` field (the live page's `increment`). A decrease still has to
   name the caller's own ad that leaves pending in the same batch, because a free decrement is the AUD-08 reset.
3. The gold-seal clause is off the ad create path - his rule, twice, in his own words: the seal is for CVs only
   and ads need no seal. A job ad still has to name the poster's own company card, and it still waits as pending.

The probe now refuses to count an evaluation error as a guard holding (`deniedCleanly`), and it carries three
transition cases (old-shape create, old-shape increment, decrement with no ad). Against the emulator the whole
set reads 2/10 - because the emulator raises an evaluation error on this ruleset for nearly every write,
including writes production accepts. So the emulator cannot certify these rules; certification has to come from
the real project with a test account.

## 28 Dec 2026 - the directory badge never paints, so every card invites a claim (open)

Found while checking the deployed homepage. Measured on the live page, cold, 20s budget:

| on https://pharmandi.com/index.html | count |
| --- | --- |
| directory cards | 1,002 |
| cards carrying a painted badge (`data-painted`) | **0** |
| cards still showing "Claim this page" | **1,002** |

So the seal that `pmPaintSeals()` is supposed to fill has never reached the directory on the live site, and the
claim invitation is on every card - including the test company that is already claimed, approved and carrying
the yellow badge. The company page hides the claim box correctly; the directory card does not.

Two changes are on the branch and neither is proven:

1. `coInsert` now calls `pmPaintSeals()` after each directory insert, because the directory arrives in chunks of
   36 after the single 2.5s paint has already run. The painter is idempotent (`data-painted`), so a repaint is free.
2. The single timer became three (2.5s, 6s, 12s), so a slow companies read is retried.

Neither closes it: with both in place, a local build of the branch still renders 0 painted cards and 36 claim
links on the first chunk. The paint is not running at all, which is upstream of the timing - the next step is to
watch `pmPaintSeals()` itself (its `getDocs(companies)` call and its catch block swallow the reason) rather than
to add more retries.

### Root cause of the unpainted directory, and the proof it works (28 Dec, 14:18)

1. The deployed build calls `window.pmPaintSeals()` twice (js/p9.js, js/p10.js) and **defines it nowhere**:
   the string does not appear in any of the nineteen scripts the page loads, and `typeof window.pmPaintSeals`
   on the live page is `undefined`. The cut 98b1fcbd was built from a tree that had the calls but not the
   definition; the definition is on the preview branch at site/index.html:10389.
2. The start-up chain does complete on the live page, only late: `window.BE` and `window.PM_FS` are both
   objects about twelve seconds after load, and the companies read returns the one real record
   (`masragawy-test`, badge yellow). So the paint timer at 2.5s fires before the SDK is ready - which is why
   the branch now paints at 2.5s, 6s and 12s and repaints after every directory insert.
3. Run on the live page against real data, the painter's own logic works: painted cards 0 -> 1, claim links
   1002 -> 1001, and the masragawy-test card ends with `data-painted="yellow"` and no claim link.

So the defect is one missing definition in the build, not a broken idea. What remains is to ship a build that
carries it, which needs his word, and the arrow control on top of it.
