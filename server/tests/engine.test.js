/**
 * Integration tests for PipelineEngine v3
 * Run: node tests/engine.test.js
 */
'use strict';

require('dotenv').config({ path: require('path').resolve(__dirname, '../.env') });

const { pool, withTransaction } = require('../src/config/db');
const engine                    = require('../src/engine/PipelineEngine');
const { checkDecaysForJob }     = require('../src/engine/DecayChecker');

let testJobId;
let passed = 0;
let failed = 0;

async function assert(label, fn) {
  try { await fn(); console.log(`  ✅  ${label}`); passed++; }
  catch (e) { console.error(`  ❌  ${label}\n     ${e.message}`); failed++; }
}
function eq(a, b) { if (a !== b) throw new Error(`Expected ${JSON.stringify(b)}, got ${JSON.stringify(a)}`); }

async function createTestJob(capacity = 2, decayHours = 0.001) {
  const { rows: [job] } = await pool.query(
    `INSERT INTO jobs (title, active_capacity, base_capacity, decay_window)
     VALUES ($1, $2, $2, make_interval(hours => $3)) RETURNING *`,
    [`Test Job ${Date.now()}`, capacity, decayHours]
  );
  return job;
}

async function cleanup() {
  if (testJobId) {
    await pool.query(`DELETE FROM applications WHERE job_id = $1`, [testJobId]);
    await pool.query(`DELETE FROM jobs WHERE id = $1`,             [testJobId]);
    testJobId = null;
  }
}

async function runTests() {
  console.log('\n=== Pipeline Engine Tests v3 ===\n');

  // 1. Admits when slot available
  await assert('admits applicant when slot available', async () => {
    const job = await createTestJob(2); testJobId = job.id;
    const app = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'Alice'));
    eq(app.status, 'ACTIVE');
    eq(app.queue_position, null);
    await cleanup();
  });

  // 2. Waitlists when at capacity
  await assert('waitlists applicant when at capacity', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'Alice'));
    const b = await withTransaction(c => engine.applyForJob(c, job.id, 'b@test.com', 'Bob'));
    eq(b.status, 'WAITLIST');
    eq(b.queue_position, 1);
    await cleanup();
  });

  // 3. Concurrent last slot
  await assert('only one concurrent applicant gets the last slot', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const [a, b] = await Promise.all([
      withTransaction(c => engine.applyForJob(c, job.id, 'c1@test.com', 'C1')),
      withTransaction(c => engine.applyForJob(c, job.id, 'c2@test.com', 'C2')),
    ]);
    const statuses = [a.status, b.status].sort();
    eq(statuses[0], 'ACTIVE'); eq(statuses[1], 'WAITLIST');
    await cleanup();
  });

  // 4. Promotion on reject
  await assert('promotes next waitlisted when active is rejected', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const active  = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'Alice'));
    const waiting = await withTransaction(c => engine.applyForJob(c, job.id, 'b@test.com', 'Bob'));
    eq(active.status, 'ACTIVE'); eq(waiting.status, 'WAITLIST');
    await withTransaction(c => engine.exitApplication(c, active.id, 'REJECTED'));
    const { rows: [promoted] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [waiting.id]);
    eq(promoted.status, 'ACTIVE');
    await cleanup();
  });

  // 5. Queue positions decrement
  await assert('waitlist positions decrement after promotion', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const a = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A'));
    await withTransaction(c => engine.applyForJob(c, job.id, 'b@test.com', 'B'));
    const c_ = await withTransaction(c => engine.applyForJob(c, job.id, 'c@test.com', 'C'));
    eq(c_.queue_position, 2);
    await withTransaction(c => engine.exitApplication(c, a.id, 'REJECTED'));
    const { rows: [cFresh] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [c_.id]);
    eq(cFresh.queue_position, 1);
    await cleanup();
  });

  // 6. Decay
  await assert('decay pushes applicant back to waitlist with penalty', async () => {
    const job = await createTestJob(1, 0.0001); testJobId = job.id;
    const a = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A'));
    await withTransaction(c => engine.applyForJob(c, job.id, 'b@test.com', 'B'));
    await pool.query(`UPDATE applications SET ack_deadline = NOW() - interval '1 second' WHERE id = $1`, [a.id]);
    await withTransaction(c => checkDecaysForJob(c, job.id));
    const { rows: [decayed] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [a.id]);
    eq(decayed.status, 'WAITLIST');
    if (decayed.decay_penalty < 1) throw new Error('decay_penalty not incremented');
    await cleanup();
  });

  // 7. Duplicate rejection
  await assert('rejects duplicate application', async () => {
    const job = await createTestJob(2); testJobId = job.id;
    await withTransaction(c => engine.applyForJob(c, job.id, 'dup@test.com', 'Dup'));
    let threw = false;
    try { await withTransaction(c => engine.applyForJob(c, job.id, 'dup@test.com', 'Dup')); }
    catch (e) { threw = true; if (e.code !== '23505') throw new Error(`Expected 23505, got: ${e.code}`); }
    if (!threw) throw new Error('Should have thrown on duplicate');
    await cleanup();
  });

  // 8. Acknowledge clears deadline
  await assert('acknowledge clears ack_deadline', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const a = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A'));
    if (!a.ack_deadline) throw new Error('Expected ack_deadline to be set');
    await withTransaction(c => engine.acknowledge(c, a.id));
    const { rows: [fresh] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [a.id]);
    if (fresh.ack_deadline !== null) throw new Error('Expected ack_deadline to be NULL');
    await cleanup();
  });

  // 9. BUG FIX: Force accept works + promotes next
  await assert('forceAccept sets ACCEPTED status and promotes next', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const a = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A'));
    const b = await withTransaction(c => engine.applyForJob(c, job.id, 'b@test.com', 'B'));
    eq(a.status, 'ACTIVE'); eq(b.status, 'WAITLIST');
    await withTransaction(c => engine.forceAccept(c, a.id));
    const { rows: [accepted] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [a.id]);
    eq(accepted.status, 'ACCEPTED');
    const { rows: [promoted] } = await pool.query(`SELECT * FROM applications WHERE id = $1`, [b.id]);
    eq(promoted.status, 'ACTIVE');
    await cleanup();
  });

  // 10. Job blocked when PAUSED
  await assert('blocks applications on PAUSED job', async () => {
    const job = await createTestJob(2); testJobId = job.id;
    await pool.query(`UPDATE jobs SET status = 'PAUSED' WHERE id = $1`, [job.id]);
    let threw = false;
    try { await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A')); }
    catch (e) { threw = true; if (e.status !== 409) throw new Error(`Expected 409, got ${e.status}`); }
    if (!threw) throw new Error('Should have blocked application on paused job');
    await cleanup();
  });

  // 11. Stage update
  await assert('updateStage changes interview stage', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const a = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A'));
    await withTransaction(c => engine.updateStage(c, a.id, 'PHONE_SCREEN'));
    const { rows: [fresh] } = await pool.query(`SELECT stage FROM applications WHERE id = $1`, [a.id]);
    eq(fresh.stage, 'PHONE_SCREEN');
    await cleanup();
  });

  // 12. Priority moves to front of queue
  await assert('setPriority moves candidate to front of waitlist', async () => {
    const job = await createTestJob(1); testJobId = job.id;
    const a = await withTransaction(c => engine.applyForJob(c, job.id, 'a@test.com', 'A'));
    await withTransaction(c => engine.applyForJob(c, job.id, 'b@test.com', 'B')); // pos 1
    const c_ = await withTransaction(c => engine.applyForJob(c, job.id, 'c@test.com', 'C')); // pos 2
    eq(c_.queue_position, 2);
    // Get b's id
    const { rows: [bRow] } = await pool.query(`SELECT id FROM applications WHERE candidate_email = 'b@test.com' AND job_id = $1`, [job.id]);
    await withTransaction(cl => engine.setPriority(cl, c_.id));
    const { rows: [cFresh] } = await pool.query(`SELECT queue_position FROM applications WHERE id = $1`, [c_.id]);
    eq(cFresh.queue_position, 1);
    await cleanup();
  });

  console.log(`\n${passed + failed} tests — ${passed} passed, ${failed} failed\n`);
  await pool.end();
  process.exit(failed > 0 ? 1 : 0);
}

runTests().catch(e => { console.error(e); process.exit(1); });
