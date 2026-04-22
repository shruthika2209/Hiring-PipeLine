-- Hiring Pipeline Schema v3
-- PostgreSQL 14+

CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ---------------------------------------------------------------------------
-- ENUMS
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE app_status AS ENUM (
    'ACTIVE', 'WAITLIST', 'REJECTED', 'WITHDRAWN', 'DECAYED', 'ACCEPTED'
  );
EXCEPTION WHEN duplicate_object THEN
  BEGIN
    ALTER TYPE app_status ADD VALUE IF NOT EXISTS 'ACCEPTED';
  EXCEPTION WHEN others THEN NULL;
  END;
END $$;

DO $$ BEGIN
  CREATE TYPE job_status AS ENUM ('OPEN', 'PAUSED', 'CLOSED');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('ADMIN', 'RECRUITER', 'VIEWER', 'APPLICANT');
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

DO $$ BEGIN
  CREATE TYPE interview_stage AS ENUM (
    'APPLIED', 'PHONE_SCREEN', 'TECHNICAL', 'FINAL_ROUND', 'OFFER', 'ACCEPTED'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;

-- ---------------------------------------------------------------------------
-- Organisations
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS organisations (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  name       TEXT        NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Users (RBAC)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS users (
  id            UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id        UUID        REFERENCES organisations(id) ON DELETE CASCADE,
  email         TEXT        NOT NULL UNIQUE,
  password_hash TEXT        NOT NULL,
  name          TEXT        NOT NULL,
  role          user_role   NOT NULL DEFAULT 'RECRUITER',
  created_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_users_email ON users(email);

-- ---------------------------------------------------------------------------
-- Jobs
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS jobs (
  id               UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  org_id           UUID        REFERENCES organisations(id) ON DELETE CASCADE,
  title            TEXT        NOT NULL,
  description      TEXT,
  active_capacity  INT         NOT NULL CHECK (active_capacity > 0),
  base_capacity    INT         NOT NULL DEFAULT 1,
  decay_window     INTERVAL    NOT NULL DEFAULT '48 hours',
  status           job_status  NOT NULL DEFAULT 'OPEN',
  created_by       UUID        REFERENCES users(id) ON DELETE SET NULL,
  created_at       TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  closed_at        TIMESTAMPTZ
);
CREATE INDEX IF NOT EXISTS idx_jobs_status ON jobs(status);

-- ---------------------------------------------------------------------------
-- Applications
-- ---------------------------------------------------------------------------
CREATE SEQUENCE IF NOT EXISTS applications_waitlist_seq_seq START 1;

CREATE TABLE IF NOT EXISTS applications (
  id               UUID             PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id           UUID             NOT NULL REFERENCES jobs(id) ON DELETE CASCADE,
  candidate_email  TEXT             NOT NULL,
  candidate_name   TEXT             NOT NULL,
  resume_url       TEXT,
  status           app_status       NOT NULL DEFAULT 'WAITLIST',
  stage            interview_stage  NOT NULL DEFAULT 'APPLIED',
  queue_position   INT,
  waitlist_seq     BIGINT           NOT NULL DEFAULT nextval('applications_waitlist_seq_seq'),
  promoted_at      TIMESTAMPTZ,
  ack_deadline     TIMESTAMPTZ,
  decay_penalty    INT              NOT NULL DEFAULT 0,
  applied_at       TIMESTAMPTZ      NOT NULL DEFAULT NOW(),
  CONSTRAINT uq_job_candidate UNIQUE (job_id, candidate_email)
);
CREATE INDEX IF NOT EXISTS idx_app_job_status    ON applications(job_id, status);
CREATE INDEX IF NOT EXISTS idx_app_waitlist_fifo ON applications(job_id, queue_position, waitlist_seq) WHERE status = 'WAITLIST';
CREATE INDEX IF NOT EXISTS idx_app_ack_deadline  ON applications(ack_deadline) WHERE status = 'ACTIVE' AND ack_deadline IS NOT NULL;

-- ---------------------------------------------------------------------------
-- Candidate Notes
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS candidate_notes (
  id             UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  application_id UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  author_name    TEXT        NOT NULL DEFAULT 'Admin',
  note_text      TEXT        NOT NULL,
  created_at     TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_notes_app ON candidate_notes(application_id, created_at);

-- ---------------------------------------------------------------------------
-- Webhooks
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhooks (
  id         UUID        PRIMARY KEY DEFAULT gen_random_uuid(),
  job_id     UUID        REFERENCES jobs(id) ON DELETE CASCADE,
  url        TEXT        NOT NULL,
  events     TEXT[]      NOT NULL DEFAULT '{}',
  secret     TEXT,
  active     BOOLEAN     NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_webhooks_job ON webhooks(job_id) WHERE active = TRUE;

-- ---------------------------------------------------------------------------
-- Webhook Delivery Log
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS webhook_deliveries (
  id           BIGSERIAL   PRIMARY KEY,
  webhook_id   UUID        NOT NULL REFERENCES webhooks(id) ON DELETE CASCADE,
  event_type   TEXT        NOT NULL,
  payload      JSONB       NOT NULL,
  status_code  INT,
  success      BOOLEAN     NOT NULL DEFAULT FALSE,
  attempts     INT         NOT NULL DEFAULT 0,
  last_attempt TIMESTAMPTZ,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ---------------------------------------------------------------------------
-- Event Logs (append-only)
-- ---------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS event_logs (
  id             BIGSERIAL   PRIMARY KEY,
  application_id UUID        NOT NULL REFERENCES applications(id) ON DELETE CASCADE,
  job_id         UUID        NOT NULL,
  event_type     TEXT        NOT NULL,
  metadata       JSONB       NOT NULL DEFAULT '{}',
  occurred_at    TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_events_app ON event_logs(application_id, occurred_at);
CREATE INDEX IF NOT EXISTS idx_events_job ON event_logs(job_id, occurred_at);
