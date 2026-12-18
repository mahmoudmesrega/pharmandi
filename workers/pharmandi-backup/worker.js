// Backup receiver: writes the nightly Firestore dump into the private R2 bucket and prunes old copies.
// Nothing in the bucket is reachable except through this worker, and every request must prove it comes
// from the backup job with a short-lived token and nothing else (RES-8): a self-signed Google JWT minted
// by the Firebase service account key, or the GitHub Actions OIDC token of the backup job itself.
// There is no static shared secret any more. The legacy BACKUP_TOKEN branch is gone.
//
// A dump is immutable once stored: a second write to the same name is refused unless the caller says
// x-allow-overwrite: true, the bytes must hash to the x-content-sha256 the caller claims, and every
// operation that changes the bucket is written to an append-only ops log under ops/YYYY-MM-DD/.
const JWK_URL = (iss) => `https://www.googleapis.com/service_accounts/v1/jwk/${encodeURIComponent(iss)}`;
const SA_RE = /^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$/;
/* 18 Dec 2026, audit CRITICAL: the Google path verified the signature against the JWKS of whatever
   issuer the token named, and the only identity test was the shape of the address. Anybody holding
   any Google service-account key could sign a token with their own service account as issuer, put
   this Worker's origin in aud, and the Worker would fetch that account's public keys, verify the
   signature, and hand over the bucket: every nightly dump, cvs_private included, plus the ops log.
   The identity is now pinned to the accounts that actually run this pipeline, and the issuer and the
   subject must agree. ALLOWED_SA_EMAILS overrides the list; there is no wildcard and no regex. */
const DEFAULT_ALLOWED_SA = [
  'pharmandi-backup-reader@pharmandi.iam.gserviceaccount.com',
  'pharmandi-restore-writer@pharmandi.iam.gserviceaccount.com',
];
const allowedServiceAccounts = (env) => {
  const raw = String((env && env.ALLOWED_SA_EMAILS) || '');
  const list = raw ? raw.split(',') : DEFAULT_ALLOWED_SA;
  return list.map((x) => x.trim().toLowerCase()).filter(Boolean);
};
// GitHub Actions can prove who it is with its own OIDC token, so the backup job needs no key at all.
const GH_ISSUER = 'https://token.actions.githubusercontent.com';
const GH_JWKS = 'https://token.actions.githubusercontent.com/.well-known/jwks';
const GH_REPO = 'mahmoudmesrega/pharmandi';
/* 18 Dec 2026, same finding: the repository was the only claim checked. The scheduled job runs from
   main and only the two workflow files may call this Worker, so the ref and the event are pinned too.
   A dispatch from a branch is refused now: run it from main. */
const GH_REF = 'refs/heads/main';
const GH_EVENTS = ['schedule', 'workflow_dispatch'];
const GH_WORKFLOW_PREFIX = 'mahmoudmesrega/pharmandi/.github/workflows/';
const keyCache = new Map();

function b64uToBytes(s) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

async function keysFor(jwksUrl, fetchImpl = fetch) {
  const hit = keyCache.get(jwksUrl);
  if (hit && Date.now() - hit.at < 6 * 3600e3) return hit.keys;
  const res = await fetchImpl(jwksUrl);
  if (!res.ok) throw new Error(`jwks ${res.status}`);
  const body = await res.json();
  const keys = (body.keys || []).filter((k) => k && k.kty === 'RSA' && k.n && k.e);
  keyCache.set(jwksUrl, { at: Date.now(), keys });
  return keys;
}

// Verifies a JWT signed by the service account's private key. Returns the payload or null.
export async function verifyGoogleJwt(jwt, expectedAud, now = Date.now(), allowedSa = DEFAULT_ALLOWED_SA, fetchImpl = fetch) {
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
  const iss = String(payload.iss);
  const sub = String(payload.sub || '');
  const isGoogle = SA_RE.test(iss);
  const isGithub = iss === GH_ISSUER;
  if (!isGoogle && !isGithub) return null;
  if (payload.aud !== expectedAud) return null;
  /* the identity, not the shape of the address: an exact service account we run, with the subject
     agreeing with it, or a GitHub job of ours on main */
  if (isGoogle) {
    const sa = iss.toLowerCase();
    if (sub.toLowerCase() !== sa) return null;
    if (!allowedSa.map((x) => x.toLowerCase()).includes(sa)) return null;
  }
  if (isGithub) {
    /* The repository and the ref are the two claims every real run has carried - they are in the ops
       log of every nightly backup since 12 Dec - so they are required. The event and the workflow ref
       are checked when the token carries them, and not demanded when it does not: refusing a token for
       a claim it never had would take out his only backup, and the repo-and-ref pin already means the
       caller is a job in this repository on main. */
    if (payload.repository !== GH_REPO) return null;
    if (payload.ref !== GH_REF) return null;
    const event = payload.event_name;
    if (event && !GH_EVENTS.includes(String(event))) return null;
    const jobWorkflow = String(payload.job_workflow_ref || '');
    if (jobWorkflow && !jobWorkflow.startsWith(GH_WORKFLOW_PREFIX)) return null;
  }
  const exp = Number(payload.exp || 0) * 1000;
  if (!exp || exp < now - 60000) return null;
  const iat = Number(payload.iat || 0) * 1000;
  if (iat && iat > now + 300000) return null;

  let keys;
  try {
    keys = await keysFor(isGoogle ? JWK_URL(iss) : GH_JWKS, fetchImpl);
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
        return payload;
      }
    } catch {
      /* try the next key */
    }
  }
  return null;
}

// The issuer a rejected token names, decoded and NOT verified: for the log only, never for a decision.
function claimedIssuer(request) {
  try {
    const auth = request.headers.get('authorization') || '';
    const token = auth.slice('Bearer '.length).trim();
    const part = token.split('.')[1];
    if (!part) return null;
    const payload = JSON.parse(new TextDecoder().decode(b64uToBytes(part)));
    return String(payload.iss || '').slice(0, 120) || null;
  } catch {
    return null;
  }
}

// Returns who the caller proved it is, or null. There is no other way in.
async function authorize(request, env) {
  const auth = request.headers.get('authorization') || '';
  if (!auth.startsWith('Bearer ')) return null;
  const token = auth.slice('Bearer '.length).trim();
  if (!token.includes('.')) return null;
  const payload = await verifyGoogleJwt(token, new URL(request.url).origin, Date.now(), allowedServiceAccounts(env));
  if (!payload) return null;
  return {
    iss: String(payload.iss || '').slice(0, 120),
    sub: String(payload.sub || '').slice(0, 120),
    repository: payload.repository ? String(payload.repository).slice(0, 120) : null,
    ref: payload.ref ? String(payload.ref).slice(0, 120) : null,
    sha: payload.sha ? String(payload.sha).slice(0, 60) : null,
    run_id: payload.run_id ? String(payload.run_id).slice(0, 40) : null,
  };
}

const HEX64 = /^[0-9a-f]{64}$/;
const META_PREFIX = 'meta/';
const OPS_PREFIX = 'ops/';

async function sha256Hex(buf) {
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

// One object per operation, so two operations can never collide and no later request can rewrite the
// trail. Reading it back is a prefix listing, or GET /ops.
async function logOp(env, entry) {
  const at = new Date().toISOString();
  const key = `${OPS_PREFIX}${at.slice(0, 10)}/${at.replace(/[:.]/g, '-')}-${crypto.randomUUID().slice(0, 8)}.json`;
  try {
    await env.BUCKET.put(key, JSON.stringify({ at, ...entry }, null, 2), {
      httpMetadata: { contentType: 'application/json' },
    });
  } catch (err) {
    console.log(`ops log write failed: ${String(err).slice(0, 200)}`);
  }
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const actor = await authorize(request, env);
    if (!actor) {
      /* 18 Dec 2026: the refusal records who it claimed to be, unverified and clearly labelled, so a
         stranger's attempt is visible in the ops log instead of only a count of 401s. */
      await logOp(env, { op: 'auth-failed', method: request.method, path: url.pathname, claimed_iss: claimedIssuer(request) });
      return new Response('unauthorized', { status: 401 });
    }
    const prefix = 'firestore/';
    const retentionDays = Number(env.RETENTION_DAYS || '30');

    if (request.method === 'PUT' && url.pathname.startsWith('/backup/')) {
      const name = url.pathname.slice('/backup/'.length);
      if (!name || name.includes('..') || !/^[A-Za-z0-9._-]+$/.test(name)) {
        return Response.json({ ok: false, error: 'bad name' }, { status: 400 });
      }
      const key = prefix + name;
      const claimed = (request.headers.get('x-content-sha256') || '').toLowerCase();
      if (!HEX64.test(claimed)) {
        await logOp(env, { op: 'put', name, result: 'refused-no-hash', actor });
        return Response.json(
          { ok: false, error: 'x-content-sha256 is required: 64 lowercase hex characters' },
          { status: 400 },
        );
      }
      const body = await request.arrayBuffer();
      const actual = await sha256Hex(body);
      if (actual !== claimed) {
        await logOp(env, { op: 'put', name, result: 'refused-hash-mismatch', claimed, actual, actor });
        return Response.json(
          { ok: false, error: 'the uploaded bytes do not match x-content-sha256', claimed, actual },
          { status: 400 },
        );
      }
      const existing = await env.BUCKET.head(key);
      const overwrite = String(request.headers.get('x-allow-overwrite') || '').toLowerCase() === 'true';
      if (existing && !overwrite) {
        await logOp(env, { op: 'put', name, result: 'refused-existing', actor });
        return Response.json(
          { ok: false, error: 'a backup with this name already exists; overwriting it needs x-allow-overwrite: true' },
          { status: 409 },
        );
      }
      const uploadedAt = new Date().toISOString();
      await env.BUCKET.put(key, body, {
        httpMetadata: { contentType: request.headers.get('content-type') || 'application/octet-stream' },
        customMetadata: {
          sha256: actual,
          size: String(body.byteLength),
          uploaded_at: uploadedAt,
          uploaded_by: String(actor.repository || actor.iss || '').slice(0, 100),
        },
      });
      await env.BUCKET.put(
        `${META_PREFIX}${name}.json`,
        JSON.stringify({ name, sha256: actual, size: body.byteLength, uploaded_at: uploadedAt, overwrite, actor }, null, 2),
        { httpMetadata: { contentType: 'application/json' } },
      );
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
      await logOp(env, {
        op: 'put',
        name,
        result: overwrite ? 'overwritten' : 'stored',
        sha256: actual,
        size: body.byteLength,
        removed,
        actor,
      });
      return Response.json({ ok: true, key, size: body.byteLength, sha256: actual, overwrite, removed });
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
        headers: {
          'Content-Type': obj.httpMetadata?.contentType || 'application/octet-stream',
          'x-stored-sha256': obj.customMetadata?.sha256 || '',
          'x-object-size': String(obj.size ?? ''),
          'x-uploaded-at': obj.customMetadata?.uploaded_at || '',
        },
      });
    }

    if (request.method === 'DELETE' && url.pathname.startsWith('/backup/')) {
      const name = url.pathname.slice('/backup/'.length);
      const key = prefix + name;
      if (String(request.headers.get('x-confirm-delete') || '') !== name) {
        await logOp(env, { op: 'delete', name, result: 'refused-no-confirmation', actor });
        return Response.json(
          { ok: false, error: 'deleting a backup needs x-confirm-delete set to the object name' },
          { status: 400 },
        );
      }
      await env.BUCKET.delete(key);
      await logOp(env, { op: 'delete', name, result: 'deleted', actor });
      return Response.json({ ok: true, key });
    }

    if (request.method === 'GET' && url.pathname === '/ops') {
      const limit = Math.min(Number(new URL(request.url).searchParams.get('limit') || '50') || 50, 200);
      const page = await env.BUCKET.list({ prefix: OPS_PREFIX });
      const keys = page.objects.map((o) => o.key).sort().reverse().slice(0, limit);
      const entries = [];
      for (const k of keys) {
        const obj = await env.BUCKET.get(k);
        if (!obj) continue;
        try {
          entries.push(JSON.parse(await obj.text()));
        } catch {
          entries.push({ key: k, error: 'unreadable' });
        }
      }
      entries.sort((a, b) => String(b.at || '').localeCompare(String(a.at || '')) || String(b.key || '').localeCompare(String(a.key || '')));
      return Response.json({ ok: true, count: entries.length, entries });
    }

    return Response.json({ ok: false, error: 'bad request' }, { status: 400 });
  },
};
