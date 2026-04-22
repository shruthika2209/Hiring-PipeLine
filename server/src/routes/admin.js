'use strict';

const express      = require('express');
const router       = express.Router();
const engine       = require('../engine/PipelineEngine');
const JobCtrl      = require('../controllers/JobController');
const AppCtrl      = require('../controllers/ApplicationController');
const WebhookCtrl  = require('../controllers/WebhookController');
const { withTransaction } = require('../config/db');
const { authenticate }    = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');
const rateLimiter  = require('../middleware/rateLimiter');

// All admin routes require authentication
router.use(authenticate(['ADMIN', 'RECRUITER']));
router.use(rateLimiter({ windowMs: 60_000, maxRequests: 120 }));

// ---------------------------------------------------------------------------
// Application actions
// ---------------------------------------------------------------------------
router.post('/applications/:id/force-promote', authenticate(['ADMIN']), async (req, res, next) => {
  try {
    const app = await withTransaction(c => engine.forcePromote(c, req.params.id));
    res.json({ force_promoted: app.id });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.post('/applications/:id/force-accept', authenticate(['ADMIN', 'RECRUITER']), async (req, res, next) => {
  try {
    const result = await withTransaction(c => engine.forceAccept(c, req.params.id));
    res.json({ force_accepted: result.app.id, promoted: result.promoted?.id || null });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.post('/applications/:id/force-reject', authenticate(['ADMIN', 'RECRUITER']), async (req, res, next) => {
  try {
    const result = await withTransaction(c => engine.forceReject(c, req.params.id));
    res.json({ force_rejected: result.app.id, promoted: result.promoted?.id || null });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.post('/applications/:id/priority', authenticate(['ADMIN', 'RECRUITER']), async (req, res, next) => {
  try {
    const app = await withTransaction(c => engine.setPriority(c, req.params.id));
    res.json({ priority_set: app.id });
  } catch (err) {
    if (err.status) return res.status(err.status).json({ error: err.message });
    next(err);
  }
});

router.patch('/applications/:id/stage',
  authenticate(['ADMIN', 'RECRUITER']),
  validate(schemas.updateStage),
  AppCtrl.updateStage
);

// ---------------------------------------------------------------------------
// Candidate notes
// ---------------------------------------------------------------------------
router.post('/applications/:id/notes',  validate(schemas.addNote), AppCtrl.addNote);
router.get('/applications/:id/notes',   AppCtrl.getNotes);

// ---------------------------------------------------------------------------
// Job management
// ---------------------------------------------------------------------------
router.post('/jobs/:jobId/bulk-import', authenticate(['ADMIN', 'RECRUITER']), JobCtrl.bulkImport);
router.patch('/jobs/:jobId/status',     authenticate(['ADMIN']), validate(schemas.updateJobStatus), JobCtrl.updateJobStatus);

// ---------------------------------------------------------------------------
// Webhooks
// ---------------------------------------------------------------------------
router.post('/jobs/:jobId/webhooks',          authenticate(['ADMIN']), validate(schemas.createWebhook), WebhookCtrl.createWebhook);
router.get('/jobs/:jobId/webhooks',           authenticate(['ADMIN', 'RECRUITER']), WebhookCtrl.listWebhooks);
router.delete('/webhooks/:webhookId',         authenticate(['ADMIN']), WebhookCtrl.deleteWebhook);
router.get('/webhooks/:webhookId/deliveries', authenticate(['ADMIN']), WebhookCtrl.getDeliveries);

module.exports = router;
