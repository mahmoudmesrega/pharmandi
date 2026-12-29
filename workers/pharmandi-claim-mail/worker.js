// Pharmandi claim confirmation worker (29 Dec 2026, second version).
//
// Two jobs, nothing else goes through here:
//   POST {action:'issue',  claimId}         make a six digit code, write it, mail it
//   POST {action:'confirm', claimId, code}  check the typed code and record the confirmation
//
// Why the check lives here and not in the page: his design is that the code in the mail is the only
// way to prove the work address. A code the claimant's own page could check is a code the claimant's
// own page can try a million times - the rules can refuse a write, but a refused write costs nothing,
// so a client that never records an attempt can guess for ever. The worker holds the credential, so
// the comparison happens where the counter can also be moved, and the page never sees the code.
//
// Environment (set by the operator, never in the page or the repo):
//   FIREBASE_PROJECT   pharmandi
//   FIREBASE_SA        the service account JSON, as a Worker secret: pharmandi-claim-worker, whose
//                      custom role carries datastore.entities.create/get/update only - no delete, no list
//   FIREBASE_API_KEY   the project's public web API key, used to read who is calling
//   MAIL_FROM          Pharmandi <claims@pharmandi.com>
//   MAIL_API_URL       the provider's send endpoint, e.g. https://api.resend.com/emails
//   MAIL_API_KEY       the provider key, as a Worker secret
//   ALLOWED_ORIGIN     https://pharmandi.com
//   FIRESTORE_EMULATOR_HOST  only for local proof runs, e.g. 127.0.0.1:8085
const CODE_TRIES = 5;
const CODE_MINUTES = 15;
const REISSUE_SECONDS = 60;
/* 29 Dec 2026: ALLOWED_ORIGIN takes a comma separated list so a preview instance can be tested on its
   own host without loosening production. Production's value stays exactly https://pharmandi.com; the
   reply echoes whichever listed origin asked, never a wildcard. */
const origins = (env) => String(env.ALLOWED_ORIGIN || 'https://pharmandi.com')
  .split(',').map((s) => s.trim()).filter(Boolean);
const CORS = (env, origin) => {
  const list = origins(env);
  const allow = origin && list.includes(origin) ? origin : (list[0] || 'https://pharmandi.com');
  return {
    'Access-Control-Allow-Origin': allow,
    'Vary': 'Origin',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization',
    'Access-Control-Max-Age': '86400'
  };
};
/* Where the confirmation records live. Production uses claimConfirmations; a preview instance points
   this at a collection that can be cleared, so a test run never leaves a live confirmation behind. */
const confirmations = (env) => String(env.CONFIRMATIONS_COLLECTION || 'claimConfirmations').trim() || 'claimConfirmations';
const clean = (v, n) => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, n);

export default {
  async fetch(request, env) {
    const origin = request.headers.get('Origin') || '';
    const cors = CORS(env, origin);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, cors);
    if (origin && !origins(env).includes(origin)) return json({ ok: false, error: 'origin' }, 403, cors);

    let body;
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'json' }, 400, cors); }
    const action = clean(body.action, 12);
    const claimId = clean(body.claimId, 180);
    if (!/^[A-Za-z0-9_-]{6,64}__[A-Za-z0-9_-]{1,120}$/.test(claimId)) return json({ ok: false, error: 'claim' }, 400, cors);

    /* who is asking: the page sends its Firebase ID token, and Google says which account it belongs to.
       The claim may only be touched by the account that filed it. */
    const caller = await whoIs(request, env);
    if (!caller) return json({ ok: false, error: 'not-signed-in' }, 401, cors);

    try {
      const db = new Db(env);
      const claim = await db.get('companyClaims/' + claimId);
      if (!claim) return json({ ok: false, error: 'no-claim' }, 404, cors);
      if (String(claim.uid || '') !== caller) return json({ ok: false, error: 'not-yours' }, 403, cors);
      if (String(claim.status || '') !== 'pending') return json({ ok: false, error: 'not-pending' }, 409, cors);

      if (action === 'issue') return await issue(env, db, claim, claimId, cors);
      if (action === 'confirm') return await confirm(db, claim, claimId, clean(body.code, 8), cors);
      return json({ ok: false, error: 'action' }, 400, cors);
    } catch (e) {
      /* never echo the code or the credential, whatever went wrong */
      return json({ ok: false, error: 'server', detail: String((e && e.message) || e).slice(0, 120) }, 500, cors);
    }
  }
};

/* ---------------- issuing ---------------- */
async function issue(env, db, claim, claimId, cors) {
  const nowMs = Date.now();
  const existing = await db.get(confirmations(env) + '/' + claimId);
  if (existing && existing.confirmedAt) return json({ ok: false, error: 'already-confirmed' }, 409, cors);
  /* 29 Dec 2026: the tries belong to the claim, not to the code. A new code does not reset them,
     otherwise a claimant could ask for a fresh five every time. */
  const attempts = Number((existing && existing.attempts) || 0);
  if (attempts >= CODE_TRIES) return json({ ok: false, error: 'locked' }, 429, cors);
  const lastIssued = Number((existing && existing.lastIssuedAt) || 0);
  if (lastIssued && nowMs - lastIssued < REISSUE_SECONDS * 1000) return json({ ok: false, error: 'throttled' }, 429, cors);

  const code = sixDigits();
  const expiresMs = nowMs + CODE_MINUTES * 60000;
  const record = {
    claimId, uid: String(claim.uid || ''), slug: String(claim.slug || ''),
    email: String(claim.workEmail || '').toLowerCase().slice(0, 160),
    code, expiresAtMs: expiresMs, attempts, lastIssuedAtMs: nowMs
  };
  if (existing) {
    /* the code and the expiry move; the attempts, the uid and any confirmedAt stay exactly as they are */
    await db.patch(confirmations(env) + '/' + claimId, {
      code: { stringValue: code },
      expiresAt: ts(expiresMs),
      lastIssuedAt: { integerValue: String(nowMs) }
    }, existing.updateTime);
  } else {
    await db.create(confirmations(env) + '/' + claimId, {
      claimId: { stringValue: claimId },
      uid: { stringValue: record.uid },
      slug: { stringValue: record.slug },
      email: { stringValue: record.email },
      code: { stringValue: code },
      expiresAt: ts(expiresMs),
      attempts: { integerValue: '0' },
      lastIssuedAt: { integerValue: String(nowMs) },
      createdAt: ts(nowMs),
      confirmedAt: { nullValue: null }
    });
  }
  const mailed = await sendMail(env, record.email, code, CODE_MINUTES, String(claim.companyName || record.slug), String(claim.name || ''));
  if (!mailed.ok) return json({ ok: false, error: 'mail-' + mailed.error }, 502, cors);
  return json({ ok: true, expiresInMinutes: CODE_MINUTES, triesLeft: CODE_TRIES - attempts }, 200, cors);
}

/* ---------------- confirming ---------------- */
async function confirm(db, claim, claimId, typed, cors) {
  const doc = await db.get(confirmations(env) + '/' + claimId);
  if (!doc) return json({ ok: false, state: 'expired' }, 409, cors);
  if (doc.confirmedAt) return json({ ok: false, state: 'already' }, 409, cors);
  const attempts = Number(doc.attempts || 0);
  if (attempts >= CODE_TRIES) return json({ ok: false, state: 'locked', triesLeft: 0 }, 429, cors);
  if (Number(doc.expiresAtMs || 0) <= Date.now()) return json({ ok: false, state: 'expired', triesLeft: CODE_TRIES - attempts }, 409, cors);
  if (!/^[0-9]{6}$/.test(typed)) return json({ ok: false, state: 'format', triesLeft: CODE_TRIES - attempts }, 400, cors);

  if (typed !== String(doc.code || '')) {
    /* a wrong code costs a try, and the try is written before the answer goes back */
    await db.patch(confirmations(env) + '/' + claimId, { attempts: { integerValue: String(attempts + 1) } }, doc.updateTime);
    const left = CODE_TRIES - (attempts + 1);
    return json({ ok: false, state: left > 0 ? 'wrong' : 'locked', triesLeft: Math.max(0, left) }, 200, cors);
  }
  await db.patch(confirmations(env) + '/' + claimId, { confirmedAt: ts(Date.now()), code: { stringValue: String(doc.code || '') } }, doc.updateTime);
  return json({ ok: true, state: 'confirmed', triesLeft: CODE_TRIES - attempts }, 200, cors);
}

/* ---------------- Firestore over REST ---------------- */
class Db {
  constructor(env) {
    this.project = env.FIREBASE_PROJECT || 'pharmandi';
    this.emulator = env.FIRESTORE_EMULATOR_HOST || '';
    this.env = env;
  }
  base() {
    return this.emulator
      ? 'http://' + this.emulator + '/v1/projects/' + this.project + '/databases/(default)/documents/'
      : 'https://firestore.googleapis.com/v1/projects/' + this.project + '/databases/(default)/documents/';
  }
  async auth() {
    if (this.emulator) return 'Bearer owner';
    return 'Bearer ' + await saToken(this.env);
  }
  async get(path) {
    const r = await fetch(this.base() + path, { headers: { Authorization: await this.auth() } });
    if (r.status === 404) return null;
    if (!r.ok) throw new Error('read-' + r.status);
    const j = await r.json();
    const f = j.fields || {};
    return {
      updateTime: j.updateTime,
      uid: sv(f.uid), slug: sv(f.slug), email: sv(f.email), code: sv(f.code), status: sv(f.status),
      companyName: sv(f.companyName), name: sv(f.name), workEmail: sv(f.workEmail),
      attempts: f.attempts ? Number(f.attempts.integerValue || 0) : 0,
      lastIssuedAt: f.lastIssuedAt ? Number(f.lastIssuedAt.integerValue || 0) : 0,
      expiresAtMs: f.expiresAt && f.expiresAt.timestampValue ? Date.parse(String(f.expiresAt.timestampValue).replace(/(\.\d{3})\d+/, '$1')) : 0,
      confirmedAt: f.confirmedAt && f.confirmedAt.timestampValue ? f.confirmedAt.timestampValue : null
    };
  }
  async create(path, fields) {
    const r = await fetch(this.base() + path + '?currentDocument.exists=false', {
      method: 'PATCH', headers: { Authorization: await this.auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields })
    });
    if (!r.ok) throw new Error('create-' + r.status + ':' + (await r.text()).slice(0, 120));
    return true;
  }
  async patch(path, fields, updateTime) {
    const mask = Object.keys(fields).map((k) => 'updateMask.fieldPaths=' + encodeURIComponent(k)).join('&');
    const q = mask + (updateTime ? '&currentDocument.updateTime=' + encodeURIComponent(updateTime) : '');
    const r = await fetch(this.base() + path + '?' + q, {
      method: 'PATCH', headers: { Authorization: await this.auth(), 'Content-Type': 'application/json' },
      body: JSON.stringify({ fields })
    });
    if (!r.ok) throw new Error('write-' + r.status + ':' + (await r.text()).slice(0, 120));
    return true;
  }
}
const sv = (v) => (v && typeof v === 'object' ? String(v.stringValue || '') : '');
const ts = (ms) => ({ timestampValue: new Date(ms).toISOString() });

/* ---------------- who is calling ---------------- */
async function whoIs(request, env) {
  const h = request.headers.get('Authorization') || '';
  const idToken = /^Bearer\s+(.+)$/i.test(h) ? h.replace(/^Bearer\s+/i, '') : '';
  if (!idToken || !env.FIREBASE_API_KEY) return '';
  const r = await fetch('https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=' + encodeURIComponent(env.FIREBASE_API_KEY), {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ idToken })
  });
  if (!r.ok) return '';
  const j = await r.json().catch(() => null);
  const u = j && j.users && j.users[0];
  return u && u.localId ? String(u.localId) : '';
}

/* ---------------- the service account token ---------------- */
let cached = { token: '', until: 0 };
async function saToken(env) {
  if (cached.token && Date.now() < cached.until - 60000) return cached.token;
  const sa = JSON.parse(env.FIREBASE_SA || '{}');
  if (!sa.client_email || !sa.private_key) throw new Error('no-credential');
  const now = Math.floor(Date.now() / 1000);
  const b64 = (o) => btoa(JSON.stringify(o)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const head = b64({ alg: 'RS256', typ: 'JWT' });
  const claim = b64({ iss: sa.client_email, scope: 'https://www.googleapis.com/auth/datastore', aud: 'https://oauth2.googleapis.com/token', iat: now, exp: now + 3600 });
  const pem = String(sa.private_key).replace(/-----[A-Z ]+-----/g, '').replace(/\s+/g, '');
  const der = Uint8Array.from(atob(pem), (c) => c.charCodeAt(0));
  const key = await crypto.subtle.importKey('pkcs8', der, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['sign']);
  const sig = new Uint8Array(await crypto.subtle.sign('RSASSA-PKCS1-v1_5', key, new TextEncoder().encode(head + '.' + claim)));
  const jwt = head + '.' + claim + '.' + btoa(String.fromCharCode(...sig)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const r = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: jwt })
  });
  const j = await r.json();
  if (!j.access_token) throw new Error('token-' + r.status);
  cached = { token: j.access_token, until: Date.now() + (Number(j.expires_in || 3600) * 1000) };
  return cached.token;
}

/* ---------------- the mail ---------------- */
async function sendMail(env, to, code, minutes, company, name) {
  if (!env.MAIL_API_URL || !env.MAIL_API_KEY || !env.MAIL_FROM) return { ok: false, error: 'not-configured' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return { ok: false, error: 'address' };
  const subject = 'Your Pharmandi confirmation code: ' + code;
  const text = (name ? name + ',\n\n' : '') +
    'Someone claiming the Pharmandi page for ' + company + ' gave this address.\n\n' +
    'Your confirmation code is: ' + code + '\n\n' +
    'Type it on the claim page. It expires in ' + minutes + ' minutes, and it can be tried five times.\n\n' +
    'If that was not you, ignore this email. Nothing changes until the code is entered.\n\nPharmandi';
  const html = '<p>' + (name ? esc(name) + ',<br><br>' : '') +
    'Someone claiming the Pharmandi page for <b>' + esc(company) + '</b> gave this address.</p>' +
    '<p style="font-size:15px">Your confirmation code is:</p>' +
    '<p style="font-size:34px;font-weight:800;letter-spacing:8px;margin:8px 0" dir="ltr">' + esc(code) + '</p>' +
    '<p>Type it on the claim page. It expires in ' + minutes + ' minutes, and it can be tried five times.</p>' +
    '<p>If that was not you, ignore this email. Nothing changes until the code is entered.</p><p>Pharmandi</p>';
  const r = await fetch(env.MAIL_API_URL, {
    method: 'POST', headers: { Authorization: 'Bearer ' + env.MAIL_API_KEY, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html, text })
  });
  if (!r.ok) return { ok: false, error: String(r.status) };
  return { ok: true };
}
function sixDigits() {
  const a = new Uint32Array(1); crypto.getRandomValues(a);
  return String(a[0] % 1000000).padStart(6, '0');
}
function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function json(o, status, cors) {
  return new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
}
