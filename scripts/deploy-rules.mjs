// 17 Dec 2026: deploy the rules files with the deployer's own service account, and nothing else.
//
//   node scripts/deploy-rules.mjs status              show the live rulesets and how they compare
//   node scripts/deploy-rules.mjs deploy firestore    release this repo's firestore.rules
//   node scripts/deploy-rules.mjs deploy storage      release this repo's storage.rules
//   node scripts/deploy-rules.mjs rollback firestore <rulesetName>   release a named ruleset again
//
// The key is read from the file the vault wrote (FIREBASE_SA_FILE), never printed, and the access
// token it mints is kept in memory only. Every release prints the ruleset it replaced, so the
// previous one can be released again if a deploy has to be undone.
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const PROJECT = 'pharmandi';
const SA_FILE = process.env.FIREBASE_SA_FILE || '/home/sandbox/.vault/firebase-service-account-pharmandi-deployer-50008b/password';
const SCOPE = 'https://www.googleapis.com/auth/cloud-platform https://www.googleapis.com/auth/firebase';
const RELEASES = {
  firestore: 'cloud.firestore',
  storage: `firebase.storage/${PROJECT}.firebasestorage.app`,
};

const b64 = (buf) => Buffer.from(buf).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function token() {
  const sa = JSON.parse(readFileSync(SA_FILE, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' +
    b64(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signer = createSign('RSA-SHA256');
  signer.update(unsigned);
  const jwt = unsigned + '.' + b64(signer.sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }),
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('no access token: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}

const api = (path, opts = {}, tok) => fetch('https://firebaserules.googleapis.com/v1' + path, {
  ...opts,
  headers: { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json', ...(opts.headers || {}) },
});

async function release(tok, name) {
  const r = await api('/projects/' + PROJECT + '/releases/' + encodeURIComponent(name), {}, tok);
  const j = await r.json();
  if (!r.ok) return { error: j.error && j.error.message };
  return j;
}

async function ruleset(tok, name) {
  const r = await api('/' + name, {}, tok);
  return r.json();
}

const cmd = process.argv[2] || 'status';
const tok = await token();

if (cmd === 'status') {
  for (const [kind, name] of Object.entries(RELEASES)) {
    const rel = await release(tok, name);
    if (rel.error) { console.log(kind, 'release: ' + rel.error); continue; }
    const rs = await ruleset(tok, rel.rulesetName);
    const files = (rs.source && rs.source.files) || [];
    const local = readFileSync(kind === 'firestore' ? 'firebase/firestore.rules' : 'firebase/storage.rules', 'utf8');
    const live = files.map((f) => f.content).join('\n');
    console.log(`${kind}: release ${rel.name} -> ruleset ${rel.rulesetName.split('/').pop()} (${files.length} file(s), updated ${rel.updateTime})`);
    console.log(`  live file ${live.length} bytes, repo file ${local.length} bytes, ${live.trim() === local.trim() ? 'IDENTICAL to the repo file' : 'DIFFERENT from the repo file'}`);
  }
} else if (cmd === 'deploy') {
  const kind = process.argv[3];
  const name = RELEASES[kind];
  if (!name) throw new Error('say firestore or storage');
  const before = await release(tok, name);
  const file = kind === 'firestore' ? 'firebase/firestore.rules' : 'firebase/storage.rules';
  const content = readFileSync(file, 'utf8');
  const made = await api('/projects/' + PROJECT + '/rulesets', {
    method: 'POST',
    body: JSON.stringify({ source: { files: [{ name: file.split('/').pop(), content }] } }),
  }, tok);
  const madeJson = await made.json();
  if (!made.ok) throw new Error('create ruleset failed: ' + JSON.stringify(madeJson).slice(0, 300));
  console.log(`${kind}: created ruleset ${madeJson.name.split('/').pop()}`);
  const rel = await api('/projects/' + PROJECT + '/releases/' + encodeURIComponent(name) + '?updateMask=rulesetName', {
    method: 'PATCH',
    body: JSON.stringify({ release: { name: 'projects/' + PROJECT + '/releases/' + name, rulesetName: madeJson.name }, updateMask: 'rulesetName' }),
  }, tok);
  const relJson = await rel.json();
  if (!rel.ok) throw new Error('release failed: ' + JSON.stringify(relJson).slice(0, 300));
  console.log(`${kind}: released ${relJson.rulesetName.split('/').pop()} on ${relJson.name}`);
  console.log(`${kind}: previous ruleset was ${(before.rulesetName || '(none)').split('/').pop()}`);
} else if (cmd === 'rollback') {
  const kind = process.argv[3];
  const target = process.argv[4];
  if (!RELEASES[kind] || !target) throw new Error('usage: rollback firestore|storage <rulesetName>');
  const rel = await api('/projects/' + PROJECT + '/releases/' + encodeURIComponent(RELEASES[kind]) + '?updateMask=rulesetName', {
    method: 'PATCH',
    body: JSON.stringify({ release: { name: 'projects/' + PROJECT + '/releases/' + RELEASES[kind], rulesetName: 'projects/' + PROJECT + '/rulesets/' + target }, updateMask: 'rulesetName' }),
  }, tok);
  const j = await rel.json();
  if (!rel.ok) throw new Error('rollback failed: ' + JSON.stringify(j).slice(0, 300));
  console.log(`${kind}: released ${j.rulesetName.split('/').pop()} again`);
} else {
  console.log('usage: status | deploy firestore|storage | rollback firestore|storage <rulesetName>');
  process.exit(2);
}
