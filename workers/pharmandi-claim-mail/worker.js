// Pharmandi claim confirmation mailer (28 Dec 2026).
//
// One job: take {to, code, slug, companyName, name, expiresInMinutes} from the claim page and mail the
// six digit confirmation code to the work address the claimant typed. No link goes out. Nothing else
// goes through here.
//
// Environment (all set by the operator, never in the page or the repo):
//   SITE_URL        https://pharmandi.com            kept for the origin the page runs on
//   MAIL_FROM       Pharmandi <claims@pharmandi.com>  the sender the provider has verified
//   MAIL_API_URL    the provider's send endpoint, e.g. https://api.resend.com/emails
//   MAIL_API_KEY    the provider key, as a Worker secret
//   ALLOWED_ORIGIN  https://pharmandi.com            the only origin allowed to call this
//
// The provider call is Resend-shaped: POST {from,to,subject,html,text} with a Bearer key. SendGrid and
// Postmark differ only in that one request, which is the only part that changes if the provider does.
const CORS = (env) => ({
  'Access-Control-Allow-Origin': env.ALLOWED_ORIGIN || 'https://pharmandi.com',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Max-Age': '86400'
});

const clean = (v, n) => String(v == null ? '' : v).replace(/[\r\n]+/g, ' ').trim().slice(0, n);

export default {
  async fetch(request, env) {
    const cors = CORS(env);
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });
    if (request.method !== 'POST') return json({ ok: false, error: 'method' }, 405, cors);
    const origin = request.headers.get('Origin') || '';
    if (env.ALLOWED_ORIGIN && origin && origin !== env.ALLOWED_ORIGIN) return json({ ok: false, error: 'origin' }, 403, cors);

    let body;
    try { body = await request.json(); } catch (e) { return json({ ok: false, error: 'json' }, 400, cors); }
    const to = clean(body.to, 160).toLowerCase();
    const code = clean(body.code, 6);
    const slug = clean(body.slug, 120);
    const company = clean(body.companyName, 160) || slug;
    const name = clean(body.name, 120);
    const minutes = Math.min(Math.max(Number(body.expiresInMinutes) || 15, 5), 60);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json({ ok: false, error: 'address' }, 400, cors);
    if (!/^[0-9]{6}$/.test(code)) return json({ ok: false, error: 'code' }, 400, cors);

    /* 29 Dec 2026, his design: a six digit code in the mail, and no link anywhere in it. The code is
       the only thing the reader needs, and it expires. */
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

    if (!env.MAIL_API_URL || !env.MAIL_API_KEY || !env.MAIL_FROM) {
      return json({ ok: false, error: 'mail-not-configured' }, 500, cors);
    }
    const r = await fetch(env.MAIL_API_URL, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + env.MAIL_API_KEY, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env.MAIL_FROM, to: [to], subject, html, text })
    });
    if (!r.ok) {
      const t = await r.text().catch(() => '');
      return json({ ok: false, error: 'provider-' + r.status + ':' + t.slice(0, 120) }, 502, cors);
    }
    return json({ ok: true }, 200, cors);
  }
};

function esc(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function json(o, status, cors) {
  return new Response(JSON.stringify(o), { status, headers: Object.assign({ 'Content-Type': 'application/json' }, cors) });
}
