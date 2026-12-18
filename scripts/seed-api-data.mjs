// 18 Dec 2026: the API data used to be a public JSON file (site/data/suppliers.json, 682 KB) that
// anyone could fetch by name while the page pretended it sat behind a plan. It now lives in Firestore
// under apiData/, and the rules give it only to a signed-in, non-suspended, verified company - the
// same predicate the CV gate uses.
//
// One document per 100 records: a page load is 19 small reads instead of one 682 KB download, and no
// document comes near the 1 MB limit. The source of truth is company-pages/api-suppliers.json, which
// is outside site/ and so is never published.
//
//   node scripts/seed-api-data.mjs            dry run: says what it would write
//   node scripts/seed-api-data.mjs --write    writes to the project (needs the deployer's key)
import { readFileSync } from 'node:fs';
import { createSign } from 'node:crypto';

const PROJECT = process.env.FIREBASE_PROJECT || 'pharmandi';
const SA_FILE = process.env.FIREBASE_SA_FILE || '/home/sandbox/.vault/firebase-service-account-pharmandi-deployer-50008b/password';
const SCOPE = 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/cloud-platform';
const root = new URL('../', import.meta.url).pathname;
const CHUNK = 100;

const src = JSON.parse(readFileSync(root + 'company-pages/api-suppliers.json', 'utf8'));
const docs = [];
for (const [kind, arr] of [['sup', src.SUPPLIERS || []], ['unv', src.SUP_UNV || []]]) {
  for (let i = 0, n = 0; i < arr.length; i += CHUNK, n++) {
    docs.push({ id: kind + '-' + String(n).padStart(3, '0'), kind, items: arr.slice(i, i + CHUNK) });
  }
}
const bytes = docs.reduce((s, d) => s + JSON.stringify(d.items).length, 0);
console.log('documents: ' + docs.length + ' (' + bytes + ' bytes of records)');
console.log('  suppliers ' + (src.SUPPLIERS || []).length + ' in ' + docs.filter((d) => d.kind === 'sup').length + ' docs');
console.log('  unverified ' + (src.SUP_UNV || []).length + ' in ' + docs.filter((d) => d.kind === 'unv').length + ' docs');

if (!process.argv.includes('--write')) {
  console.log('dry run: nothing written. Pass --write to seed the project.');
  process.exit(0);
}

const b64 = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
async function token() {
  const sa = JSON.parse(readFileSync(SA_FILE, 'utf8'));
  const now = Math.floor(Date.now() / 1000);
  const unsigned = b64(JSON.stringify({ alg: 'RS256', typ: 'JWT' })) + '.' +
    b64(JSON.stringify({ iss: sa.client_email, scope: SCOPE, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 }));
  const signer = createSign('RSA-SHA256'); signer.update(unsigned);
  const jwt = unsigned + '.' + b64(signer.sign(sa.private_key));
  const r = await fetch('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt }) });
  const j = await r.json();
  if (!j.access_token) throw new Error('no access token: ' + JSON.stringify(j).slice(0, 200));
  return j.access_token;
}
// Firestore REST: one PATCH per document, fields as JSON maps
const toValue = (v) => {
  if (Array.isArray(v)) return { arrayValue: { values: v.map(toValue) } };
  if (v === null || v === undefined) return { nullValue: null };
  if (typeof v === 'number') return { doubleValue: v };
  if (typeof v === 'boolean') return { booleanValue: v };
  if (typeof v === 'object') return { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, toValue(x)])) } };
  return { stringValue: String(v) };
};
const tok = await token();
let written = 0;
for (const d of docs) {
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/apiData/${d.id}`;
  const body = JSON.stringify({ fields: { kind: { stringValue: d.kind }, items: toValue(d.items) } });
  const r = await fetch(url, { method: 'PATCH', headers: { authorization: 'Bearer ' + tok, 'content-type': 'application/json' }, body });
  if (!r.ok) { console.error('failed ' + d.id + ': HTTP ' + r.status + ' ' + (await r.text()).slice(0, 200)); process.exit(1); }
  written++;
}
console.log('seeded ' + written + ' documents into apiData');
