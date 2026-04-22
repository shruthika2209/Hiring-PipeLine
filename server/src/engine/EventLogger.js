'use strict';

const nodemailer = require('nodemailer');
const fetch      = require('node-fetch');
const { pool }   = require('../config/db');

const VALID_EVENTS = new Set([
  'APPLIED',
  'MOVED_TO_WAITLIST',
  'PROMOTED_TO_ACTIVE',
  'ACKNOWLEDGED',
  'DECAYED',
  'REJECTED',
  'WITHDRAWN',
  'FORCE_PROMOTED',
  'FORCE_REJECTED',
  'FORCE_ACCEPTED',   // BUG FIX: was missing
  'POSITION_UPDATED',
  'PRIORITY_SET',
  'STAGE_UPDATED',
]);

// ---------------------------------------------------------------------------
// Mailer (configure via .env — falls back to silent no-op if not configured)
// ---------------------------------------------------------------------------
let transporter = null;
if (process.env.SMTP_HOST) {
  transporter = nodemailer.createTransport({
    host:   process.env.SMTP_HOST,
    port:   parseInt(process.env.SMTP_PORT || '587'),
    secure: process.env.SMTP_SECURE === 'true',
    auth: {
      user: process.env.SMTP_USER,
      pass: process.env.SMTP_PASS,
    },
  });
}

const EMAIL_TEMPLATES = {
  PROMOTED_TO_ACTIVE: (name) => ({
    subject: `🎉 You've been shortlisted!`,
    text: `Hi ${name},\n\nGreat news! You have been moved from the waitlist to an active slot in the hiring pipeline.\n\nPlease log in to acknowledge your slot before the deadline to avoid losing it.\n\nBest,\nHiring Team`,
  }),
  FORCE_ACCEPTED: (name) => ({
    subject: `🎊 Congratulations — Offer Extended!`,
    text: `Hi ${name},\n\nWe are thrilled to let you know that your application has been accepted!\n\nOur team will reach out shortly with next steps.\n\nBest,\nHiring Team`,
  }),
  FORCE_REJECTED: (name) => ({
    subject: `Application Update`,
    text: `Hi ${name},\n\nThank you for your interest. After careful consideration, we will not be moving forward with your application at this time.\n\nWe wish you the best in your job search.\n\nBest,\nHiring Team`,
  }),
  DECAYED: (name) => ({
    subject: `⚠️ Action Required — Your slot has expired`,
    text: `Hi ${name},\n\nYour active slot has expired because the acknowledgement deadline was missed. You have been moved back to the waitlist with a priority penalty.\n\nPlease log in to check your current position.\n\nBest,\nHiring Team`,
  }),
  MOVED_TO_WAITLIST: (name) => ({
    subject: `Application Received — You're on the Waitlist`,
    text: `Hi ${name},\n\nThank you for applying! All active slots are currently filled, but you have been added to the waitlist. We'll notify you if a slot opens up.\n\nBest,\nHiring Team`,
  }),
};

async function sendEmail(toEmail, toName, eventType) {
  if (!transporter) return; // SMTP not configured — skip silently
  const tpl = EMAIL_TEMPLATES[eventType];
  if (!tpl) return;
  try {
    const { subject, text } = tpl(toName);
    await transporter.sendMail({
      from: process.env.SMTP_FROM || 'noreply@hirepipeline.com',
      to:   toEmail,
      subject,
      text,
    });
    console.log(`[MAIL] Sent ${eventType} to ${toEmail}`);
  } catch (err) {
    console.error(`[MAIL] Failed to send ${eventType} to ${toEmail}:`, err.message);
  }
}

// ---------------------------------------------------------------------------
// Webhook delivery (async — does NOT block the transaction)
// ---------------------------------------------------------------------------
async function deliverWebhooks(applicationId, jobId, eventType, metadata) {
  try {
    const { rows: hooks } = await pool.query(
      `SELECT * FROM webhooks WHERE job_id = $1 AND active = TRUE AND $2 = ANY(events)`,
      [jobId, eventType]
    );
    for (const hook of hooks) {
      const payload = { event: eventType, application_id: applicationId, job_id: jobId, metadata, timestamp: new Date().toISOString() };
      // Fire and forget with simple retry
      (async () => {
        let success = false; let statusCode = null; let attempts = 0;
        for (let i = 0; i < 3; i++) {
          try {
            attempts++;
            const res = await fetch(hook.url, {
              method: 'POST',
              headers: { 'Content-Type': 'application/json', ...(hook.secret ? { 'X-Webhook-Secret': hook.secret } : {}) },
              body: JSON.stringify(payload),
              timeout: 5000,
            });
            statusCode = res.status; success = res.ok; if (success) break;
          } catch (e) { /* retry */ }
          await new Promise(r => setTimeout(r, 1000 * Math.pow(2, i)));
        }
        await pool.query(
          `INSERT INTO webhook_deliveries (webhook_id, event_type, payload, status_code, success, attempts, last_attempt)
           VALUES ($1,$2,$3,$4,$5,$6,NOW())`,
          [hook.id, eventType, JSON.stringify(payload), statusCode, success, attempts]
        );
      })();
    }
  } catch (err) {
    console.error('[WEBHOOK] Delivery error:', err.message);
  }
}

// ---------------------------------------------------------------------------
// Main log function
// ---------------------------------------------------------------------------
async function log(client, applicationId, jobId, eventType, metadata = {}) {
  if (!VALID_EVENTS.has(eventType)) {
    throw new Error(`[EventLogger] Unknown event type: "${eventType}"`);
  }

  await client.query(
    `INSERT INTO event_logs (application_id, job_id, event_type, metadata) VALUES ($1, $2, $3, $4)`,
    [applicationId, jobId, eventType, JSON.stringify(metadata)]
  );

  console.log(
    `[NOTIFY] ${new Date().toISOString()}  ${eventType.padEnd(22)}` +
    `  app=${applicationId.slice(0, 8)}  job=${jobId.slice(0, 8)}` +
    (Object.keys(metadata).length ? `  ${JSON.stringify(metadata)}` : '')
  );

  // Async side-effects — won't block or fail the transaction
  if (metadata.candidate_email) {
    setImmediate(() => sendEmail(metadata.candidate_email, metadata.candidate_name || '', eventType));
  }
  setImmediate(() => deliverWebhooks(applicationId, jobId, eventType, metadata));
}

module.exports = { log };
