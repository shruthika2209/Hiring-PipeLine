'use strict';

const EventLogger = require('./EventLogger');

const DECAY_PENALTY_POSITIONS = 3;

class PipelineEngine {

  // -------------------------------------------------------------------------
  // ADMISSION
  // -------------------------------------------------------------------------
  async applyForJob(client, jobId, candidateEmail, candidateName) {
    const { rows: jobs } = await client.query(
      `SELECT * FROM jobs WHERE id = $1 FOR UPDATE`, [jobId]
    );
    if (!jobs.length) { const e = new Error('Job not found'); e.status = 404; throw e; }
    const job = jobs[0];

    // BUG FIX: Block applications on non-OPEN jobs
    if (job.status !== 'OPEN') {
      const e = new Error(`This job is not accepting applications (status: ${job.status})`);
      e.status = 409; throw e;
    }

    const { rows: [{ active_count }] } = await client.query(
      `SELECT COUNT(*)::int AS active_count FROM applications WHERE job_id = $1 AND status = 'ACTIVE'`,
      [jobId]
    );

    const hasSlot = active_count < job.active_capacity;
    const status  = hasSlot ? 'ACTIVE' : 'WAITLIST';

    let nextPosition = null;
    if (!hasSlot) {
      const { rows: [{ max_pos }] } = await client.query(
        `SELECT COALESCE(MAX(queue_position), 0)::int AS max_pos FROM applications WHERE job_id = $1 AND status = 'WAITLIST'`,
        [jobId]
      );
      nextPosition = max_pos + 1;
    }

    const { rows: [app] } = await client.query(
      `INSERT INTO applications (job_id, candidate_email, candidate_name, status, queue_position, promoted_at, ack_deadline)
       VALUES ($1, $2, $3, $4::app_status, $5,
         CASE WHEN $4 = 'ACTIVE' THEN NOW() ELSE NULL END,
         CASE WHEN $4 = 'ACTIVE' THEN NOW() + $6::interval ELSE NULL END
       ) RETURNING *`,
      [jobId, candidateEmail, candidateName, status, nextPosition, job.decay_window]
    );

    await EventLogger.log(client, app.id, jobId, 'APPLIED', { candidate_email: candidateEmail, candidate_name: candidateName });
    await EventLogger.log(client, app.id, jobId, hasSlot ? 'PROMOTED_TO_ACTIVE' : 'MOVED_TO_WAITLIST',
      hasSlot ? { candidate_email: candidateEmail, candidate_name: candidateName }
              : { queue_position: nextPosition, candidate_email: candidateEmail, candidate_name: candidateName }
    );

    return app;
  }

  // -------------------------------------------------------------------------
  // PROMOTION
  // -------------------------------------------------------------------------
  async promoteNext(client, jobId) {
    const { rows } = await client.query(
      `SELECT * FROM applications WHERE job_id = $1 AND status = 'WAITLIST'
       ORDER BY queue_position ASC, waitlist_seq ASC LIMIT 1 FOR UPDATE SKIP LOCKED`,
      [jobId]
    );
    if (!rows.length) return null;

    const next = rows[0];
    const { rows: [job] } = await client.query(`SELECT decay_window FROM jobs WHERE id = $1`, [jobId]);

    await client.query(
      `UPDATE applications SET status = 'ACTIVE', queue_position = NULL, promoted_at = NOW(), ack_deadline = NOW() + $2::interval WHERE id = $1`,
      [next.id, job.decay_window]
    );
    await client.query(
      `UPDATE applications SET queue_position = queue_position - 1 WHERE job_id = $1 AND status = 'WAITLIST' AND queue_position > $2`,
      [jobId, next.queue_position]
    );

    await EventLogger.log(client, next.id, jobId, 'PROMOTED_TO_ACTIVE', {
      from_position: next.queue_position,
      candidate_email: next.candidate_email,
      candidate_name: next.candidate_name,
    });
    return next;
  }

  // -------------------------------------------------------------------------
  // EXIT
  // -------------------------------------------------------------------------
  async exitApplication(client, applicationId, reason) {
    if (!['REJECTED', 'WITHDRAWN'].includes(reason)) {
      const e = new Error(`Invalid exit reason: ${reason}`); e.status = 400; throw e;
    }
    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (!['ACTIVE', 'WAITLIST'].includes(app.status)) {
      const e = new Error(`Cannot exit an application in status ${app.status}`); e.status = 409; throw e;
    }

    const wasActive     = app.status === 'ACTIVE';
    const wasWaitlisted = app.status === 'WAITLIST';

    await client.query(`UPDATE applications SET status = $1 WHERE id = $2`, [reason, applicationId]);

    if (wasWaitlisted) {
      await client.query(
        `UPDATE applications SET queue_position = queue_position - 1 WHERE job_id = $1 AND status = 'WAITLIST' AND queue_position > $2`,
        [app.job_id, app.queue_position]
      );
    }

    await EventLogger.log(client, applicationId, app.job_id, reason, {
      candidate_email: app.candidate_email,
      candidate_name:  app.candidate_name,
    });

    let promoted = null;
    if (wasActive) promoted = await this.promoteNext(client, app.job_id);
    return { exited: app, promoted };
  }

  // -------------------------------------------------------------------------
  // ACKNOWLEDGE
  // -------------------------------------------------------------------------
  async acknowledge(client, applicationId) {
    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (app.status !== 'ACTIVE') {
      const e = new Error(`Application is not ACTIVE (current: ${app.status})`); e.status = 409; throw e;
    }
    if (!app.ack_deadline) {
      const e = new Error('Already acknowledged'); e.status = 409; throw e;
    }

    await client.query(`UPDATE applications SET ack_deadline = NULL WHERE id = $1`, [applicationId]);
    await EventLogger.log(client, applicationId, app.job_id, 'ACKNOWLEDGED', {});
    return app;
  }

  // -------------------------------------------------------------------------
  // DECAY
  // -------------------------------------------------------------------------
  async applyDecay(client, application) {
    const { id, job_id, decay_penalty } = application;
    const { rows: [{ depth }] } = await client.query(
      `SELECT COUNT(*)::int AS depth FROM applications WHERE job_id = $1 AND status = 'WAITLIST'`,
      [job_id]
    );
    const penalisedPosition = depth + DECAY_PENALTY_POSITIONS;

    await client.query(
      `UPDATE applications SET status = 'WAITLIST', queue_position = $2,
         waitlist_seq = nextval('applications_waitlist_seq_seq'),
         promoted_at = NULL, ack_deadline = NULL, decay_penalty = decay_penalty + 1
       WHERE id = $1`,
      [id, penalisedPosition]
    );

    await EventLogger.log(client, id, job_id, 'DECAYED', {
      new_position: penalisedPosition,
      total_penalties: decay_penalty + 1,
      candidate_email: application.candidate_email,
      candidate_name:  application.candidate_name,
    });
    return this.promoteNext(client, job_id);
  }

  // -------------------------------------------------------------------------
  // ADMIN OVERRIDES
  // -------------------------------------------------------------------------

  // BUG FIX: track base_capacity so force-promote doesn't inflate permanently
  async forcePromote(client, applicationId) {
    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (app.status !== 'WAITLIST') {
      const e = new Error(`Can only force-promote WAITLIST applications (current: ${app.status})`); e.status = 409; throw e;
    }

    // Bump capacity temporarily (tracked separately via base_capacity)
    await client.query(`UPDATE jobs SET active_capacity = active_capacity + 1 WHERE id = $1`, [app.job_id]);

    await client.query(
      `UPDATE applications SET queue_position = queue_position - 1 WHERE job_id = $1 AND status = 'WAITLIST' AND queue_position > $2`,
      [app.job_id, app.queue_position]
    );

    const { rows: [job] } = await client.query(`SELECT decay_window FROM jobs WHERE id = $1`, [app.job_id]);
    await client.query(
      `UPDATE applications SET status = 'ACTIVE', queue_position = NULL, promoted_at = NOW(), ack_deadline = NOW() + $2::interval WHERE id = $1`,
      [applicationId, job.decay_window]
    );

    await EventLogger.log(client, applicationId, app.job_id, 'FORCE_PROMOTED', {
      candidate_email: app.candidate_email,
      candidate_name:  app.candidate_name,
    });
    return app;
  }

  async forceReject(client, applicationId) {
    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (['REJECTED', 'WITHDRAWN', 'ACCEPTED'].includes(app.status)) {
      const e = new Error(`Application already in terminal state: ${app.status}`); e.status = 409; throw e;
    }

    await client.query(`UPDATE applications SET status = 'REJECTED' WHERE id = $1`, [applicationId]);

    if (app.status === 'WAITLIST') {
      await client.query(
        `UPDATE applications SET queue_position = queue_position - 1 WHERE job_id = $1 AND status = 'WAITLIST' AND queue_position > $2`,
        [app.job_id, app.queue_position]
      );
    }

    await EventLogger.log(client, applicationId, app.job_id, 'FORCE_REJECTED', {
      candidate_email: app.candidate_email,
      candidate_name:  app.candidate_name,
    });

    let promoted = null;
    if (app.status === 'ACTIVE') promoted = await this.promoteNext(client, app.job_id);
    return { app, promoted };
  }

  async forceAccept(client, applicationId) {
    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (['ACCEPTED', 'REJECTED', 'WITHDRAWN'].includes(app.status)) {
      const e = new Error(`Application already in terminal state: ${app.status}`); e.status = 409; throw e;
    }

    await client.query(
      `UPDATE applications SET status = 'ACCEPTED', stage = 'ACCEPTED' WHERE id = $1`,
      [applicationId]
    );

    await EventLogger.log(client, applicationId, app.job_id, 'FORCE_ACCEPTED', {
      candidate_email: app.candidate_email,
      candidate_name:  app.candidate_name,
    });

    let promoted = null;
    if (app.status === 'ACTIVE') {
      // Restore capacity back to base to fix inflation bug
      await client.query(
        `UPDATE jobs SET active_capacity = GREATEST(base_capacity,
           (SELECT COUNT(*)::int FROM applications WHERE job_id = $1 AND status = 'ACTIVE'))
         WHERE id = $1`,
        [app.job_id]
      );
      promoted = await this.promoteNext(client, app.job_id);
    }
    return { app, promoted };
  }

  async setPriority(client, applicationId) {
    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (app.status !== 'WAITLIST') {
      const e = new Error('Priority can only be set for WAITLIST applications'); e.status = 409; throw e;
    }

    await client.query(
      `UPDATE applications SET queue_position = queue_position + 1 WHERE job_id = $1 AND status = 'WAITLIST' AND queue_position < $2`,
      [app.job_id, app.queue_position]
    );
    await client.query(`UPDATE applications SET queue_position = 1, waitlist_seq = 0 WHERE id = $1`, [applicationId]);
    await EventLogger.log(client, applicationId, app.job_id, 'PRIORITY_SET', {});
    return app;
  }

  // -------------------------------------------------------------------------
  // STAGE UPDATE
  // -------------------------------------------------------------------------
  async updateStage(client, applicationId, stage) {
    const validStages = ['APPLIED', 'PHONE_SCREEN', 'TECHNICAL', 'FINAL_ROUND', 'OFFER', 'ACCEPTED'];
    if (!validStages.includes(stage)) {
      const e = new Error(`Invalid stage: ${stage}`); e.status = 400; throw e;
    }

    const { rows } = await client.query(`SELECT * FROM applications WHERE id = $1 FOR UPDATE`, [applicationId]);
    if (!rows.length) { const e = new Error('Application not found'); e.status = 404; throw e; }
    const app = rows[0];

    if (!['ACTIVE', 'ACCEPTED'].includes(app.status)) {
      const e = new Error('Stage can only be updated for ACTIVE or ACCEPTED applications'); e.status = 409; throw e;
    }

    await client.query(`UPDATE applications SET stage = $1::interview_stage WHERE id = $2`, [stage, applicationId]);
    await EventLogger.log(client, applicationId, app.job_id, 'STAGE_UPDATED', { from: app.stage, to: stage });
    return { ...app, stage };
  }
}

module.exports = new PipelineEngine();
