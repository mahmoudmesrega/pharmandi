// pharmandi-backup-cron
//
// Hourly at :17. Once per UTC day it starts the Firestore backup by dispatching
// firestore-backup.yml on main, and it alerts when a dump is missing, stale, or the
// dispatch itself fails. It never touches Firestore or the dump contents.
//
// This file is the source and is deployed verbatim from the Cloudflare dashboard
// (no bundler, no imports). See SOURCE.md for why it exists.

var OWNER = "mahmoudmesrega";
var REPO = "pharmandi";
var WORKFLOW = "firestore-backup.yml";
var CHECK_KEY = "cron/last-check.json";

// The daily slot. The first hourly tick at or after this UTC hour, when the bucket holds no
// dump dated today (UTC), starts the backup. GitHub's own 01:23Z schedule gets until then to
// land first, so the two triggers do not both run on a night GitHub is working.
// Fixed clock time, not an interval: an interval walks backwards through the day
// (23 h after a 10:39Z dump is 09:39Z, then 08:39Z, ...) and never settles on a nightly hour.
var SLOT_UTC_HOUR = 2;
var MAX_DISPATCH_ATTEMPTS_PER_DAY = 3;
var STALE_ALERT_HOURS = 26;

function utcDay(d) {
  return new Date(d).toISOString().slice(0, 10);
}

async function newestDump(env) {
  let cursor;
  let newest = null;
  do {
    const page = await env.BACKUPS.list({ prefix: "firestore/", cursor, limit: 1000 });
    for (const o of page.objects) {
      if (!newest || o.uploaded > newest.uploaded) newest = o;
    }
    cursor = page.truncated ? page.cursor : undefined;
  } while (cursor);
  return newest;
}

async function gh(env, path, init) {
  init = init || {};
  return fetch("https://api.github.com" + path, {
    ...init,
    headers: {
      Authorization: "Bearer " + env.GITHUB_TOKEN,
      Accept: "application/vnd.github+json",
      "User-Agent": "pharmandi-backup-cron",
      ...(init.headers || {})
    }
  });
}

async function queuedOrRunning(env) {
  for (const status of ["queued", "in_progress"]) {
    const res = await gh(env, "/repos/" + OWNER + "/" + REPO + "/actions/workflows/" + WORKFLOW + "/runs?status=" + status + "&per_page=1");
    if (!res.ok) throw new Error("run list (" + status + ") HTTP " + res.status + ": " + (await res.text()).slice(0, 200));
    const body = await res.json();
    if ((body.total_count || 0) > 0) return body.workflow_runs[0];
  }
  return null;
}

async function alert(env, subject, body, facts) {
  facts = facts || {};
  const text = subject + "\n\n" + body;
  const out = [];
  if (env.ALERT_WEBHOOK_URL) {
    try {
      const res = await fetch(env.ALERT_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, subject, body, ...facts })
      });
      out.push("webhook " + res.status);
    } catch (e) {
      out.push("webhook failed: " + String((e && e.message) || e).slice(0, 120));
    }
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetch("https://api.telegram.org/bot" + env.TELEGRAM_BOT_TOKEN + "/sendMessage", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true })
      });
      out.push("telegram " + res.status);
    } catch (e) {
      out.push("telegram failed: " + String((e && e.message) || e).slice(0, 120));
    }
  }
  return out.length ? out.join(", ") : "no transport";
}

async function tick(env, nowArg) {
  const now = nowArg instanceof Date ? nowArg : new Date();
  const today = utcDay(now);
  const record = {
    checked_at: now.toISOString(),
    slot: today,
    newest_dump: null,
    dump_day: null,
    age_hours: null,
    action: null,
    note: ""
  };

  let history = [];
  try {
    const prev = await env.BACKUPS.get(CHECK_KEY);
    if (prev) {
      const parsed = JSON.parse(await prev.text());
      history = Array.isArray(parsed && parsed.checks) ? parsed.checks : [];
    }
  } catch (err) {
    history = [];
  }

  try {
    const newest = await newestDump(env);
    if (newest) {
      record.newest_dump = newest.key;
      record.dump_day = utcDay(newest.uploaded);
      record.age_hours = Math.round(((now - new Date(newest.uploaded)) / 36e5) * 10) / 10;
    } else {
      record.note = "no dump in the bucket at all";
    }

    let attemptsToday = 0;
    for (const h of history) {
      if (h && h.slot === today && (h.action === "dispatch" || h.action === "dispatch-failed")) attemptsToday++;
    }

    if (record.dump_day === today) {
      record.action = "skip-fresh";
      record.note = "a dump dated " + today + " is already in the bucket";
    } else if (now.getUTCHours() < SLOT_UTC_HOUR) {
      record.action = "skip-early";
      record.note = "daily slot opens at " + SLOT_UTC_HOUR + ":17Z; GitHub's 01:23Z schedule still has time";
    } else if (attemptsToday >= MAX_DISPATCH_ATTEMPTS_PER_DAY) {
      record.action = "skip-attempts-spent";
      record.note = attemptsToday + " dispatch attempts for " + today + " already; waiting on the run";
    } else {
      const busy = await queuedOrRunning(env);
      if (busy) {
        record.action = "skip-running";
        record.note = "run " + busy.id + " is " + busy.status;
      } else {
        const res = await gh(env, "/repos/" + OWNER + "/" + REPO + "/actions/workflows/" + WORKFLOW + "/dispatches", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref: "main", inputs: { mode: "backup" } })
        });
        if (res.status === 204) {
          record.action = "dispatch";
          try {
            const lr = await gh(env, "/repos/" + OWNER + "/" + REPO + "/actions/workflows/" + WORKFLOW + "/runs?per_page=1");
            if (lr.ok) {
              const rb = await lr.json();
              const run = (rb.workflow_runs || [])[0];
              if (run) record.note = "dispatched run " + run.id;
            }
            if (!record.note) record.note = "dispatched, run id not read yet";
          } catch (e) {
            record.note = "dispatched, run id not read";
          }
        } else {
          record.action = "dispatch-failed";
          record.note = "HTTP " + res.status + ": " + (await res.text()).slice(0, 200);
        }
      }
    }
  } catch (err) {
    record.action = "error";
    record.note = String(err).slice(0, 300);
  }

  history.unshift(record);
  const prev = history[1] || null;

  let alertSubject = null;
  if (record.action === "dispatch-failed" && (!prev || prev.action !== "dispatch-failed" || prev.note !== record.note)) {
    alertSubject = "Pharmandi: the backup cron could not start a backup";
  } else if (record.action === "skip-attempts-spent" && (!prev || prev.action !== "skip-attempts-spent")) {
    alertSubject = "Pharmandi: today's backup has not started";
  } else if (record.age_hours === null) {
    if (!prev || prev.age_hours !== null) alertSubject = "Pharmandi: the backup bucket has no dump";
  } else if (
    record.age_hours >= STALE_ALERT_HOURS &&
    (!prev || prev.age_hours === null || prev.age_hours < STALE_ALERT_HOURS || prev.newest_dump !== record.newest_dump)
  ) {
    alertSubject = "Pharmandi: the Firestore backup is stale";
  }

  if (alertSubject) {
    const body = [
      "Newest dump: " + (record.newest_dump || "none in the bucket"),
      "Dump date: " + (record.dump_day || "none") + ", age: " + (record.age_hours === null ? "unknown" : record.age_hours + " h"),
      "Action this hour: " + record.action + (record.note ? " (" + record.note + ")" : ""),
      "Daily slot: " + SLOT_UTC_HOUR + ":17Z, checked " + record.checked_at + " by pharmandi-backup-cron, hourly at minute 17.",
      "Bucket pharmandi-backups, workflow " + OWNER + "/" + REPO + " " + WORKFLOW + "."
    ].join("\n");
    record.alert = await alert(env, alertSubject, body, {
      dump: record.newest_dump,
      dump_day: record.dump_day,
      age_hours: record.age_hours,
      action: record.action
    });
  }

  const payload = { updated_at: record.checked_at, checks: history.slice(0, 24) };
  await env.BACKUPS.put(CHECK_KEY, JSON.stringify(payload, null, 2), {
    httpMetadata: { contentType: "application/json" }
  });

  console.log(JSON.stringify(record));
  return record;
}

var worker_default = {
  async scheduled(controller, env, ctx) {
    await tick(env);
  },
  async fetch() {
    return new Response("not found", { status: 404 });
  }
};

export { worker_default as default, tick as runTick };
