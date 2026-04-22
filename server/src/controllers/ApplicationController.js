'use strict';

const { pool, withTransaction }   = require('../config/db');
const engine                      = require('../engine/PipelineEngine');
const { checkDecaysForJob }       = require('../engine/DecayChecker');

// POST /jobs/:jobId/apply
async function apply(req, res, next) {
  try {
    const { jobId } = req.params;
    const { candidate_email, candidate_name } = req.body;

    const app = await withTransaction(c =>
      engine.applyForJob(c, jobId, candidate_email, candidate_name)
    );
    res.status(201).json({
      application_id: app.id, status: app.status,
      queue_position: app.queue_position, ack_deadline: app.ack_deadline,
    });
  } catch (err) {
    if (err.code === '23505') return res.status(409).json({ error: 'Duplicate application', message: 'You have already applied to this job.' });
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

// GET /applications/:id/status
async function getStatus(req, res, next) {
  try {
    const { rows: [app] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [req.params.id]);
    if (!app) return res.status(404).json({ error: 'Application not found' });

    await withTransaction(c => checkDecaysForJob(c, app.job_id));

    const { rows: [fresh] } = await pool.query(
      `SELECT id, job_id, candidate_name, candidate_email, status, stage,
              queue_position, ack_deadline, decay_penalty, applied_at
       FROM applications WHERE id = $1`,
      [req.params.id]
    );
    res.json(fresh);
  } catch (err) { next(err); }
}

// POST /applications/:id/acknowledge
async function acknowledge(req, res, next) {
  try {
    await withTransaction(c => engine.acknowledge(c, req.params.id));
    res.json({ acknowledged: true });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

// POST /applications/:id/exit
async function exit(req, res, next) {
  try {
    const { reason } = req.body;
    const result = await withTransaction(c => engine.exitApplication(c, req.params.id, reason));
    res.json({
      exited_id: result.exited.id, new_status: reason,
      promoted_application: result.promoted?.id || null,
    });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

// GET /applications/:id/events
async function getEvents(req, res, next) {
  try {
    const limit  = Math.min(parseInt(req.query.limit) || 50, 200);
    const offset = parseInt(req.query.offset) || 0;
    const { rows } = await pool.query(
      `SELECT event_type, metadata, occurred_at FROM event_logs
       WHERE application_id = $1 ORDER BY occurred_at ASC LIMIT $2 OFFSET $3`,
      [req.params.id, limit, offset]
    );
    res.json(rows);
  } catch (err) { next(err); }
}

// POST /admin/applications/:id/notes
async function addNote(req, res, next) {
  try {
    const { note_text, author_name } = req.body;
    const { rows: [note] } = await pool.query(
      `INSERT INTO candidate_notes (application_id, author_name, note_text) VALUES ($1, $2, $3) RETURNING *`,
      [req.params.id, author_name, note_text]
    );
    res.status(201).json(note);
  } catch (err) { next(err); }
}

// GET /admin/applications/:id/notes
async function getNotes(req, res, next) {
  try {
    const { rows } = await pool.query(
      `SELECT * FROM candidate_notes WHERE application_id = $1 ORDER BY created_at ASC`,
      [req.params.id]
    );
    res.json(rows);
  } catch (err) { next(err); }
}

// PATCH /admin/applications/:id/stage
async function updateStage(req, res, next) {
  try {
    const { stage } = req.body;
    const result = await withTransaction(c => engine.updateStage(c, req.params.id, stage));
    res.json(result);
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
}

module.exports = { apply, getStatus, acknowledge, exit, getEvents, addNote, getNotes, updateStage };
