# Publishing through GitHub Actions

This is the workflow that replaces the legacy Pages branch builder. It is written and tested on a
branch; it is **not** switched on until the owner says go.

## Deploying

1. Actions → **Pages** → *Run workflow*.
2. Leave `dry_run` on **true** the first time: it builds, runs the checks, uploads the artifact and
   stops. The run summary shows the commit, the size and sha256 of `index.html` and of
   `data/companies-30dec.json`, the number of company pages and the number of files.
3. To publish, run it again with `dry_run` **false** and paste the owner-approved commit sha into
   `confirm`. The deploy job refuses to run if `confirm` is empty or is not the commit being built.

What the gate proves: the site builds, the page's JavaScript parses, the build is the build of the
commit being published, and every data file the page fetches is in the artifact. What it does not
prove, yet: the Firestore rules suites. Fifteen of their tests are red on this branch for reasons
that predate this workflow (PHM-041, PHM-025, OWN). Gating on them today would block every deploy,
including their own fixes. They join the gate when those findings are closed.

## Rolling back, at 2am

Pick the shortest one that fits.

**1. The previous run's artifact was good and the new one is not.** Re-run the old one.

```
gh run list --workflow=pages.yml --limit 10
gh run rerun <the last green run id> --job deploy
```

`deploy-pages` republishes that run's artifact. Nothing is rebuilt, so the bytes are the bytes that
were good. This is the fastest path and the one to try first.

**2. The branch itself is wrong.** Revert the commit on the source branch, then deploy the revert.

```
git switch look/unify-2026-12-29
git revert --no-edit <bad sha>
git push origin look/unify-2026-12-29
```

Then run the Pages workflow on the new commit with `dry_run=false` and its sha in `confirm`. A
revert is a new commit, so it builds and publishes like any other. Never force-push `gh-pages`.

**3. Back to the legacy builder, entirely.** One API call, and the branch builder takes over again:

```
curl -X PUT \
  -H "Authorization: Bearer $GH_PAT" \
  -H "Accept: application/vnd.github+json" \
  https://api.github.com/repos/mahmoudmesrega/pharmandi/pages \
  -d '{"build_type":"legacy"}'
```

The site keeps serving the last successful deployment until something replaces it, so this is safe
to do while it is live. To come back to Actions, `-d '{"build_type":"workflow"}'`.

**4. Serve a known-good tree immediately, without any workflow.** `gh-pages` is still a normal
branch. Push a revert of the deploy commit to it and the legacy builder (or the next workflow run)
publishes it:

```
git fetch origin gh-pages
git switch -c restore origin/gh-pages
git revert --no-edit <bad deploy commit on gh-pages>
git push origin restore:gh-pages
```

## The two settings this needs

1. **Pages source.** `PUT /repos/mahmoudmesrega/pharmandi/pages` with `{"build_type":"workflow"}`.
   Reversible with `{"build_type":"legacy"}`. The custom domain, https and the 404 are separate
   fields and are not touched by the switch.
2. **The `github-pages` environment's branch policy.** It currently allows one branch, `gh-pages`.
   A workflow that deploys from `look/unify-2026-12-29` needs that branch added, or the deploy job
   is refused by the environment before it starts:
   `POST /repos/mahmoudmesrega/pharmandi/environments/github-pages/deployment-branch-policies`
   with `{"name":"look/unify-2026-12-29","type":"branch"}`.

Neither has been changed. Both are one call each, and both are listed here so the switch is a
checklist and not a memory test.

## What this changes for the live site

Nothing a visitor can see: same domain, same https, same 404, same URLs. The files come from a
workflow artifact instead of the branch builder. `gh-pages` stays as it is - it becomes a record of
what was published rather than the thing Pages builds.
