// Backup receiver: writes the nightly Firestore dump into the private R2 bucket and prunes old copies.
// Nothing in the bucket is reachable except through this worker, and every request must prove it comes
// from the backup job, with a short-lived JWT: either one signed by the Firebase service account key,
// or a GitHub Actions OIDC token addressed to this worker.
//
// RES-8: the static BACKUP_TOKEN is gone. It was a shared secret that never expired, was tied to no
// job and no repository, and could not be traced to who used it, while opening list, read, overwrite
// and delete on every backup. See RES-8_STATIC_TOKEN_REMOVAL.md.
const JWK_URL = (iss) => `https://www.googleapis.com/service_accounts/v1/jwk/${encodeURIComponent(iss)}`;
const SA_RE = /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/;
// GitHub Actions can prove who it is with its own OIDC token, so the backup job needs no key at all.
const GH_ISSUER = 'https://token.actions.githubusercontent.com';
const GH_JWKS = 'https://token.actions.githubusercontent.com/.well-known/jwks';
const GH_REPO = 'mahmoudmesrega/pharmandi';
const keyCache = new Map();

function b64uToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function keysFor(jwksUrl) {
  const hit = keyCache.get(jwksUrl);
  if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.keys;
  const res = await fetch(jwksUrl);
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const body = await res.json();
  const keys = (body.keys || []).filter((k) => k && k.kty === 'RSA' && k.n && k.e);
  keyCache.set(jwksUrl, { at: Date.now(), keys });
  return keys;
}

// Verifies a JWT signed by the service account's private key. Returns the payload or null.
export async function verifyGoogleJwt(jwt, expectedAud, now = Date.now()) {
  const parts = String(jwt || '').split('.');
  if (parts.length !== 3) return null;
  const [h, p, s] = parts;
  let header;
  let payload;
  try {
    header = JSON.parse(new TextDecoder().decode(b64uToBytes(h)));
    payload = JSON.parse(new TextDecoder().decode(b64uToBytes(p)));
  } catch {
    return null;
  }
  if (!header || header.alg !== 'RS256') return null;
  if (!payload || typeof payload.iss !== 'string') return null;
  const isGoogle = SA_RE.test(payload.iss);
  const isGithub = payload.iss === GH_ISSUER;
  if (!isGoogle && !isGithub) return null;
  if (payload.aud !== expectedAud) return null;
  const exp = Number(payload.exp || 0) * 1000;
  if (!exp || exp < now - 60000) return null;
  const iat = Number(payload.iat || 0) * 1000;
  if (iat && iat > now + 300000) return null;

  let keys;
  try {
    keys = await keysFor(isGoogle ? JWK_URL(payload.iss) : GH_JWKS);
  } catch {
    return null;
  }
  const data = new TextEncoder().encode(`${h}.${p}`);
  const sig = b64uToBytes(s);
  const candidates = header.kid ? keys.filter((k) => k.kid === header.kid) : [];
  for (const k of candidates.length ? candidates : keys) {
    try {
      const key = await crypto.subtle.importKey(
        'jwk',
        { kty: 'RSA', n: k.n, e: k.e, alg: 'RS256', ext: true },
        { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
        false,
        ['verify'],
      );
      if (await crypto.subtle.verify('RSASSA-PKCS1-v1_5', key, sig, data)) {
        if (isGithub && payload.repository !== GH_REPO) return null;
        return payload;
      }
    } catch {
      /* try the next key */
    }
  }
  return null;
}

async function authorized(request, env) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return false;
  const token = auth.slice('Bearer '.length).trim();
  // No static shared secret: anything without a JWT shape is refused before a key is fetched.
  if (!token.includes('.')) return false;
  return !!(await verifyGoogleJwt(token, new URL(request.url).origin));
}

export default {
  async fetch(request, env) {
    if (!(await authorized(request, env))) return new Response('unauthorized', { status: 401 });
    const url = new URL(request.url);
    const prefix = 'firestore/';
    const retentionDays = Number(env.RETENTION_DAYS || '30');

    if (request.method === 'PUT' && url.pathname.startsWith('/backup/')) {
      const name = url.pathname.slice('/backup/'.length);
      if (!name || name.includes('..') || !/^[A-Za-z0-9._-]+$/.test(name)) {
        return Response.json({ ok: false, error: 'bad name' }, { status: 400 });
      }
      const key = prefix + name;
      const body = await request.arrayBuffer();
      await env.BUCKET.put(key, body, {
        httpMetadata: { contentType: request.headers.get('content-type') || 'application/octet-stream' },
        customMetadata: { sha256: request.headers.get('x-content-sha256') || '' },
      });
      const cutoff = Date.now() - retentionDays * 864e5;
      let cursor;
      const removed = [];
      do {
        const page = await env.BUCKET.list({ prefix, cursor });
        for (const o of page.objects) {
          if (o.uploaded && new Date(o.uploaded).getTime() < cutoff) {
            await env.BUCKET.delete(o.key);
            removed.push(o.key);
          }
        }
        cursor = page.truncated ? page.cursor : undefined;
      } while (cursor);
      return Response.json({ ok: true, key, size: body.byteLength, removed });
    }

    if (request.method === 'GET' && url.pathname === '/list') {
      const page = await env.BUCKET.list({ prefix });
      return Response.json({
        ok: true,
        objects: page.objects.map((o) => ({ key: o.key, size: o.size, uploaded: o.uploaded })),
      });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/backup/')) {
      const key = prefix + url.pathname.slice('/backup/'.length);
      const obj = await env.BUCKET.get(key);
      if (!obj) return new Response('not found', { status: 404 });
      return new Response(obj.body, {
        headers: { 'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream' },
      });
    }

    if (request.method === 'DELETE' && url.pathname.startsWith('/backup/')) {
      const key = prefix + url.pathname.slice('/backup/'.length);
      await env.BUCKET.delete(key);
      return Response.json({ ok: true, key });
    }

    return Response.json({ ok: false, error: 'bad request' }, { status: 400 });
  },
};
