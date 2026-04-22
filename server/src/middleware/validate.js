'use strict';
const { z } = require('zod');

/**
 * Zod validation middleware factory.
 * Usage: router.post('/route', validate(MySchema), handler)
 */
function validate(schema) {
  return (req, res, next) => {
    const result = schema.safeParse(req.body);
    if (!result.success) {
      const errors = result.error.errors.map(e => ({
        field:   e.path.join('.'),
        message: e.message,
      }));
      return res.status(400).json({ error: 'Validation failed', errors });
    }
    req.body = result.data; // use coerced/trimmed values
    next();
  };
}

// ---------------------------------------------------------------------------
// Shared schemas
// ---------------------------------------------------------------------------
const schemas = {
  createJob: z.object({
    title:               z.string().min(2).max(200).trim(),
    description:         z.string().max(2000).trim().optional(),
    active_capacity:     z.coerce.number().int().min(1).max(1000),
    decay_window_hours:  z.coerce.number().min(0.01).max(8760).default(48),
  }),

  apply: z.object({
    candidate_email: z.string().email().max(255).toLowerCase().trim(),
    candidate_name:  z.string().min(2).max(120).trim(),
  }),

  bulkImportItem: z.object({
    email: z.string().email().max(255),
    name:  z.string().min(1).max(120).trim(),  // BUG FIX: validated here
  }),

  exit: z.object({
    reason: z.enum(['REJECTED', 'WITHDRAWN']),
  }),

  updateStage: z.object({
    stage: z.enum(['APPLIED', 'PHONE_SCREEN', 'TECHNICAL', 'FINAL_ROUND', 'OFFER', 'ACCEPTED']),
  }),

  addNote: z.object({
    note_text:   z.string().min(1).max(2000).trim(),
    author_name: z.string().min(1).max(100).trim().default('Admin'),
  }),

  createWebhook: z.object({
    url:    z.string().url().max(500),
    events: z.array(z.string()).min(1),
    secret: z.string().max(255).optional(),
  }),

  updateJobStatus: z.object({
    status: z.enum(['OPEN', 'PAUSED', 'CLOSED']),
  }),

  register: z.object({
    email:    z.string().email().max(255).toLowerCase().trim(),
    password: z.string().min(8).max(128),
    name:     z.string().min(2).max(100).trim(),
    role:     z.enum(['ADMIN', 'RECRUITER', 'VIEWER', 'APPLICANT']).default('APPLICANT'),
  }),

  login: z.object({
    email:    z.string().email().toLowerCase().trim(),
    password: z.string().min(1),
  }),
};

module.exports = { validate, schemas };
