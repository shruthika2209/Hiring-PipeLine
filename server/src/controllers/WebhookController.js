'use strict';

const { pool } = require('../config/db');

// POST /admin/jobs/:jobId/webhooks
async function createWebhook(req, res, next) {
  try {
    const { url, events, secret } = req.body;
    const { rows: [hook] } = await pool.query(
      `INSERT INTO webhooks (job_id, url, events, secret) VALUES ($1, $2, $3, $4) RETURNING *`,
      [req.params.jobId, url, events, secret || null]
    );
    res.status(201).json(hook);
  } catch (err) { next(err); }
}

// GET /admin/jobs/:jobId/webhooks
async function listWebhooks(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, url, events, active, created_at FROM webhooks WHERE job_id = $1 ORDER BY created_at DESC`,
      [req.params.jobId]
    );
    res.json(rows);
  } catch (err) { next(err); }
}

// DELETE /admin/webhooks/:webhookId
async function deleteWebhook(req, res, next) {
  try {
    await pool.query(`UPDATE webhooks SET active = FALSE WHERE id = $1`, [req.params.webhookId]);
    res.json({ deleted: true });
  } catch (err) { next(err); }
}

// GET /admin/webhooks/:webhookId/deliveries
async function getDeliveries(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT id, event_type, status_code, success, attempts, last_attempt, created_at
       FROM webhook_deliveries WHERE webhook_id = $1 ORDER BY created_at DESC LIMIT 50`,
      [req.params.webhookId]
    );
    res.json(rows);
  } catch (err) { next(err); }
}

module.exports = { createWebhook, listWebhooks, deleteWebhook, getDeliveries };
