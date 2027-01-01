# Repository hygiene (28 Dec 2026)

The repository stays **public** (his brief, section F). No visibility change, no history rewrite, no pull
request deleted. This is what keeps it safe to be public, and what would be needed if a reference ever has to
be removed.

## What runs now

`scripts/check-repo-hygiene.mjs`, on every push and pull request (job `Repository hygiene` in
`.github/workflows/ci.yml`), and locally with `node scripts/check-repo-hygiene.mjs`.

It reads every tracked file and:

* **fails** on a private key block, a service-account JSON, a GitHub token, a Stripe live key, an AWS key or a
  Slack token;
* **reports** a Firebase web API key outside the files that are supposed to carry it (a public client key, safe
  only with HTTP-referrer and API restrictions in Google Cloud);
* **reports** an email address or a phone number appearing outside the directory's own data (the records, the
  built pages and the documents) - which is where a supplier's private contact would land if it ever leaked
  into code, a log or a test fixture.

It never prints the value it found: only the file, the line and the kind.

**Baseline.** `.github/hygiene-baseline.json` lists what is already in the repository and is known benign (92
entries at the time of writing, nearly all of them test fixtures and sample data). The check reports what
changed, so a new entry is a reviewed decision in the diff rather than a number nobody reads. Regenerate with
`--update-baseline` only when the addition has been looked at.

## The separation rule

* **Public site data** - `company-pages/records/`, `site/`, `dist/`, the CSVs and the documents - may carry the
  directory's company contact details, because those are gathered from official sites and public rosters and
  are meant to be published.
* **Private operational data** - credentials, service-account JSON, worker secrets, applicant records, CV files,
  anything a person gave us in confidence - has no home in this repository at all. It lives in Cloudflare
  secrets, Firestore and R2, and the repository only ever holds the code that reads it.

## If a reference ever has to be removed

Prepared, not sent. It needs his approval first, because it is a request to a third party about his own
repository.

> Subject: Request to remove cached references containing third-party contact data
>
> Repository: mahmoudmesrega/pharmandi (public)
>
> Some historical pull request refs in this repository contain company contact details that were gathered from
> public sources during a data-import phase and later removed from the working tree. We have inventoried the
> affected refs and are asking GitHub Support to remove those cached refs so they are no longer served.
>
> Affected refs: <list, prepared from the inventory - not included here>
> Data type: business contact details (email addresses and telephone numbers published by the companies
> themselves). No credentials, no personal documents, no customer records.
> Action taken by us: the data is no longer present on the default branch; a hygiene check now blocks new
> occurrences.
>
> Please advise on the supported route for removing these refs from the public repository without rewriting the
> default branch history.

The inventory that fills in `<list>` is the one in the phase file: the repository is public with 0 forks, 64
pull requests and 100 branches, and the exposed data is the directory's own company contact details - 107
records with an email (71 generic, 38 named mailboxes), 185 with a phone, 251 with a website. No credentials
were found in the history.

## What only he can check

The Firebase **web** API key is committed in nine files by design. It is only safe if it carries HTTP-referrer
and API restrictions in Google Cloud Console. That is a console check, not something this repository can prove.
