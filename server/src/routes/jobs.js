'use strict';

const express        = require('express');
const router         = express.Router();
const JobCtrl        = require('../controllers/JobController');
const AppCtrl        = require('../controllers/ApplicationController');
const duplicateGuard = require('../middleware/duplicateGuard');
const rateLimiter    = require('../middleware/rateLimiter');
const { authenticate } = require('../middleware/auth');
const { validate, schemas } = require('../middleware/validate');

// Public: apply for a job
router.post('/:jobId/apply',
  rateLimiter({ windowMs: 60_000, maxRequests: 10 }),
  validate(schemas.apply),
  duplicateGuard,
  AppCtrl.apply
);

// Protected: job management (RECRUITER or above)
router.post('/',        authenticate(['ADMIN', 'RECRUITER']), validate(schemas.createJob), JobCtrl.createJob);
router.get('/',         JobCtrl.listJobs);
router.get('/:jobId',   JobCtrl.getJob);
router.get('/:jobId/pipeline',  authenticate(['ADMIN', 'RECRUITER']), JobCtrl.getJobPipeline);
router.get('/:jobId/analytics', authenticate(['ADMIN', 'RECRUITER', 'VIEWER']), JobCtrl.getJobAnalytics);

module.exports = router;
