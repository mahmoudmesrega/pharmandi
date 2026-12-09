// Credentials for the two services the backup pipeline talks to.
//
//   accessToken()        a Google OAuth token for the Firestore REST API
//   backupAuthHeader()   the bearer the backup receiver Worker expects
//
// Two credential shapes are supported and no others (RES-8): a service account key held by the
// caller, or, inside GitHub Actions, the job's own OIDC token. There is deliberately no static
// shared secret: a bearer that lives in a repository secret and never expires is the thing this
// pipeline is trying to stop relying on.

import crypto from 'node:crypto';
import { emulatorMode } from './firestore-url.mjs';

const b64url = (b) => Buffer.from(b).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');

export function selfSignedJwt(sa, aud, now = Math.floor(Date.now() / 1000)) {
  const header = { alg: 'RS256', typ: 'JWT', ...(sa.private_key_id ? { kid: sa.private_key_id } : {}) };
  const payload = { iss: sa.client_email, sub: sa.client_email, aud, iat: now, exp: now + 300 };
  const unsigned = `${b64url(JSON.stringify(header))}.${b64url(JSON.stringify(payload))}`;
  return `${unsigned}.${b64url(crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key))}`;
}

export async function backupAuthHeader(env = process.env, fetchImpl = fetch) {
  const receiverUrl = String(env.BACKUP_URL || '').replace(/\/$/, '');
  if (!receiverUrl) throw new Error('BACKUP_URL is required');

  const raw = env.FIREBASE_SA_KEY;
  if (raw) return `Bearer ${selfSignedJwt(JSON.parse(raw), receiverUrl)}`;

  // Keyless path: inside GitHub Actions, prove who we are with the job's own OIDC token, addressed
  // to the receiver. Nothing long-lived is stored anywhere.
  const oidcUrl = env.ACTIONS_ID_TOKEN_REQUEST_URL;
  const oidcToken = env.ACTIONS_ID_TOKEN_REQUEST_TOKEN;
  if (oidcUrl && oidcToken) {
    const res = await fetchImpl(`${oidcUrl}&audience=${encodeURIComponent(receiverUrl)}`, {
      headers: { Authorization: `Bearer ${oidcToken}` },
    });
    if (!res.ok) throw new Error(`github oidc token request failed: HTTP ${res.status}`);
    return `Bearer ${(await res.json()).value}`;
  }

  throw new Error(
    'no credential for the backup receiver: set FIREBASE_SA_KEY, or run inside GitHub Actions where the job OIDC token is available',
  );
}

export async function accessToken(env = process.env, fetchImpl = fetch) {
  // The emulator ignores the bearer, so a local run needs no Google credential at all.
  if (emulatorMode(env)) return env.GOOGLE_ACCESS_TOKEN || 'owner';
  if (env.GOOGLE_ACCESS_TOKEN) return env.GOOGLE_ACCESS_TOKEN;
  const raw = env.FIREBASE_SA_KEY;
  if (!raw) throw new Error('FIREBASE_SA_KEY is not set and no GOOGLE_ACCESS_TOKEN was supplied');
  const sa = JSON.parse(raw);
  const now = Math.floor(Date.now() / 1000);
  const unsigned = `${b64url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }))}.${b64url(JSON.stringify({
    iss: sa.client_email,
    scope: 'https://www.googleapis.com/auth/datastore',
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }))}`;
  const signature = crypto.createSign('RSA-SHA256').update(unsigned).sign(sa.private_key);
  const res = await fetchImpl('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${unsigned}.${b64url(signature)}` }),
  });
  if (!res.ok) throw new Error(`token exchange failed: HTTP ${res.status} ${await res.text()}`);
  return (await res.json()).access_token;
}
