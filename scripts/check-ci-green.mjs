// Refuses (exit 1) unless GitHub Actions CI has completed successfully for one exact commit.
//
//   node scripts/check-ci-green.mjs <full-commit-sha>
//
// PH-07 (12 Dec 2026): CI was red on every run for three days while manual gh-pages deploys
// proceeded around it, so a red run blocked nothing. Branch protection can block a merge, but
// scripts/deploy-gh-pages.sh pushes to gh-pages directly with a token, around any merge gate.
// This check is the deploy-side half: deploy-gh-pages.sh runs it for the commit whose tree the
// page was built from, and will not push without a green CI run for that commit.
//
// The repository is public, so the runs list needs no token; none is read or sent here.
// Exit 0: the newest completed CI run for the commit succeeded.
// Exit 1: it failed, is still running, or does not exist yet (push the commit and wait).
// Exit 2: usage error, or GitHub could not be asked (fail closed: no answer, no deploy).
const sha = process.argv[2] || '';
if (!/^[0-9a-f]{40}$/.test(sha)) {
  console.error('usage: node scripts/check-ci-green.mjs <full-commit-sha>');
  process.exit(2);
}

const url = 'https://api.github.com/repos/mahmoudmesrega/pharmandi/actions/workflows/ci.yml/runs'
  + '?head_sha=' + sha + '&per_page=20';

// 17 Dec 2026: unauthenticated GitHub allows 60 requests an hour per address, and this check plus a
// deploy script can use that up, after which the check fails closed and blocks a deploy that is fine.
// When a token is in the environment the request uses it; the verdict logic below is unchanged, and
// with no token the request stays anonymous exactly as before.
const token = process.env.GITHUB_TOKEN || process.env.GH_PAT || '';
const headers = { accept: 'application/vnd.github+json' };
if (token) headers.authorization = 'Bearer ' + token;

let runs;
try {
  const res = await fetch(url, { headers });
  if (!res.ok) throw new Error('GitHub API answered HTTP ' + res.status);
  runs = (await res.json()).workflow_runs || [];
} catch (e) {
  console.error('CI check: could not ask GitHub about CI for ' + sha.slice(0, 7) + ' (' + e.message + '). Refusing to deploy blind.');
  process.exit(2);
}

if (!runs.length) {
  console.error('CI check: no CI run exists for ' + sha.slice(0, 7) + '. Push the commit, let CI finish green, then deploy.');
  process.exit(1);
}

// Newest first from the API. A re-run supersedes the attempt before it, so judge by the newest
// run; if it is still in flight the commit has no verdict yet, whatever an older run said.
const newest = runs[0];
if (newest.status !== 'completed') {
  console.error('CI check: CI for ' + sha.slice(0, 7) + ' is still ' + newest.status + ' (' + newest.html_url + '). Wait for it to finish green.');
  process.exit(1);
}
if (newest.conclusion !== 'success') {
  console.error('CI check: CI for ' + sha.slice(0, 7) + ' concluded "' + newest.conclusion + '" (' + newest.html_url + '). Fix it, or re-run it green, before deploying.');
  process.exit(1);
}
console.log('CI check: CI is green for ' + sha.slice(0, 7) + ' (' + newest.html_url + ')');
