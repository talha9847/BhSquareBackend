// workers/whatsappFollowupWorker.js
const whatsappService = require("../services/whatsappService");
const whatsappFollowupService = require("../services/whatsappFollowupService");
const sequelize = require("../config/db");
const { QueryTypes } = require("sequelize");

// ---------------------------------------------------------------------------
// Config
// ---------------------------------------------------------------------------
const WORKER_ID = process.env.WHATSAPP_WORKER_ID || `worker-${process.pid}`;
const POLL_MS = Number(process.env.WHATSAPP_WORKER_POLL_MS) || 1200_000;
const BATCH_SIZE = Number(process.env.WHATSAPP_WORKER_BATCH) || 10;
const REAP_AFTER_MIN = Number(process.env.WHATSAPP_WORKER_REAP_MIN) || 10;

// Session-based socket: keep at 1 unless you've tested concurrency.
const SEND_CONCURRENCY = Number(process.env.WHATSAPP_WORKER_CONCURRENCY) || 1;
const SEND_GAP_MS = Number(process.env.WHATSAPP_WORKER_GAP_MS) || 3000;

// auto   = use the mapped Pabbly template when available, otherwise text
// text   = always send the follow-up message as free text
const SEND_MODE = String(process.env.WHATSAPP_FOLLOWUP_SEND_MODE || "auto")
  .trim()
  .toLowerCase();
const TEMPLATE_FALLBACK_TO_TEXT =
  String(process.env.WHATSAPP_FOLLOWUP_TEMPLATE_FALLBACK || "true")
    .trim()
    .toLowerCase() !== "false";

// Timestamps are TIMESTAMP (no tz), stored as UTC
const UTC_NOW = "(NOW() AT TIME ZONE 'UTC')";

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
let running = false;
let stopping = false;
let timer = null;
let tickInFlight = null;

// ---------------------------------------------------------------------------
// Reaper — un-stick rows whose worker died mid-send.
// If that was the last allowed attempt, mark failed instead of rescheduling
// (the claim query skips rows with attempts >= max_attempts).
// ---------------------------------------------------------------------------
async function reapStuckFollowups() {
  const rows = await sequelize.query(
    `
    UPDATE whatsapp_followups
       SET status = CASE WHEN attempts >= max_attempts
                         THEN 'failed' ELSE 'scheduled' END,
           failed_at = CASE WHEN attempts >= max_attempts
                            THEN ${UTC_NOW} ELSE failed_at END,
           last_error = COALESCE(last_error, 'worker died mid-send'),
           locked_by = NULL,
           locked_at = NULL
     WHERE status = 'processing'
       AND locked_at < ${UTC_NOW} - make_interval(mins => :minutes)
    RETURNING id, locked_by, attempts, status
    `,
    {
      type: QueryTypes.SELECT,
      replacements: { minutes: REAP_AFTER_MIN },
    },
  );

  if (rows.length > 0) {
    console.warn(
      `[worker:${WORKER_ID}] reaped ${rows.length} stuck follow-up(s):`,
      rows.map((r) => `${r.id}->${r.status}`),
    );
  }
  return rows.length;
}

// ---------------------------------------------------------------------------
// Release claims we never attempted (shutdown / already tried this tick).
// attempts is rolled back because no send was made.
// ---------------------------------------------------------------------------
async function releaseClaims(ids) {
  if (!ids.length) return;
  await sequelize.query(
    `
    UPDATE whatsapp_followups
       SET status = 'scheduled',
           locked_by = NULL,
           locked_at = NULL,
           attempts = GREATEST(attempts - 1, 0)
     WHERE id IN (:ids) AND status = 'processing'
    `,
    { type: QueryTypes.UPDATE, replacements: { ids } },
  );
}

// ---------------------------------------------------------------------------
// Process one claimed follow-up
// ---------------------------------------------------------------------------
async function processOne(followup) {
  const started = Date.now();

  try {
    const referenceId = `followup-${followup.id}-attempt-${followup.attempts}`;

    // The app template's message can always be sent as free text. If it has a
    // mapping to an approved Pabbly template, that template is preferred
    // (unless WHATSAPP_FOLLOWUP_SEND_MODE=text). Free text is only deliverable
    // inside WhatsApp's 24-hour customer-service window.
    let templateConfig = null;
    let leadName = "";

    if (
      !followup.pabbly_template &&
      SEND_MODE !== "text" &&
      followup.template_id
    ) {
      templateConfig = await whatsappService.getFollowUpTemplateConfig(
        followup.template_id,
      );
    }

    const templateName =
      followup.pabbly_template?.templateName ||
      templateConfig?.pabbly_template_name;
    if (templateName) {
      const usesName = /\{\{?\s*name\s*\}?\}/i.test(
        templateConfig?.message || "",
      );
      if (usesName && followup.lead_id) {
        const [lead] = await sequelize.query(
          `SELECT customer_name FROM leads WHERE id = :id LIMIT 1`,
          { type: QueryTypes.SELECT, replacements: { id: followup.lead_id } },
        );
        leadName = lead?.customer_name || "";
      }

      const result = await whatsappService.sendTemplateMessage(
        followup.whatsapp_number,
        followup.pabbly_template
          ? {
              ...followup.pabbly_template,
              referenceId,
              allowTextFallback: false,
            }
          : {
              referenceId,
              templateName,
              headerImageUrl:
                templateConfig.pabbly_header_image_url || undefined,
              bodyParams: usesName ? [leadName || "Customer"] : [],
              fallbackText: followup.message,
              allowTextFallback: TEMPLATE_FALLBACK_TO_TEXT,
            },
      );

      await whatsappFollowupService.markFollowupSent({
        id: followup.id,
        provider_message_id: result?.messageId ?? null,
        provider_payload: {
          provider: result?.provider ?? "pabbly",
          mode: result?.mode ?? null,
          success: result?.success ?? true,
          template: result?.fallback !== "text",
          templateName: result?.templateName ?? templateName,
          fallback: result?.fallback ?? null,
          templateError: result?.templateError ?? null,
          number: result?.number ?? followup.whatsapp_number,
          messageId: result?.messageId ?? null,
          referenceId: result?.referenceId ?? referenceId,
          providerStatus: result?.providerStatus ?? null,
          httpStatus: result?.httpStatus ?? null,
          response: result?.response ?? null,
        },
      });

      await whatsappFollowupService.logFollowupSuccess({
        followup_id: followup.id,
        attempt_no: followup.attempts,
        http_status: result?.httpStatus ?? 200,
        response_body: {
          provider: result?.provider ?? "pabbly",
          template: result?.fallback !== "text",
          templateName: result?.templateName ?? templateName,
          fallback: result?.fallback ?? null,
          templateError: result?.templateError ?? null,
          messageId: result?.messageId ?? null,
          referenceId: result?.referenceId ?? referenceId,
          providerStatus: result?.providerStatus ?? null,
          response: result?.response ?? null,
        },
        duration_ms: Date.now() - started,
      });

      console.log(
        `[worker:${WORKER_ID}] sent ${
          result?.fallback === "text"
            ? "text fallback for template"
            : "template"
        } followup=${followup.id} template=${templateName} attempt=${followup.attempts} messageId=${result?.messageId || "n/a"} ref=${result?.referenceId || referenceId} (${Date.now() - started}ms)`,
      );

      return { id: followup.id, status: "sent" };
    }

    const result = await whatsappService.sendMessage(
      followup.whatsapp_number,
      followup.message,
      { referenceId },
    );

    await whatsappFollowupService.markFollowupSent({
      id: followup.id,
      provider_message_id: result?.messageId ?? null,
      provider_payload: {
        provider: result?.provider ?? "pabbly",
        mode: result?.mode ?? null,
        success: result?.success ?? true,
        template: false,
        sendMode: SEND_MODE,
        number: result?.number ?? followup.whatsapp_number,
        messageId: result?.messageId ?? null,
        referenceId: result?.referenceId ?? referenceId,
        providerStatus: result?.providerStatus ?? null,
        httpStatus: result?.httpStatus ?? null,
        response: result?.response ?? null,
      },
    });

    await whatsappFollowupService.logFollowupSuccess({
      followup_id: followup.id,
      attempt_no: followup.attempts,
      http_status: result?.httpStatus ?? 200,
      response_body: {
        provider: result?.provider ?? "pabbly",
        template: false,
        sendMode: SEND_MODE,
        messageId: result?.messageId ?? null,
        referenceId: result?.referenceId ?? referenceId,
        providerStatus: result?.providerStatus ?? null,
        response: result?.response ?? null,
      },
      duration_ms: Date.now() - started,
    });

    console.log(
      `[worker:${WORKER_ID}] sent followup=${followup.id} attempt=${followup.attempts} messageId=${result?.messageId || "n/a"} ref=${result?.referenceId || referenceId} (${Date.now() - started}ms)`,
    );

    return { id: followup.id, status: "sent" };
  } catch (err) {
    const message = err?.message || String(err);

    console.error(
      `[worker:${WORKER_ID}] failed followup=${followup.id} attempt=${followup.attempts}: ${message}`,
    );

    try {
      await whatsappFollowupService.markFollowupFailed({
        id: followup.id,
        error: message,
        httpStatus: err?.httpStatus ?? null,
        durationMs: Date.now() - started,
      });
    } catch (markErr) {
      console.error(
        `[worker:${WORKER_ID}] could not mark followup=${followup.id} failed:`,
        markErr.message,
      );
    }

    return { id: followup.id, status: "failed", error: message };
  }
}

// ---------------------------------------------------------------------------
// Send a batch with a gap + jitter between messages
// ---------------------------------------------------------------------------
async function processBatch(rows) {
  const results = [];
  let i = 0;

  const workers = Array.from(
    { length: Math.max(1, SEND_CONCURRENCY) },
    async () => {
      while (true) {
        if (stopping) return;
        const idx = i++;
        if (idx >= rows.length) return;
        results[idx] = await processOne(rows[idx]);

        if (i < rows.length) {
          const jitter = Math.floor(Math.random() * 2000);
          await new Promise((r) => setTimeout(r, SEND_GAP_MS + jitter));
        }
      }
    },
  );

  await Promise.all(workers);
  return results.filter(Boolean);
}

// ---------------------------------------------------------------------------
// One poll cycle: send everything that is due and not sent, 10 at a time
// ---------------------------------------------------------------------------
async function tick() {
  try {
    console.log(`[worker:${WORKER_ID}] tick @ ${new Date().toISOString()}`);
    await reapStuckFollowups();

    const seen = new Set(); // ids already attempted this tick
    let totalClaimed = 0;
    let totalSent = 0;
    let totalFailed = 0;

    while (true) {
      if (stopping) break;

      // due = run_at <= now AND status in ('scheduled','failed') AND attempts < max_attempts
      const claimed = await whatsappFollowupService.claimDueFollowups({
        workerId: WORKER_ID,
        batchSize: BATCH_SIZE,
      });

      if (claimed.length === 0) break;

      // Safety net: never send the same row twice in one tick
      const fresh = claimed.filter((r) => !seen.has(r.id));
      const repeats = claimed.filter((r) => seen.has(r.id));

      if (repeats.length) await releaseClaims(repeats.map((r) => r.id));
      if (fresh.length === 0) break;

      fresh.forEach((r) => seen.add(r.id));
      totalClaimed += fresh.length;
      console.log(
        `[worker:${WORKER_ID}] claimed ${fresh.length} (total ${totalClaimed})`,
      );

      if (stopping) {
        await releaseClaims(fresh.map((r) => r.id));
        break;
      }

      const results = await processBatch(fresh);

      for (const r of results) {
        if (r.status === "sent") totalSent++;
        else if (r.status === "failed") totalFailed++;
      }

      // If we stopped mid-batch, give back the rows we never reached
      const done = new Set(results.map((r) => r.id));
      const unreached = fresh.filter((r) => !done.has(r.id));
      if (unreached.length) await releaseClaims(unreached.map((r) => r.id));
    }

    if (totalClaimed > 0) {
      console.log(
        `[worker:${WORKER_ID}] tick drained: claimed=${totalClaimed} sent=${totalSent} failed=${totalFailed}`,
      );
    }
  } catch (err) {
    console.error(`[worker:${WORKER_ID}] tick error:`, err);
  }
}

// ---------------------------------------------------------------------------
// Start / stop
// ---------------------------------------------------------------------------
function startWhatsappFollowupWorker() {
  if (running) {
    console.warn(`[worker:${WORKER_ID}] already running — ignoring start()`);
    return;
  }
  running = true;
  stopping = false;

  const loop = async () => {
    if (!running) return;
    tickInFlight = tick();
    try {
      await tickInFlight;
    } catch (_) {
      /* tick swallows */
    }
    tickInFlight = null;

    if (!running) return;
    timer = setTimeout(loop, POLL_MS);
  };

  console.log(
    `[worker:${WORKER_ID}] started (poll=${POLL_MS}ms, batch=${BATCH_SIZE}, concurrency=${SEND_CONCURRENCY}, reap=${REAP_AFTER_MIN}min, sendMode=${SEND_MODE}, templateFallback=${TEMPLATE_FALLBACK_TO_TEXT})`,
  );
  loop();
}

async function stopWhatsappFollowupWorker() {
  if (!running) return;
  console.log(`[worker:${WORKER_ID}] stopping...`);
  stopping = true;
  running = false;

  if (timer) {
    clearTimeout(timer);
    timer = null;
  }

  if (tickInFlight) {
    try {
      await tickInFlight;
    } catch (_) {
      /* ignore */
    }
  }

  console.log(`[worker:${WORKER_ID}] stopped`);
}

module.exports = {
  startWhatsappFollowupWorker,
  stopWhatsappFollowupWorker,
  _tick: tick,
  _reap: reapStuckFollowups,
  _processOne: processOne,
};
