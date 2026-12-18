// PH-17: the guard can now see a page that is not this tree's build.
//   node scripts/test-ph17.mjs
//
// The old guard compared the build to artifacts/gh-pages, a snapshot of the same build committed
// beside it. Two copies of the same stale build agree with each other, which is exactly how a page
// built from an older tree shipped on 12 Dec. These cases drive the new check:
//   1. the page this tree builds passes
//   2. the page that was live before today's rebuild is refused, with both hashes printed
//   3. one appended byte is refused
//   4. a page built from a changed tree is refused
//   5. the deploy script runs the check, so it cannot be skipped by hand
const REPO = new URL('..', import.meta.url).pathname.replace(/\/$/, '');
import { execFileSync, spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync, copyFileSync, mkdtempSync, appendFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';

const GUARD = 'scripts/check-page-from-head.mjs';
const TMP = mkdtempSync(join(tmpdir(), 'ph17-'));

let fails = 0;
const ok = (name, cond, detail = '') => { if (!cond) fails++; console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${detail ? '  [' + detail + ']' : ''}`); };
const runGuard = (page) => spawnSync('node', [GUARD, page, '--quiet'], { cwd: REPO, encoding: 'utf8' });

// the build of this tree, on disk
execFileSync('node', ['scripts/build-site.mjs'], { cwd: REPO, stdio: 'pipe' });
const builtPage = join(REPO, 'dist/index.html');
const built = readFileSync(builtPage);
const sha = (b) => createHash('sha256').update(b).digest('hex');

// 1. this tree's own build passes
{
  const r = runGuard(builtPage);
  ok('the page this tree builds passes', r.status === 0, 'exit ' + r.status + ' ' + (r.stderr || '').split('\n')[0]);
}

// 2. the page that was being served before the rebuild - two copies of one stale build
{
  const stale = join(TMP, 'stale.html');
  let have = true;
  try { writeFileSync(stale, execFileSync('git', ['show', '09df45f:artifacts/gh-pages/index.html'], { cwd: REPO })); }
  catch (e) { have = false; }
  if (!have) {
    console.log('SKIP  the page served before today\'s rebuild  [that commit is not in this clone]');
  } else {
    const r = runGuard(stale);
    const staleSha = sha(readFileSync(stale));
    ok('the page served before the rebuild is refused', r.status === 1, 'exit ' + r.status);
    ok('it prints the hash of what was offered', r.stderr.includes(staleSha));
    ok('it prints the hash of what this tree builds', r.stderr.includes(sha(built)));
    ok('it says not to push', /DO NOT PUSH/.test(r.stderr));
  }
}

// 3. one appended byte
{
  const tampered = join(TMP, 'tampered.html');
  copyFileSync(builtPage, tampered);
  appendFileSync(tampered, '<!-- one byte more -->');
  const r = runGuard(tampered);
  ok('a page with anything added to it is refused', r.status === 1, 'exit ' + r.status);
}

// 4. a page built from a changed tree
{
  const src = readFileSync(join(REPO, 'site/index.html'), 'utf8');
  const dir = join(TMP, 'sitecopy');
  execFileSync('cp', ['-r', join(REPO, 'site'), dir]);
  writeFileSync(join(dir, 'index.html'), src.replace('</body>', '<!-- a change nobody rebuilt --></body>'));
  const old = process.env.PM_SITE_DIR;
  const r = spawnSync('node', [GUARD, join(dir, 'index.html'), '--quiet'], { cwd: REPO, encoding: 'utf8', env: { ...process.env, PM_SITE_DIR: dir } });
  ok('a page built from a tree that has since changed is refused', r.status === 1, 'exit ' + r.status);
  if (old) process.env.PM_SITE_DIR = old;
}

// 5. the deploy script runs it
{
  const sh = readFileSync(join(REPO, 'scripts/deploy-gh-pages.sh'), 'utf8');
  ok('the deploy script runs the check before it copies anything', /check-page-from-head\.mjs/.test(sh));
  ok('the check comes before the worktree is touched', sh.indexOf('check-page-from-head') < sh.indexOf('cp "$PAGE" index.html'));
}

console.log(fails ? `\n${fails} FAILED` : '\nall PH-17 checks passed');
process.exit(fails ? 1 : 0);
