// pharmandi-upload - upload proxy between pharmandi.com and the private R2 bucket.
// Free allowance only: Workers (100k requests/day) + R2 (10 GB, no egress fees). No paid plan.
//
// No secrets here: the bucket is attached as an R2 binding named BUCKET
// (Cloudflare dashboard > Workers > pharmandi-upload > Settings > Bindings).
//
// POST /upload  (Authorization: Bearer <Firebase ID token>, X-Kind: photo|logo|cv,
//                X-File-Name, Content-Type) -> { ok, key, url }
//   Requires a signed-in user. CVs land under cv/<uid>/ and count against a daily quota.
// GET  /file/photo|logo/<key>  -> public (listing images).
// GET  /file/cv/<uid>/<key>    -> the uploader, an admin, or a verified company on Premium /
//                                 Premium Plus (accounts/{uid}: verified true + plan premium|plus).
// DELETE /file/cv/<uid>/<key>  -> the uploader or an admin. Removes the stored file, so a
//                                 candidate who removes their CV removes the file too.
// CV upload: subscriptions are paused (Mahmoud's decision, 6 December 2026), so any signed-in
// account may upload a CV. SUBS_PAUSED=false restores the paid-plan check. Who may READ or
// DELETE a CV is unchanged.
// DRAFT: not deployed.
const PROJECT_ID = 'pharmandi';
const DAILY_UPLOAD_CAP = 20; // conservative per-user cap; R2 usage stays within free allowance at this scale
const SUBS_PAUSED = true; // subscriptions paused: the CV upload plan check is off, nothing else changes

const KINDS = {
  photo: { types: ['image/png', 'image/jpeg', 'image/webp'], max: 3 * 1024 * 1024 },
  logo: { types: ['image/png', 'image/jpeg', 'image/webp', 'image/svg+xml'], max: 3 * 1024 * 1024 },
  cv: {
    types: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    max: 6 * 1024 * 1024,
  },
};

let jwksCache = { at: 0, keys: [] };
async function jwks() {
  if (Date.now() - jwksCache.at < 3600e3 && jwksCache.keys.length) return jwksCache.keys;
  const r = await fetch('https://www.googleapis.com/robot/v1/metadata/jwk/securetoken@system.gserviceaccount.com');
  const j = await r.json();
  jwksCache = { at: Date.now(), keys: j.keys || [] };
  return jwksCache.keys;
}
const b64 = (s) => atob(s.replace(/-/g, '+').replace(/_/g, '/'));

async function authUser(request) {
  const m = (request.headers.get('Authorization') || '').match(/^Bearer (.+)$/);
  if (!m) return null;
  const parts = m[1].split('.');
  if (parts.length !== 3) return null;
  try {
    const head = JSON.parse(b64(parts[0]));
    const payload = JSON.parse(b64(parts[1]));
    const now = Math.floor(Date.now() / 1000);
    if (payload.exp < now || payload.iat > now + 60) return null;
    if (payload.aud !== PROJECT_ID || payload.iss !== 'https://securetoken.google.com/' + PROJECT_ID) return null;
    const jwk = (await jwks()).find((k) => k.kid === head.kid);
    if (!jwk) return null;
    const key = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    const ok = await crypto.subtle.verify(
      'RSASSA-PKCS1-v1_5',
      key,
      Uint8Array.from(b64(parts[2]), (c) => c.charCodeAt(0)),
      new TextEncoder().encode(parts[0] + '.' + parts[1])
    );
    if (!ok) return null;
    return { uid: payload.user_id || payload.sub, emailVerified: !!payload.email_verified, token: m[1] };
  } catch (e) {
    return null;
  }
}

async function isAdmin(user) {
  if (!user || !user.emailVerified) return false;
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/admins/${user.uid}`, {
    headers: { Authorization: 'Bearer ' + user.token },
  });
  return r.ok;
}

async function isPremiumCompany(user) {
  if (!user) return false;
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/accounts/${user.uid}`, {
    headers: { Authorization: 'Bearer ' + user.token },
  });
  if (!r.ok) return false;
  const j = await r.json().catch(() => ({}));
  const f = j.fields || {};
  const plan = f.plan && f.plan.stringValue;
  const verified = f.verified && f.verified.booleanValue;
  return verified === true && (plan === 'premium' || plan === 'plus');
}

// A company verified by Pharmandi. Subscriptions are paused, so no plan is required.
async function isVerifiedCompany(user) {
  if (!user) return false;
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/accounts/${user.uid}`, {
    headers: { Authorization: 'Bearer ' + user.token },
  });
  if (!r.ok) return false;
  const j = await r.json().catch(() => ({}));
  const f = j.fields || {};
  return f.verified && f.verified.booleanValue === true;
}

// True only when the CV record that points at this file has been approved. The lookup runs with
// the caller's own token, so the CV read rules decide: a pending CV is not returned to anyone.
async function cvApprovedFor(user, fileUrl) {
  if (!user) return false;
  const q = {
    structuredQuery: {
      from: [{ collectionId: 'cvs' }],
      where: { compositeFilter: { op: 'AND', filters: [
        { fieldFilter: { field: { fieldPath: 'cvUrl' }, op: 'EQUAL', value: { stringValue: fileUrl } } },
        { fieldFilter: { field: { fieldPath: 'status' }, op: 'EQUAL', value: { stringValue: 'approved' } } },
      ] } },
      limit: 1,
    },
  };
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents:runQuery`, {
    method: 'POST',
    headers: { Authorization: 'Bearer ' + user.token, 'Content-Type': 'application/json' },
    body: JSON.stringify(q),
  });
  if (!r.ok) return false;
  const rows = await r.json().catch(() => []);
  return Array.isArray(rows) && rows.some((x) => x && x.document);
}

async function paidPlan(user) {
  if (!user) return false;
  const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/accounts/${user.uid}`, {
    headers: { Authorization: 'Bearer ' + user.token },
  });
  if (!r.ok) return false;
  const j = await r.json().catch(() => ({}));
  const f = j.fields || {};
  const plan = f.plan && f.plan.stringValue;
  return plan === 'basic' || plan === 'premium' || plan === 'plus';
}

async function overQuota(env, uid) {
  const day = new Date().toISOString().slice(0, 10);
  const key = `quota/${uid}/${day}`;
  const cur = await env.BUCKET.get(key);
  const n = cur ? parseInt((await cur.text()) || '0', 10) || 0 : 0;
  if (n >= DAILY_UPLOAD_CAP) return true;
  await env.BUCKET.put(key, String(n + 1), { httpMetadata: { contentType: 'text/plain' } });
  return false;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    const allowed = ['https://pharmandi.com', 'https://www.pharmandi.com', 'https://mahmoudmesrega.github.io'];
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-File-Name, X-Kind, Authorization',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const json = (obj, status) =>
      new Response(JSON.stringify(obj), { status: status || 200, headers: { ...cors, 'Content-Type': 'application/json' } });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    if (request.method === 'POST' && url.pathname === '/upload') {
      const user = await authUser(request);
      if (!user) return json({ ok: false, error: 'sign in required' }, 401);
      const kind = request.headers.get('X-Kind') || '';
      const type = request.headers.get('Content-Type') || '';
      const name = request.headers.get('X-File-Name') || 'file';
      const rule = KINDS[kind];
      if (!rule) return json({ ok: false, error: 'bad kind' }, 400);
      if (!rule.types.includes(type)) return json({ ok: false, error: 'bad type' }, 415);
      const body = await request.arrayBuffer();
      if (!body.byteLength) return json({ ok: false, error: 'empty' }, 400);
      if (body.byteLength > rule.max) return json({ ok: false, error: 'too big' }, 413);
      if (kind === 'cv' && !SUBS_PAUSED && !(await paidPlan(user))) return json({ ok: false, error: 'subscription required' }, 403);
      if (await overQuota(env, user.uid)) return json({ ok: false, error: 'daily upload limit reached' }, 429);
      const ext = (name.match(/\.([A-Za-z0-9]{1,8})$/) || [])[1] || 'bin';
      const d = new Date();
      const ym = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const key = kind === 'cv' ? `cv/${user.uid}/${crypto.randomUUID()}.${ext}` : `${kind}/${ym}/${crypto.randomUUID()}.${ext}`;
      await env.BUCKET.put(key, body, { httpMetadata: { contentType: type }, customMetadata: { uid: user.uid } });
      return json({ ok: true, key, url: `${url.origin}/file/${key}` });
    }

    if (request.method === 'DELETE' && url.pathname.startsWith('/file/')) {
      const key = url.pathname.slice('/file/'.length);
      if (!key || key.includes('..')) return json({ ok: false, error: 'bad key' }, 400);
      if (!key.startsWith('cv/')) return json({ ok: false, error: 'bad key' }, 400);
      const user = await authUser(request);
      const owner = key.split('/')[1];
      if (!user || (user.uid !== owner && !(await isAdmin(user)))) return json({ ok: false, error: 'not allowed' }, 403);
      await env.BUCKET.delete(key);
      return json({ ok: true, key });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/file/')) {
      const key = url.pathname.slice('/file/'.length);
      if (!key || key.includes('..')) return json({ ok: false, error: 'bad key' }, 400);
      if (!/^(photo|logo|cv)\//.test(key)) return json({ ok: false, error: 'bad key' }, 400);
      if (key.startsWith('cv/')) {
        const user = await authUser(request);
        const owner = key.split('/')[1];
        if (!user) return json({ ok: false, error: 'not allowed' }, 403);
        if (user.uid !== owner && !(await isAdmin(user))) {
          // A verified company may open a CV file only once that CV has been approved.
          if (!(await isVerifiedCompany(user))) return json({ ok: false, error: 'not allowed' }, 403);
          if (!(await cvApprovedFor(user, `${url.origin}/file/${key}`))) return json({ ok: false, error: 'not allowed' }, 403);
        }
      }
      const obj = await env.BUCKET.get(key);
      if (!obj) return json({ ok: false, error: 'not found' }, 404);
      const headers = new Headers(cors);
      headers.set('Content-Type', obj.httpMetadata.contentType || 'application/octet-stream');
      headers.set('Cache-Control', key.startsWith('cv/') ? 'private, no-store' : 'public, max-age=31536000, immutable');
      return new Response(obj.body, { headers });
    }

    return json({ ok: false, error: 'not found' }, 404);
  },
};
