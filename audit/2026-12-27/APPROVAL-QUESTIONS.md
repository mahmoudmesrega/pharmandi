# Decisions that are his, not mine (28 Dec 2026)

Every item here is a question, not a change. Nothing in this file has been acted on beyond what it says.
Questions already answered by the code or the rules are not listed - a question whose answer is in the
repository would only make the rest of the document look uncertain.

## 1. Which ownership model becomes the source of truth

`audit/2026-12-27/OWNERSHIP-DECISION.md` compares three models and recommends B: `companyOwners/{slug}`
holds the binding, `companies/{slug}` keeps the public facts, the company card keeps the pointer.
Model A is rejected because `companies` is world-readable, so the owner's uid would be handed to every
visitor; model C because it makes ownership a property of the account rather than of the page.

What he decides: the model, and whether the backfill report is shown to him before it runs.
Nothing in the migration has run. Rollback is removing the owner rows, which returns the site to today.

## 2. Should the rules require a verified email for API reads, explicitly?

Today `goldSealed()` (firestore.rules:825) calls `ownsCompanyPage()` (:638), which requires
`request.auth.token.email_verified == true`. So a sealed caller is verified by construction, and the
apiData read (:852) - `isAdmin() || (signedIn() && notSuspended() && goldSealed())` - needs no separate
verification test. The page's gate now matches it exactly.

What he decides: leave verification implied by the seal, or write it into the API rule explicitly so a
reader sees it without following two functions. Functionally identical today; the second is clearer to
an auditor and one more condition to keep in step.

## 3. What happens to a company's pages and listings when a subscription-derived seal lapses

The brief says access is withdrawn when a subscription lapses, and says nothing about the data the company
already created: its company page, its listings, the CVs it uploaded, the job ads it posted.

What he decides: on lapse, does the page stay public and read-only, does it stay with a visible change of
state, or does something come down? This is a product and a legal question, not a technical one, and the
answer has to exist before the subscription path is activated - which the brief keeps off for now.

## 4. The release itself

Nothing deploys without his word. The branch is `preview/homepage-2026-12-25`; the live ruleset is still
`f66041d5-4ba9-4f7b-a1a9-79a5eca3f561` from 26 Dec, untouched, and the prepared ruleset
`9e3e1a2a-ea2d-4376-a144-3eb63b39abeb` is compiled and unpublished.
