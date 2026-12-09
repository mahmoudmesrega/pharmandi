#!/usr/bin/env node
// Send one alert to whatever transport is configured. Used by the backup workflow when a job fails
// for a reason the checks in verify-backup.mjs never got to see, such as the upload itself failing.
//
// Environment:
//   ALERT_SUBJECT     one line
//   ALERT_BODY        the message, or ALERT_BODY_FILE with a path to it
//   ALERT_WEBHOOK_URL, or TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID
//
// Exit 0 when the alert was sent or when no transport is configured (the run is already failing and
// the log says why); 1 only when a configured transport errored, so it is visible.

import { readFileSync } from 'node:fs';
import { AlertNotConfigured, configuredTransports, dispatch } from './lib/alert.mjs';

const subject = process.env.ALERT_SUBJECT || 'Pharmandi: backup pipeline failure';
const body = process.env.ALERT_BODY_FILE
  ? readFileSync(process.env.ALERT_BODY_FILE, 'utf8')
  : (process.env.ALERT_BODY || 'The backup pipeline failed. See the workflow run log.');

try {
  const out = await dispatch({ subject, body, facts: { run: process.env.GITHUB_RUN_URL || null } });
  console.log(`alert dispatched: ${JSON.stringify(out)}`);
} catch (err) {
  if (err instanceof AlertNotConfigured) {
    console.log(`::error::${err.message}`);
    console.log('ALERT NOT SENT: no transport configured');
    process.exit(0);
  }
  console.error(`alert dispatch failed: ${err && err.message}`);
  process.exit(1);
}
