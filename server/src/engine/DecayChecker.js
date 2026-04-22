'use strict';

const engine = require('./PipelineEngine');

async function checkDecaysForJob(client, jobId) {
  const { rows: expired } = await client.query(
    `SELECT * FROM applications
     WHERE job_id = $1 AND status = 'ACTIVE' AND ack_deadline IS NOT NULL AND ack_deadline < NOW()
     FOR UPDATE SKIP LOCKED`,
    [jobId]
  );
  for (const app of expired) await engine.applyDecay(client, app);
  return expired.length;
}

async function checkAllDecays(client) {
  const { rows: expired } = await client.query(
    `SELECT * FROM applications
     WHERE status = 'ACTIVE' AND ack_deadline IS NOT NULL AND ack_deadline < NOW()
     ORDER BY ack_deadline ASC FOR UPDATE SKIP LOCKED`
  );
  for (const app of expired) await engine.applyDecay(client, app);
  return expired.length;
}

module.exports = { checkDecaysForJob, checkAllDecays };
