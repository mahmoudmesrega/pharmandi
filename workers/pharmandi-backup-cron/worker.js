var __defProp = Object.defineProperty;
var __name = (target, value) => __defProp(target, "name", { value, configurable: true });

// worker.js
var OWNER = "mahmoudmesrega";
var REPO = "pharmandi";
var WORKFLOW = "firestore-backup.yml";
var FRESH_HOURS = 23;
var STALE_ALERT_HOURS = 26;
var CHECK_KEY = "cron/last-check.json";
async function newestDump(env) {
  let cursor;
  let newest = null;
  do {
    const page = await env.BACKUPS.list({ prefix: "firestore/", cursor, limit: 1e3 });
    for (const o of page.objects) {
      if (!newest || o.uploaded > newest.uploaded)
        newest = o;
    }
    cursor = page.truncated ? page.cursor : void 0;
  } while (cursor);
  return newest;
}
__name(newestDump, "newestDump");
async function gh(env, path, init = {}) {
  return fetch(`https://api.github.com${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${env.GITHUB_TOKEN}`,
      Accept: "application/vnd.github+json",
      "User-Agent": "pharmandi-backup-cron",
      ...init.headers || {}
    }
  });
}
__name(gh, "gh");
async function queuedOrRunning(env) {
  for (const status of ["queued", "in_progress"]) {
    const res = await gh(env, `/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?status=${status}&per_page=1`);
    if (!res.ok)
      throw new Error(`run list (${status}) HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`);
    const body = await res.json();
    if ((body.total_count || 0) > 0)
      return body.workflow_runs[0];
  }
  return null;
}
__name(queuedOrRunning, "queuedOrRunning");
async function alert(env, subject, body, facts = {}) {
  const text = `${subject}\n\n${body}`;
  const out = [];
  if (env.ALERT_WEBHOOK_URL) {
    try {
      const res = await fetch(env.ALERT_WEBHOOK_URL, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text, subject, body, ...facts })
      });
      out.push(`webhook ${res.status}`);
    } catch (e) {
      out.push(`webhook failed: ${String(e && e.message || e).slice(0, 120)}`);
    }
  }
  if (env.TELEGRAM_BOT_TOKEN && env.TELEGRAM_CHAT_ID) {
    try {
      const res = await fetch(`https://api.telegram.org/bot${env.TELEGRAM_BOT_TOKEN}/sendMessage`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ chat_id: env.TELEGRAM_CHAT_ID, text, disable_web_page_preview: true })
      });
      out.push(`telegram ${res.status}`);
    } catch (e) {
      out.push(`telegram failed: ${String(e && e.message || e).slice(0, 120)}`);
    }
  }
  return out.length ? out.join(", ") : "no transport";
}
__name(alert, "alert");
async function tick(env) {
  const now = /* @__PURE__ */ new Date();
  const record = { checked_at: now.toISOString(), newest_dump: null, age_hours: null, action: null, note: "" };
  try {
    const newest = await newestDump(env);
    if (newest) {
      record.newest_dump = newest.key;
      record.age_hours = Math.round((now - new Date(newest.uploaded)) / 36e5 * 10) / 10;
    } else {
      record.note = "no dump in the bucket at all";
    }
    if (record.age_hours !== null && record.age_hours < FRESH_HOURS) {
      record.action = "skip-fresh";
    } else {
      const busy = await queuedOrRunning(env);
      if (busy) {
        record.action = "skip-running";
        record.note = `run ${busy.id} is ${busy.status}`;
      } else {
        const res = await gh(env, `/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/dispatches`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ ref: "main", inputs: { mode: "backup" } })
        });
        if (res.status === 204) {
          record.action = "dispatch";
          try {
            const lr = await gh(env, `/repos/${OWNER}/${REPO}/actions/workflows/${WORKFLOW}/runs?per_page=1`);
            if (lr.ok) {
              const rb = await lr.json();
              const run = (rb.workflow_runs || [])[0];
              if (run)
                record.note = `dispatched run ${run.id}`;
            }
            if (!record.note)
              record.note = "dispatched, run id not read yet";
          } catch (e) {
            record.note = "dispatched, run id not read";
          }
        } else {
          record.action = "dispatch-failed";
          record.note = `HTTP ${res.status}: ${(await res.text()).slice(0, 200)}`;
        }
      }
    }
  } catch (err) {
    record.action = "error";
    record.note = String(err).slice(0, 300);
  }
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
  history.unshift(record);
  const prev = history[1] || null;
  let alertSubject = null;
  if (record.action === "dispatch-failed" && (!prev || prev.action !== "dispatch-failed" || prev.note !== record.note)) {
    alertSubject = "Pharmandi: the backup cron could not start a backup";
  } else if (record.age_hours === null) {
    if (!prev || prev.age_hours !== null)
      alertSubject = "Pharmandi: the backup bucket has no dump";
  } else if (record.age_hours >= STALE_ALERT_HOURS && (!prev || prev.age_hours === null || prev.age_hours < STALE_ALERT_HOURS || prev.newest_dump !== record.newest_dump)) {
    alertSubject = "Pharmandi: the Firestore backup is stale";
  }
  if (alertSubject) {
    const body = [
      `Newest dump: ${record.newest_dump || "none in the bucket"}`,
      `Age: ${record.age_hours === null ? "unknown" : record.age_hours + " h"}`,
      `Action this hour: ${record.action}${record.note ? " (" + record.note + ")" : ""}`,
      `Checked ${record.checked_at} by pharmandi-backup-cron, hourly at minute 17.`,
      `Bucket pharmandi-backups, workflow ${OWNER}/${REPO} ${WORKFLOW}.`
    ].join("\n");
    record.alert = await alert(env, alertSubject, body, { dump: record.newest_dump, age_hours: record.age_hours, action: record.action });
  }
  const payload = { updated_at: record.checked_at, checks: history.slice(0, 24) };
  await env.BACKUPS.put(CHECK_KEY, JSON.stringify(payload, null, 2), {
    httpMetadata: { contentType: "application/json" }
  });
  console.log(JSON.stringify(record));
  return record;
}
__name(tick, "tick");
var worker_default = {
  async scheduled(controller, env, ctx) {
    await tick(env);
  },
  async fetch() {
    return new Response("not found", { status: 404 });
  }
};
export {
  worker_default as default
};
//# sourceMappingURL=worker.js.map