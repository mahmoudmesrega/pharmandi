/* Repository hygiene (28 Dec 2026, his brief section F). The repository stays PUBLIC, so nothing private may
   enter it: this check reads every tracked file and fails the build on the shapes that mean a secret, and
   warns on contact data appearing outside the places that are allowed to carry it.
   It never prints a secret or an address - only the file, the line and the kind of thing it found.
   Usage: node scripts/check-repo-hygiene.mjs [--json] */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url).pathname;
/* --file scans one path instead of the tracked tree, so a test can plant a fake secret and see it caught
   without ever committing it. */
/* NEW-12 (28 Dec 2026): one file has to carry a secret-shaped string to prove this check fires - the test that
   plants a fake key. It is excluded by PATH, with the reason written here, and not by a baseline entry: a
   baseline entry would say "this file may contain a private key", which is the sentence you never want
   attached to a test a contributor might edit. The test writes its fake key into a temporary file outside the
   tracked tree, so the scanner is still proved on content it has never seen, and this exclusion covers only
   the test's own source. */
const EXCLUDE = new Map([
  ['tests/repo-hygiene.test.mjs', 'plants fake secret shapes to prove this check fires'],
]);
const onlyArg = process.argv.indexOf('--file');
const files = onlyArg > -1
  ? [process.argv[onlyArg + 1]]
  : execFileSync('git', ['ls-files'], { cwd: root, encoding: 'utf8' })
  .split('\n').filter(Boolean)
  .filter((f) => !/^node_modules\//.test(f) && !/\.(png|jpe?g|webp|gif|ico|woff2?|ttf|pdf|mp4|zip|tgz)$/i.test(f))
  .filter((f) => !EXCLUDE.has(f));

/* the one key-shaped value that is expected, because a Firebase web API key is a public client key: it is
   only safe with HTTP-referrer and API restrictions in Google Cloud, and it belongs in these files and no
   others. A new file carrying it is a change worth seeing. */
const WEB_KEY_FILES = new Set(['site/index.html', 'site/preview.html', 'site/reset.js', 'site/signin.js',
  'site/verify.js', 'company-pages/template/build.py', 'company-pages/template/co_page.py',
  'workers/pharmandi-upload/worker.js', 'workers/pharmandi-backup/worker.js']);

/* placeholders and the site's own published address are not supplier data: test fixtures and docs use them
   freely, and flagging them buries the finding that matters. */
const PLACEHOLDER = /@(example\.(com|org|net)|test\.|localhost)|pharmandi9\+(qa|test|cvtest)|pharmandi9@gmail\.com|noreply@/i;

const RULES = [
  { kind: 'private-key', re: /-----BEGIN (?:RSA |EC |OPENSSH |PGP )?PRIVATE KEY-----/, level: 'fail' },
  { kind: 'service-account-json', re: /"type"\s*:\s*"service_account"[\s\S]{0,400}"private_key"/, level: 'fail' },
  { kind: 'github-token', re: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}|\bgithub_pat_[A-Za-z0-9_]{20,}/, level: 'fail' },
  { kind: 'stripe-live-key', re: /\bsk_live_[A-Za-z0-9]{16,}/, level: 'fail' },
  { kind: 'aws-key', re: /\bAKIA[0-9A-Z]{16}\b/, level: 'fail' },
  { kind: 'slack-token', re: /\bxox[baprs]-[A-Za-z0-9-]{10,}/, level: 'fail' },
  { kind: 'firebase-web-key', re: /\bAIza[0-9A-Za-z_-]{30,}\b/, level: 'warn', allowFiles: WEB_KEY_FILES },
  { kind: 'email-address', re: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/, level: 'warn', dataFile: true },
  { kind: 'phone-number', re: /(?:\+\d{1,3}[\s-]?)?\(?\d{2,4}\)?[\s-]?\d{3}[\s-]?\d{3,4}\b/, level: 'warn', dataFile: true },
];

/* company contact data is the directory's own, gathered from official sites and rosters: it is allowed in the
   records, the cards and the published pages, and nowhere else - not in a script, a log, a test fixture or a
   document. Private supplier data has no home in this repository at all. */
const DATA_OK = /^(company-pages\/records\/|company-pages\/template\/|site\/|dist\/|audit\/|.*\.csv$|.*\.md$|tests\/)/;

const findings = [];
for (const f of files) {
  let text;
  try { text = readFileSync(onlyArg > -1 ? f : root + f, 'utf8'); } catch { continue; }
  if (text.length > 4_000_000) continue;
  const lines = text.split('\n');
  for (const r of RULES) {
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (!r.re.test(line)) continue;
      if (r.allowFiles && r.allowFiles.has(f)) continue;
      if (r.dataFile && DATA_OK.test(f)) continue;
      if (r.dataFile && PLACEHOLDER.test(line)) continue;
      if (r.dataFile && /^tests\//.test(f)) continue;
      findings.push({ file: f, line: i + 1, kind: r.kind, level: r.level });
      break; // one finding per rule per file is enough to act on
    }
  }
}

/* A baseline of what is already in the repository, so the check reports what CHANGED rather than repeating
   92 known-benign lines every run. `--update-baseline` rewrites it; a reviewer sees the diff. */
const BASELINE = root + '.github/hygiene-baseline.json';
let baseline = new Set();
try { baseline = new Set(JSON.parse(readFileSync(BASELINE, 'utf8')).keys || []); } catch {}
const key = (x) => `${x.file}:${x.kind}`;
if (process.argv.includes('--update-baseline')) {
  const keys = [...new Set(findings.map(key))].sort();
  writeFileSync(BASELINE, JSON.stringify({ note: 'known-benign contact data and public client keys; a new entry here is a reviewed decision', keys }, null, 1) + '\n');
  console.log(`baseline written: ${keys.length} keys`);
}
const fresh = findings.filter((x) => !baseline.has(key(x)));
const fails = fresh.filter((x) => x.level === 'fail');
const warns = fresh.filter((x) => x.level === 'warn');
findings.length = 0;
findings.push(...fresh);
if (process.argv.includes('--json')) {
  process.stdout.write(JSON.stringify({ files: files.length, fails: fails.length, warns: warns.length, findings }, null, 1) + '\n');
} else {
  for (const x of findings) console.log(`${x.level.toUpperCase()} ${x.kind} ${x.file}:${x.line}`);
  const scope = onlyArg > -1 ? '1 file' : `${files.length} tracked files scanned, ${EXCLUDE.size} excluded by rule`;
  console.log(`repo hygiene: ${scope}, ${fails.length} new secret-shaped, ${warns.length} new contact-data outside the directory (${baseline.size} known-benign on the baseline)`);
}
process.exit(fails.length ? 1 : 0);
