# Company ownership: one source of truth (decision document, 28 Dec 2026)

His brief, section D, asks for a technical decision document before any migration. This is it. Nothing in it is
implemented in production; the recommended model is built on the branch, and the migration waits for his answer.

## The problem

A company can be identified in five places today, and different parts of the site read different ones:

| Where | What it holds | Who writes it |
|---|---|---|
| `companyCards/{uid}` | `claimCompany` (the slug this account asked for), `claimState`, `listed` | the company itself |
| `accounts/{uid}` | `plan`, `verified`, `company` (a *name*, not a binding), `cvGrant`, `suspended` | the company at sign-up; the owner for the rest |
| `companies/{slug}` | `name`, `verified`, `badge`, `approvedAt` (and `sealSource`/`sealUntil` from 28 Dec) | the owner only |
| `companyOwners/{slug}` | `approvedUid`, `approvedAt`, `approvedBy` | the owner only |
| `companyClaims/*` | the claim request, its state, the requester | the company submits, the owner moderates |

The consequences seen in this programme, all reproduced:

* **A company name is not a binding.** The page once treated a matching company name as ownership, so a company
  could read as sealed on the page while the database refused it.
* **The CV gate had to guess.** It resolved "my company" from the card, then checked the badge elsewhere, and
  the Worker had to make the same journey with the caller's own token - three copies of one rule.
* **Job posting is the live symptom.** The job button is disabled for companies the rules would allow, because
  the frontend's ownership test and the rules' test are not the same test (AUD-20/AUD-23).

## The three models

**A. `companies/{slug}.approvedUid` is the authority.** One document, one field. Simple, and it is what the
first version did. Rejected: `companies` is world-readable, so the owning account's uid is handed to every
visitor, which is the discovery half of a claim attack. It also cannot be read by a company for its own
documents without exposing everyone else's.

**B. `companyOwners/{slug}.approvedUid` is the authority; the card is a directory entry. (recommended, built on
the branch)** Ownership is a separate document that only the owner writes and only the owner (and the owning
account, for its own row) can read. `companies/{slug}` keeps the public facts - name, badge, seal. The card
keeps `claimCompany` as a pointer, never as proof. Every layer asks the same question: *is there an owner row
for my slug, and is its `approvedUid` my uid?*

**C. Ownership lives on the account.** `accounts/{uid}.company` becomes a slug instead of a name. Rejected: it
makes ownership a property of the account rather than of the company page, so a page can be owned by nobody
while an account claims it, and a change of hands needs both documents rewritten with no single place to look.

## What model B changes, and what it does not

* The owner's approval writes **one row** in `companyOwners/{slug}` in the same batch as the badge. Approving a
  claim and granting a seal stay two separate acts - ownership is not the Gold Seal, and the brief is explicit
  that the two must stay distinct.
* The claim flow keeps its current shape: a company submits `companyClaims`, the owner approves, the approval
  writes the owner row. An approved claim therefore establishes ownership by construction.
* Job posting, the CV gate and the company dashboard all read the owner row, in the page and in the rules, so
  the disabled job button and the refusal stop disagreeing.
* Nothing about the seal changes: `goldSealed()` already reads `companyOwners/{slug}` for the binding, which is
  why model B is the smallest step rather than a redesign.

## Migration, if he approves

1. For every `companies/{slug}` that still carries `approvedUid`, write `companyOwners/{slug}` with the same uid
   and `approvedAt`, `approvedBy` = the owner. Read-only reconciliation report first: how many pages, how many
   conflicts (a page with `approvedUid` and a different existing owner row), how many with neither.
2. Verify: every approved claim has an owner row; every sealed company has an owner row; no owner row points at
   a uid that does not exist.
3. Then remove `approvedUid` from `companies` (it is no longer read by anything), in the same deploy window.

Rollback: the owner rows are additive - removing them returns the site to today's behaviour, and no company
page changes its name, badge or content in the migration.

## What he has to decide

1. **Model B as the source of truth** (recommended), or A or C.
2. **The backfill** in step 1 - how many pages it touches and whether he wants to see the report before it runs.
3. Whether a claim approval and a seal grant stay two separate acts (recommended: yes, as the brief requires).
