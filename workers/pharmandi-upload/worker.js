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
// GET  /file/cv/<uid>/<key>    -> the uploader, an admin, or a company the CVs are open for: verified,
//                                 not suspended, and on Premium, Premium Plus or the owner's grant.
//                                 This is the same test as cvAccess() in firestore.rules.
// DELETE /file/cv/<uid>/<key>  -> the uploader or an admin. Removes the stored file, so a
//                                 candidate who removes their CV removes the file too.
// CV upload: subscriptions are paused (Mahmoud's decision, 6 December 2026), so any signed-in
// account may upload a CV. SUBS_PAUSED=false restores the paid-plan check. Who may READ or
// DELETE a CV is unchanged.
// Deployed. PHM-012 (7 December 2026): SVG is no longer accepted for logos, and every stored
// file is served with X-Content-Type-Options: nosniff plus a sandboxing CSP.
// PHM-023 (7 December 2026): storage is bounded three ways - per account in total, per account per
// day in bytes, and a project-wide ceiling that stays under the R2 free allowance.
const PROJECT_ID = 'pharmandi';
const DAILY_UPLOAD_CAP = 20; // conservative per-user cap; R2 usage stays within free allowance at this scale
// PHM-023: bounds on stored bytes. R2 free allowance is 10 GB, so the project ceiling leaves headroom.
const MAX_USER_BYTES = 60 * 1024 * 1024; // 60 MB stored per account
const MAX_USER_DAY_BYTES = 30 * 1024 * 1024; // 30 MB uploaded per account per day
const MAX_TOTAL_BYTES = 8 * 1024 * 1024 * 1024; // 8 GB across the bucket
const USAGE_TOTAL_KEY = 'usage/total.json';
const usageKey = (uid) => `usage/u/${uid}.json`;
const quotaKey = (uid, day) => `quota/${uid}/${day}`;
const SUBS_PAUSED = true;
// PHM-022 (9 Dec 2026): the public web API key the site already ships. It is used here only to ask
// Google whether the account behind a token is still enabled, and whether the token was issued
// before the last password change. That key is referrer-restricted, so a server-to-server call has
// to set the referrer itself.
const WEB_API_KEY = 'AIzaSyAwXgxST-CyBnDeADO8765uV0e02QOvnB8';
const SITE_ORIGIN = 'https://pharmandi.com'; // subscriptions paused: the CV upload plan check is off, nothing else changes

const KINDS = {
  photo: { types: ['image/png', 'image/jpeg', 'image/webp'], max: 3 * 1024 * 1024 },
  logo: { types: ['image/png', 'image/jpeg', 'image/webp'], max: 3 * 1024 * 1024 },
  cv: {
    types: ['application/pdf', 'application/msword', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
    max: 6 * 1024 * 1024,
  },
};

/* 18 Dec 2026, audit SEC-08: the only check on an uploaded file was the Content-Type header the client
   sent, and the stored extension was whatever the client put in X-File-Name. So an unverified throwaway
   account could park arbitrary bytes on a public URL under an image or PDF type, and pick the extension
   itself. The bytes are now sniffed against the type the caller claims, and the stored extension comes
   from the type that was proven, never from the file name. */
const MAGIC = {
  'image/png': (b) => b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47,
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff,
  'image/webp': (b) => String.fromCharCode(b[0], b[1], b[2], b[3]) === 'RIFF' && String.fromCharCode(b[8], b[9], b[10], b[11]) === 'WEBP',
  'application/pdf': (b) => String.fromCharCode(b[0], b[1], b[2], b[3], b[4]) === '%PDF-',
  'application/msword': (b) => b[0] === 0xd0 && b[1] === 0xcf && b[2] === 0x11 && b[3] === 0xe0,
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': (b) => b[0] === 0x50 && b[1] === 0x4b && b[2] === 0x03 && b[3] === 0x04,
};
const EXT_OF = {
  'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'application/pdf': 'pdf',
  'application/msword': 'doc', 'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
};
const looksLike = (type, bytes) => {
  const test = MAGIC[type];
  return !!test && !!bytes && bytes.byteLength >= 12 && test(bytes);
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
    return { uid: payload.user_id || payload.sub, emailVerified: !!payload.email_verified, token: m[1], iat: payload.iat || 0 };
  } catch (e) {
    return null;
  }
}

// PHM-022 (9 Dec 2026): a verified signature only proves the token was minted by Firebase. It says
// nothing about whether the account has since been disabled or its tokens revoked, so every
// authenticated request asks Google once. One extra call per upload, and uploads are capped.
async function accountActive(user) {
  if (!user) return false;
  try {
    const r = await fetch(`https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${WEB_API_KEY}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Referer: SITE_ORIGIN + '/' },
      body: JSON.stringify({ idToken: user.token }),
    });
    if (!r.ok) return false;
    const j = await r.json().catch(() => ({}));
    const u = (j.users || [])[0];
    if (!u) return false;
    if (u.disabled === true) return false;
    if (u.validSince && Number(u.validSince) > Number(user.iat || 0)) return false;
    return true;
  } catch (e) {
    return false;
  }
}

// One read of the account row, shared by the gates below. Suspension is checked here, so a company
// the owner has stopped cannot upload a file, open a CV or delete one whatever its plan says.
async function accountRow(user) {
  if (!user) return null;
  try {
    const r = await fetch(`https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/accounts/${user.uid}`, {
      headers: { Authorization: 'Bearer ' + user.token },
    });
    if (!r.ok) return null;
    const j = await r.json().catch(() => ({}));
    return j.fields || null;
  } catch (e) {
    return null;
  }
}
const fieldStr = (f, k) => (f && f[k] && typeof f[k].stringValue === 'string') ? f[k].stringValue : '';
const fieldBool = (f, k) => !!(f && f[k] && f[k].booleanValue === true);

async function isSuspended(user) {
  const f = await accountRow(user);
  return !!(f && fieldBool(f, 'suspended'));
}

// The CV read test, identical to cvAccess() in firestore.rules: the account is verified, it is not
// suspended, and it is on Premium or Premium Plus or the owner has opened CVs for it. Before this the
// Worker let any verified company open an approved CV file whatever its plan or grant, so the record
// and the file answered differently.
async function cvReader(user) {
  const f = await accountRow(user);
  if (!f) return false;
  if (fieldBool(f, 'suspended')) return false;
  // 17 Dec 2026: the gold seal, the same test cvAccess() now makes. The slug on the caller's own card
  // is only the lookup key - the binding is approvedUid on the sealed company, which only the owner
  // writes - and the address has to be verified. Without this branch a company he seals reads the CV
  // record under the rules and then cannot download the file here.
  /* 28 Dec 2026, his brief (section E): the Gold Seal is the only CV entitlement. The plan and cvGrant
     branches that stood here are the paused subscription model and are gone, so this answers exactly what
     cvAccess() in the rules answers. */
  return await goldSealed(user);
}

// The sealed company for this account, if the owner put its gold badge there and approved this uid.
async function goldSealed(user) {
  if (!user || !user.emailVerified) return false;
  try {
    const base = `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/`;
    const h = { Authorization: 'Bearer ' + user.token };
    const c = await fetch(base + 'companyCards/' + user.uid, { headers: h });
    if (!c.ok) return false;
    const slug = fieldStr((await c.json().catch(() => ({}))).fields, 'claimCompany');
    if (!slug || slug.length > 120) return false;
    /* 18 Dec 2026, PH-74: the rules moved the owner binding off the world-readable companies document
       and onto companyOwners/{key}, which only an admin can read. This Worker read the old field, so
       after the rules deployed a gold-sealed company would still see its CVs listed and would get a
       silent 403 on the file. The badge is read from companies and the owner from companyOwners - the
       same two sources the rules use, one of each.
       If the owner row is missing, this fails closed, exactly as the rules do: a badge on its own opens
       nothing. It never falls back to approvedUid on companies, because that field is gone from the
       rules and a fallback would quietly keep the hole open. */
    const co = await fetch(base + 'companies/' + encodeURIComponent(slug), { headers: h });
    if (!co.ok) return false;
    const cf = (await co.json().catch(() => ({}))).fields;
    if (fieldStr(cf, 'badge') !== 'yellow') return false;
    /* 28 Dec 2026, his brief section B: the same entitlement test the rules make, including the lapse. A
       subscription-derived seal carries sealUntil (epoch seconds) and stops opening anything when it passes;
       a manual trial seal carries 0 and never lapses. Both fields are admin-only in the rules. */
    const until = Number((cf && cf.sealUntil && cf.sealUntil.integerValue) || 0);
    if (until && until * 1000 <= Date.now()) return false;
    const ow = await fetch(base + 'companyOwners/' + encodeURIComponent(slug), { headers: h });
    if (!ow.ok) return false;
    const of = (await ow.json().catch(() => ({}))).fields;
    return fieldStr(of, 'approvedUid') === user.uid;
  } catch (e) {
    return false;
  }
}

// Reads at most `max` bytes and gives up as soon as the body passes it.
async function readCapped(request, max) {
  if (!request.body) return { bytes: null, tooBig: false };
  const reader = request.body.getReader();
  const chunks = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      try { await reader.cancel(); } catch (e) {}
      return { bytes: null, tooBig: true, size };
    }
    chunks.push(value);
  }
  const bytes = new Uint8Array(size);
  let at = 0;
  for (const c of chunks) { bytes.set(c, at); at += c.byteLength; }
  return { bytes, tooBig: false, size };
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

// The byte counters and the daily upload count live in R2 objects, so the check and the write have
// to be one step: read each object with its etag, write it back only if the etag has not moved, and
// retry when it has. Without this, two uploads that start together both read the same totals, both
// pass the limits and both write, and the account ends up over quota.
const RESERVE_TRIES = 8;

async function readObj(env, key) {
  const o = await env.BUCKET.get(key);
  if (!o) return { text: null, etag: null };
  return { text: (await o.text()) || '', etag: o.etag };
}

async function putIf(env, key, text, etag, contentType) {
  const opts = { httpMetadata: { contentType: contentType || 'application/json' } };
  opts.onlyIf = etag ? { etagMatches: etag } : { etagDoesNotMatch: '*' };
  const r = await env.BUCKET.put(key, text, opts);
  return r || null; // R2 returns null when the precondition fails
}

function parseUsage(text, day) {
  let v = null;
  try { v = text ? JSON.parse(text) : null; } catch { v = null; }
  if (!v) v = { bytes: 0, day, dayBytes: 0 };
  if (v.day !== day) { v.day = day; v.dayBytes = 0; }
  return v;
}

// Takes the space for one upload, or returns the error to send back.
async function reserve(env, uid, size, day) {
  for (let i = 0; i < RESERVE_TRIES; i++) {
    const uo = await readObj(env, usageKey(uid));
    const user = parseUsage(uo.text, day);
    if (user.bytes + size > MAX_USER_BYTES) return { error: 'storage limit reached for this account', status: 413 };
    if (user.dayBytes + size > MAX_USER_DAY_BYTES) return { error: 'daily upload size limit reached', status: 429 };
    const to = await readObj(env, USAGE_TOTAL_KEY);
    let total = null;
    try { total = to.text ? JSON.parse(to.text) : null; } catch { total = null; }
    if (!total) total = { bytes: 0 };
    if (total.bytes + size > MAX_TOTAL_BYTES) return { error: 'storage is full', status: 507 };
    const qo = await readObj(env, quotaKey(uid, day));
    const count = qo.text ? (parseInt(qo.text, 10) || 0) : 0;
    if (count >= DAILY_UPLOAD_CAP) return { error: 'daily upload limit reached', status: 429 };

    const nextUser = { bytes: user.bytes + size, day, dayBytes: user.dayBytes + size };
    const nextTotal = { bytes: total.bytes + size };
    const q1 = await putIf(env, quotaKey(uid, day), String(count + 1), qo.etag, 'text/plain');
    if (!q1) continue;
    const t1 = await putIf(env, USAGE_TOTAL_KEY, JSON.stringify(nextTotal), to.etag);
    if (!t1) { await putIf(env, quotaKey(uid, day), String(count), q1.etag, 'text/plain'); continue; }
    const u1 = await putIf(env, usageKey(uid), JSON.stringify(nextUser), uo.etag);
    if (!u1) {
      await putIf(env, USAGE_TOTAL_KEY, JSON.stringify(total), t1.etag);
      await putIf(env, quotaKey(uid, day), String(count), q1.etag, 'text/plain');
      continue;
    }
    return { user: nextUser, total: nextTotal, day, count: count + 1 };
  }
  return { error: 'busy, try again', status: 503 };
}

// Gives the space back: after a failed file write, or when a CV is deleted.
async function release(env, uid, size, day) {
  for (let i = 0; i < RESERVE_TRIES; i++) {
    const uo = await readObj(env, usageKey(uid));
    const user = parseUsage(uo.text, day);
    const to = await readObj(env, USAGE_TOTAL_KEY);
    let total = null;
    try { total = to.text ? JSON.parse(to.text) : null; } catch { total = null; }
    if (!total) total = { bytes: 0 };
    const nextUser = { bytes: Math.max(0, user.bytes - size), day, dayBytes: Math.max(0, user.dayBytes - size) };
    const nextTotal = { bytes: Math.max(0, total.bytes - size) };
    const t1 = await putIf(env, USAGE_TOTAL_KEY, JSON.stringify(nextTotal), to.etag);
    if (!t1) continue;
    const u1 = await putIf(env, usageKey(uid), JSON.stringify(nextUser), uo.etag);
    if (!u1) { await putIf(env, USAGE_TOTAL_KEY, JSON.stringify(total), t1.etag); continue; }
    return { user: nextUser, total: nextTotal };
  }
  return null;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin') || '';
    // PHM-034 (9 Dec 2026): the github.io origin was only ever needed by preview builds, which are
    // gone (every preview path returns 404). Only the two site hostnames may call this Worker from
    // a browser.
    const allowed = [SITE_ORIGIN, 'https://www.pharmandi.com'];
    const cors = {
      'Access-Control-Allow-Origin': allowed.includes(origin) ? origin : allowed[0],
      'Access-Control-Allow-Methods': 'GET, POST, DELETE, OPTIONS',
      'Access-Control-Allow-Headers': 'Content-Type, X-File-Name, X-Kind, Authorization',
      'Access-Control-Max-Age': '86400',
      Vary: 'Origin',
    };
    const json = (obj, status) =>
      new Response(JSON.stringify(obj), { status: status || 200, headers: { ...cors, 'Content-Type': 'application/json', 'X-Content-Type-Options': 'nosniff' } });

    if (request.method === 'OPTIONS') return new Response(null, { headers: cors });

    if (request.method === 'POST' && url.pathname === '/upload') {
      const user = await authUser(request);
      if (!user) return json({ ok: false, error: 'sign in required' }, 401);
      if (!(await accountActive(user))) return json({ ok: false, error: 'sign in required' }, 401);
      // Suspend (11 Dec 2026): the rules refuse a suspended account's writes, and this is the other
      // door to stored files. A suspended company uploads nothing.
      if (await isSuspended(user)) return json({ ok: false, error: 'account suspended' }, 403);
      /* 18 Dec 2026, audit SEC-08: the site's own rules ask for a verified address before an account
         writes anything. This door did not, so an unverified account could store files here. */
      if (!user.emailVerified) return json({ ok: false, error: 'verify your email address first' }, 403);
      const kind = request.headers.get('X-Kind') || '';
      const type = request.headers.get('Content-Type') || '';
      const name = request.headers.get('X-File-Name') || 'file';
      const rule = KINDS[kind];
      if (!rule) return json({ ok: false, error: 'bad kind' }, 400);
      if (!rule.types.includes(type)) return json({ ok: false, error: 'bad type' }, 415);
      // PHM-039 (9 Dec 2026): refuse an oversized body from its declared length, and stop reading a
      // streamed body as soon as it passes the limit, instead of buffering the whole thing first.
      const declared = Number(request.headers.get('Content-Length') || 0);
      if (declared > rule.max) return json({ ok: false, error: 'too big' }, 413);
      const read = await readCapped(request, rule.max);
      if (read.tooBig) return json({ ok: false, error: 'too big' }, 413);
      const body = read.bytes;
      if (!body || !body.byteLength) return json({ ok: false, error: 'empty' }, 400);
      if (!looksLike(type, body)) return json({ ok: false, error: 'the file is not the type it claims to be' }, 415);
      if (kind === 'cv' && !SUBS_PAUSED && !(await paidPlan(user))) return json({ ok: false, error: 'subscription required' }, 403);
      const day = new Date().toISOString().slice(0, 10);
      const guard = await reserve(env, user.uid, body.byteLength, day);
      if (guard.error) return json({ ok: false, error: guard.error }, guard.status);
      const ext = EXT_OF[type] || 'bin'; // proven type, never the client's file name
      const d = new Date();
      const ym = `${d.getUTCFullYear()}/${String(d.getUTCMonth() + 1).padStart(2, '0')}`;
      const key = kind === 'cv' ? `cv/${user.uid}/${crypto.randomUUID()}.${ext}` : `${kind}/${ym}/${crypto.randomUUID()}.${ext}`;
      try {
        await env.BUCKET.put(key, body, { httpMetadata: { contentType: type }, customMetadata: { uid: user.uid } });
      } catch (e) {
        await release(env, user.uid, body.byteLength, day); // the space was taken; give it back
        return json({ ok: false, error: 'upload failed' }, 500);
      }
      return json({ ok: true, key, url: `${url.origin}/file/${key}` });
    }

    if (request.method === 'DELETE' && url.pathname.startsWith('/file/')) {
      const key = url.pathname.slice('/file/'.length);
      if (!key || key.includes('..')) return json({ ok: false, error: 'bad key' }, 400);
      if (!key.startsWith('cv/')) return json({ ok: false, error: 'bad key' }, 400);
      const user = await authUser(request);
      if (user && !(await accountActive(user))) return json({ ok: false, error: 'not allowed' }, 403);
      if (user && (await isSuspended(user))) return json({ ok: false, error: 'not allowed' }, 403);
      const owner = key.split('/')[1];
      if (!user || (user.uid !== owner && !(await isAdmin(user)))) return json({ ok: false, error: 'not allowed' }, 403);
      const obj = await env.BUCKET.get(key);
      await env.BUCKET.delete(key);
      if (obj) {
        const freed = obj.size || 0;
        const day = new Date().toISOString().slice(0, 10);
        await release(env, owner, freed, day);
      }
      return json({ ok: true, key });
    }

    if (request.method === 'GET' && url.pathname.startsWith('/file/')) {
      const key = url.pathname.slice('/file/'.length);
      if (!key || key.includes('..')) return json({ ok: false, error: 'bad key' }, 400);
      if (!/^(photo|logo|cv)\//.test(key)) return json({ ok: false, error: 'bad key' }, 400);
      if (key.startsWith('cv/')) {
        const user = await authUser(request);
        if (user && !(await accountActive(user))) return json({ ok: false, error: 'not allowed' }, 403);
        const owner = key.split('/')[1];
        if (!user) return json({ ok: false, error: 'not allowed' }, 403);
        if (user.uid !== owner && !(await isAdmin(user))) {
          // CVs are open only for a company the rules would also let read the record: verified, not
          // suspended, Premium or Premium Plus or the owner's grant. And only once the CV is approved.
          if (!(await cvReader(user))) return json({ ok: false, error: 'not allowed' }, 403);
          if (!(await cvApprovedFor(user, `${url.origin}/file/${key}`))) return json({ ok: false, error: 'not allowed' }, 403);
        }
      }
      const obj = await env.BUCKET.get(key);
      if (!obj) return json({ ok: false, error: 'not found' }, 404);
      const headers = new Headers(cors);
      const type = (obj.httpMetadata.contentType || 'application/octet-stream').toLowerCase();
      headers.set('Content-Type', type);
      headers.set('Cache-Control', key.startsWith('cv/') ? 'private, no-store' : 'public, max-age=31536000, immutable');
      // PHM-012: never let the browser re-interpret a stored file as something executable.
      headers.set('X-Content-Type-Options', 'nosniff');
      headers.set('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'; sandbox");
      // Logos uploaded before SVG was blocked may still be in the bucket: make a direct hit download
      // instead of rendering, so an old file cannot run script on the Worker origin.
      if (type.includes('svg')) headers.set('Content-Disposition', 'attachment');
      return new Response(obj.body, { headers });
    }

    return json({ ok: false, error: 'not found' }, 404);
  },
};

export { reserve, release, readCapped };
