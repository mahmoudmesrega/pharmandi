// Alerting for the backup pipeline.
//
// The failure this exists to fix: on 7 December the nightly backup failed and the only trace was a
// red run in a list nobody opens. A GitHub issue is not a person. So an alert goes to a transport
// that reaches someone, and if no transport is configured the caller is told loudly instead of
// silently doing nothing.
//
// Transports are chosen by environment, so the owner picks one and adds a repository secret:
//   ALERT_WEBHOOK_URL                      any endpoint that accepts {"text": "..."} (Slack, Discord,
//                                          Mattermost, ntfy via its JSON publish, a Cloudflare Worker)
//   TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID  a Telegram bot, free, no server needed
//
// Both are optional; configuring either one is enough.

export class AlertNotConfigured extends Error {
  constructor() {
    super(
      'no alert transport is configured: set ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID, ' +
      'as repository secrets. Until one is set, a failed backup still fails loudly in the run log and ' +
      'still opens an issue, but no person is told.',
    );
    this.name = 'AlertNotConfigured';
  }
}

export function configuredTransports(env = process.env) {
  const out = [];
  if (env.ALERT_WEBHOOK_URL) out.push('webhook');
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) out.push('telegram');
  return out;
}

const message = ({ subject, body }) => `${subject}\n\n${body}`;

export async function dispatch(alert, env = process.env, fetchImpl = fetch) {
  const { subject, body, facts = {} } = alert;
  if (!subject) throw new Error('an alert needs a subject');
  const results = [];

  if (env.ALERT_WEBHOOK_URL) {
    try {
      const res = await fetchImpl(env.ALERT_WEBHOOK_URL, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ text: message(alert), subject, body, ...facts }),
      });
      results.push({ transport: 'webhook', ok: res.ok, status: res.status });
    } catch (err) {
      // Never include the URL in the error: it can carry a token in its query string.
      results.push({ transport: 'webhook', ok: false, status: 0, error: String(err && err.message) });
    }
  }

  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetchImpl(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          chat_id: env.TELEGRAM_CHAT_ID,
          text: message(alert),
          disable_web_page_preview: true,
        }),
      });
      results.push({ transport: 'telegram', ok: res.ok, status: res.status });
    } catch (err) {
      results.push({ transport: 'telegram', ok: false, status: 0, error: String(err && err.message) });
    }
  }

  if (!results.length) throw new AlertNotConfigured();
  return results;
}
