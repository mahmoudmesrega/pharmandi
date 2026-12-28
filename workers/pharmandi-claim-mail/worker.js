// Pharmandi claim confirmation mailer (28 Dec 2026).
//
// One job: take {to, token, slug, companyName, name} from the claim page and send the confirmation
// link to the work address the claimant typed. Nothing else goes through here.
//
// Environment (all set by the operator, never in the page or the repo):
//   SITE_URL        https://pharmandi.com            the link's base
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
    const token = clean(body.token, 64);
    const slug = clean(body.slug, 120);
    const company = clean(body.companyName, 160) || slug;
    const name = clean(body.name, 120);
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(to)) return json({ ok: false, error: 'address' }, 400, cors);
    if (!/^[0-9a-f]{24,64}$/i.test(token)) return json({ ok: false, error: 'token' }, 400, cors);

    const base = (env.SITE_URL || 'https://pharmandi.com').replace(/\/+$/, '');
    const link = base + '/?confirm=' + encodeURIComponent(token);
    const subject = 'Confirm your company email for Pharmandi';
    const text = (name ? name + ',\n\n' : '') +
      'Someone claiming the Pharmandi page for ' + company + ' gave this address.\n' +
      'Open this link to confirm it:\n' + link + '\n\n' +
      'If that was not you, ignore this email. Nothing changes until the link is opened.\n\nPharmandi';
    const html = '<p>' + (name ? esc(name) + ',<br><br>' : '') +
      'Someone claiming the Pharmandi page for <b>' + esc(company) + '</b> gave this address.</p>' +
      '<p><a href="' + esc(link) + '">Confirm this company email</a></p>' +
      '<p>Or paste this link into your browser:<br><span dir="ltr">' + esc(link) + '</span></p>' +
      '<p>If that was not you, ignore this email. Nothing changes until the link is opened.</p><p>Pharmandi</p>';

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
