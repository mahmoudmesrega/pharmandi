#!/usr/bin/env node
// Count the registered accounts and store the number in Firestore (meta/authCount).
//
// Runs inside the nightly backup job, which already holds FIREBASE_SA_KEY: the job calls
// countAndStore() at the end of its run, so there is one read of Firebase Authentication and one
// write a day. Nothing here runs per page view, so the free plan is never touched by the counter.
// The site reads this single document; no browser can write it.
//
// Environment:
//   FIREBASE_SA_KEY    service account JSON (or GOOGLE_ACCESS_TOKEN for a one-off run)
//   FIREBASE_PROJECT   default: pharmandi

import crypto from 'node:crypto';

const PROJECT = process.env.FIREBASE_PROJECT || 'pharmandi';
const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

async function accessToken(scope) {
  if (process.env.GOOGLE_ACCESS_TOKEN) return process.env.GOOGLE_ACCESS_TOKEN;
  const raw = process.env.FIREBASE_SA_KEY;
  if (!raw) throw new Error('FIREBASE_SA_KEY is not set');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const header = { alg: 'RS256', typ: 'JWT', ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) };
  const claims = { iss: sa.client_email, scope, aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(claims))}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key);
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(signature)}` }),
  });
  if (!res.ok) throw new Error(`token exchange failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}

// accounts:query with returnUserInfo=false answers with the number of accounts and no user data.
async function registeredCount(token) {
  const res = await fetch(`https://identitytoolkit.googleapis.com/v1/projects/${PROJECT}/accounts:query`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ returnUserInfo: false }),
  });
  if (!res.ok) throw new Error(`account count failed: HTTP ${res.status} ${await res.text()}`);
  const n = Number((await res.json()).recordsCount);
  if (!Number.isFinite(n)) throw new Error('account count: no recordsCount in the answer');
  return n;
}

async function writeCount(token, count) {
  const now = new Date();
  const day = `${now.toISOString().slice(0, 10)}`;
  const url = `https://firestore.googleapis.com/v1/projects/${PROJECT}/databases/(default)/documents/meta/authCount`;
  const body = {
    fields: {
      count: { integerValue: String(count) },
      day: { stringValue: day },
      updatedAt: { timestampValue: now.toISOString() },
    },
  };
  const res = await fetch(url, {
    method: 'PATCH',
    headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`write failed: HTTP ${res.status} ${await res.text()}`);
  return day;
}

export async function countAndStore() {
  const token = await accessToken('https://www.googleapis.com/auth/identitytoolkit https://www.googleapis.com/auth/datastore');
  const count = await registeredCount(token);
  await writeCount(token, count);
  return count;
}

// `node scripts/count-users.mjs` still works on its own, for a manual run.
if (process.argv[1] && process.argv[1].endsWith('count-users.mjs')) {
  const count = await countAndStore();
  console.log(`registered accounts: ${count} (written to meta/authCount)`);
}
