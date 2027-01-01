#!/usr/bin/env node
/* Does the repo's firestore.rules still match the ruleset that is actually deployed?
 *
 * 1 Jan 2027: it did not. firebase/firestore.rules carried an undeployed loosening of the apiData
 * read ("allow read: if true") while the live project served the stricter admin-and-seal rule. Nobody
 * noticed until a claim bug hunt read the deployed file for an unrelated reason. A branch that differs
 * from what serves is a loaded gun: the day someone deploys from it, a rule nobody agreed to goes live.
 *
 * This script is read-only. It fetches the deployed ruleset through the Firebase Rules API and compares
 * it with the repo file, line for line. It needs a service-account key with rights to read the project:
 *
 *   GOOGLE_APPLICATION_CREDENTIALS=/path/to/key.json node scripts/check-rules-drift.mjs
 *   node scripts/check-rules-drift.mjs --require     exit 2 instead of 0 when no key is given
 *
 * Exit codes: 0 identical (or skipped without --require), 1 different, 2 could not check.
 * Run it before any deploy that touches rules. It is deliberately not in CI: the key must not be
 * handed to a workflow, and a check that silently skips in CI is worse than no check at all.
 */
import { readFileSync, existsSync } from 'node:fs';
import { createSign } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const PROJECT = process.env.PM_FIREBASE_PROJECT || 'pharmandi';
const requireKey = process.argv.includes('--require');
const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');
const localPath = join(repoRoot, 'firebase', 'firestore.rules');

function fail(code, msg) { console.error(msg); process.exit(code); }

const keyPath = process.env.GOOGLE_APPLICATION_CREDENTIALS || '';
if (!keyPath || !existsSync(keyPath)) {
  const msg = 'rules drift: skipped, no service-account key in GOOGLE_APPLICATION_CREDENTIALS';
  if (requireKey) fail(2, msg + ' (--require was given)');
  console.log(msg);
  process.exit(0);
}

const sa = JSON.parse(readFileSync(keyPath, 'utf8'));
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const now = Math.floor(Date.now() / 1000);
const unsigned = b64({ alg: 'RS256', typ: 'JWT' }) + '.' + b64({
  iss: sa.client_email,
  scope: 'https://www.googleapis.com/auth/cloud-platform',
  aud: sa.token_uri, iat: now, exp: now + 3600
});
const signature = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key, 'base64url');
const tokenRes = await fetch(sa.token_uri, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: unsigned + '.' + signature })
});
const token = (await tokenRes.json()).access_token;
if (!token) fail(2, 'rules drift: could not mint a token from the key');

const auth = { Authorization: 'Bearer ' + token };
const releases = await (await fetch(`https://firebaserules.googleapis.com/v1/projects/${PROJECT}/releases`, { headers: auth })).json();
const release = (releases.releases || []).find((r) => /cloud\.firestore$/.test(r.name || ''));
if (!release) fail(2, 'rules drift: no cloud.firestore release in the project');
const ruleset = await (await fetch('https://firebaserules.googleapis.com/v1/' + release.rulesetName, { headers: auth })).json();
const deployed = ((ruleset.source && ruleset.source.files) || []).map((f) => f.content).join('\n');

/* Comments are compared away, and only comments: the repo explains itself and the deployed file does
 * not have to carry the same notes, but a rule that differs by one character must still fail here.
 * A plain regex would eat the "//" inside the URL strings these rules use, so this walks the text and
 * keeps string literals intact while dropping comment tokens. */
function stripComments(src) {
  let out = '';
  let i = 0;
  while (i < src.length) {
    const c = src[i], n = src[i + 1];
    if (c === '/' && n === '*') { const end = src.indexOf('*/', i + 2); i = end < 0 ? src.length : end + 2; continue; }
    if (c === '/' && n === '/') { const end = src.indexOf('\n', i); i = end < 0 ? src.length : end; continue; }
    if (c === "'" || c === '"') {
      const quote = c; out += c; i++;
      while (i < src.length) { out += src[i]; if (src[i] === '\\') { out += src[i + 1] || ''; i += 2; continue; } if (src[i] === quote) { i++; break; } i++; }
      continue;
    }
    out += c; i++;
  }
  return out;
}
const norm = (s) => stripComments(s).replace(/\r\n/g, '\n').split('\n').map((l) => l.replace(/\s+$/, '')).join('\n').replace(/\n{2,}/g, '\n').replace(/\n+$/, '') + '\n';
const local = norm(readFileSync(localPath, 'utf8'));
const live = norm(deployed);
if (local === live) {
  console.log(`rules drift: none. The rules in firebase/firestore.rules match ${release.rulesetName} (updated ${release.updateTime}); comments are not compared, rules are.`);
  process.exit(0);
}
const a = local.split('\n'), b = live.split('\n');
const out = [];
let shown = 0;
for (let i = 0; i < Math.max(a.length, b.length) && shown < 40; i++) {
  if (a[i] !== b[i]) {
    out.push(`  repo ${i + 1}: ${(a[i] === undefined ? '(missing)' : a[i]).slice(0, 160)}`);
    out.push(`  live ${i + 1}: ${(b[i] === undefined ? '(missing)' : b[i]).slice(0, 160)}`);
    shown++;
  }
}
console.error(`rules drift: firebase/firestore.rules differs from the deployed ruleset ${release.rulesetName} (updated ${release.updateTime}).`);
console.error(`first differences (line numbers are per file, so they shift after the first one):\n` + out.join('\n'));
console.error('Reconcile the repo with what is deployed before any deploy that touches rules.');
process.exit(1);
