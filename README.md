# HirePipeline v3

A full-stack hiring pipeline management system with queue mechanics, decay penalties, role-based access control, and a dedicated applicant portal. Built as a hackathon project demonstrating real-world backend engineering patterns.

---

## Table of Contents

- [Overview](#overview)
- [Features](#features)
- [Tech Stack](#tech-stack)
- [Architecture](#architecture)
- [Database Schema](#database-schema)
- [Role System](#role-system)
- [Pipeline Engine](#pipeline-engine)
- [Decay Mechanics](#decay-mechanics)
- [Getting Started](#getting-started)
- [API Reference](#api-reference)
- [Environment Variables](#environment-variables)
- [Architectural Decisions & Tradeoffs](#architectural-decisions--tradeoffs)
- [What I'd Change With More Time](#what-id-change-with-more-time)

---

## Overview

HirePipeline solves a real problem in high-volume hiring: managing a fair, transparent queue of applicants when active interview slots are limited. Instead of a flat list, every job has a configurable **active capacity** and an **automatic waitlist**. Candidates are promoted, decayed, force-managed, and tracked through interview stages — all in real time.

```
Applicant applies → ACTIVE slot? → Yes → ACTIVE (must acknowledge)
                                 → No  → WAITLIST (queue position assigned)

ACTIVE candidate misses deadline → DECAYED → sent to back of waitlist
ACTIVE candidate withdraws/rejected → next WAITLIST candidate auto-promoted
```

---

## Features

### Core Pipeline
- **Active/Waitlist queue** — configurable active capacity per job
- **Decay mechanics** — candidates who do not acknowledge their slot are penalised and re-queued
- **Auto-promotion** — when an active slot opens, the next waitlist candidate is promoted immediately
- **FIFO ordering** — waitlist uses `queue_position` + `waitlist_seq` to guarantee fairness
- **Interview stages** — APPLIED → PHONE_SCREEN → TECHNICAL → FINAL_ROUND → OFFER → ACCEPTED

### Auth & Roles
- JWT-based authentication (8h expiry)
- Four roles: **ADMIN**, **RECRUITER**, **VIEWER**, **APPLICANT**
- Route-level role enforcement via middleware

### Admin Controls
- Force-promote, force-accept, force-reject candidates
- Set priority (jump a waitlist candidate to position #1)
- Pause / reopen / close jobs
- Bulk import candidates via CSV-style input
- Per-candidate recruiter notes
- Job analytics (total, active, waitlisted, accepted, avg wait time, dropoff rate)

### Applicant Portal
- Separate UI for applicants after login
- Browse open jobs with live slot availability
- Apply with name + email (pre-filled from account)
- Track application status with full event history
- Acknowledge active slot or withdraw

### Infrastructure
- Zod validation on all endpoints
- Serializable transactions with retry on conflict (PostgreSQL error 40001)
- SKIP LOCKED for concurrent decay-check safety
- Rate limiting on public endpoints
- CORS restricted to configured origins
- Append-only event log for full audit trail
- Webhook delivery system for external integrations
- Request IDs on every log line for traceability

---

## Tech Stack

| Layer | Technology |
|-------|-----------|
| Frontend | React 18, vanilla CSS-in-JS |
| Backend | Node.js, Express |
| Database | PostgreSQL 14+ |
| Auth | JWT (jsonwebtoken), bcryptjs |
| Validation | Zod |
| DB Client | Raw pg pool queries |
| Dev server | nodemon |

---

## Architecture

```
hiring-pipeline-v3/
├── client/                  # React frontend (port 3000)
│   └── src/
│       ├── App.js           # Role-based routing (APPLICANT → portal, others → dashboard)
│       ├── AuthContext.js   # JWT token management + session restore
│       ├── api.js           # Fetch wrapper with auth headers
│       └── pages/
│           ├── LoginPage.jsx        # Unified login/register with role picker cards
│           ├── Dashboard.jsx        # Admin/Recruiter/Viewer pipeline view
│           ├── ApplicantPortal.jsx  # Applicant job board + tracker
│           ├── ApplyPage.jsx        # Public apply form
│           └── ApplicantView.jsx    # Application tracker
│
├── server/                  # Express backend (port 4000)
│   └── src/
│       ├── app.js           # Express setup, CORS, routes, error handler
│       ├── config/
│       │   └── db.js        # pg Pool + withTransaction() helper
│       ├── engine/
│       │   ├── PipelineEngine.js   # Core queue logic (apply, promote, decay, exit)
│       │   ├── DecayChecker.js     # Scans and applies expired acknowledgement deadlines
│       │   └── EventLogger.js      # Append-only audit log writer
│       ├── controllers/            # Route handlers (thin layer over engine)
│       ├── middleware/
│       │   ├── auth.js             # JWT verify + role enforcement
│       │   ├── validate.js         # Zod schema middleware factory
│       │   ├── rateLimiter.js      # In-memory rate limiting
│       │   └── duplicateGuard.js   # 409 guard for duplicate applications
│       └── routes/                 # Express routers
│
└── db/
    ├── schema.sql               # Full PostgreSQL schema (idempotent with IF NOT EXISTS)
    └── add_applicant_role.sql   # Migration: adds APPLICANT enum value to existing DBs
```

### Request Flow

```
Browser → React (port 3000)
            ↓ fetch() with Bearer token
         Express (port 4000)
            ↓ CORS → rate limiter → JWT auth → Zod validation
         Controller
            ↓ withTransaction()
         PipelineEngine  (SERIALIZABLE isolation, auto-retry on 40001)
            ↓ pg parameterized queries
         PostgreSQL
            ↓ result + EventLogger (append audit log)
         JSON response → React state update
```

---

## Database Schema

### Key Tables

**`jobs`** — a posted position with capacity and decay configuration
```
id, org_id, title, description,
active_capacity   -- max simultaneous active candidates
base_capacity     -- original capacity (prevents inflation from force-promote)
decay_window      -- interval before unacknowledged active slot decays
status            -- OPEN | PAUSED | CLOSED
```

**`applications`** — one row per candidate per job
```
id, job_id, candidate_email, candidate_name,
status            -- ACTIVE | WAITLIST | REJECTED | WITHDRAWN | DECAYED | ACCEPTED
stage             -- interview stage (APPLIED through ACCEPTED)
queue_position    -- NULL if ACTIVE, integer position if WAITLIST
waitlist_seq      -- global sequence for FIFO tiebreaking
promoted_at       -- timestamp when moved to ACTIVE
ack_deadline      -- NULL once acknowledged; deadline while pending acknowledgement
decay_penalty     -- count of times decayed (shown to recruiters)
```

**`event_logs`** — append-only audit trail, never updated or deleted
```
application_id, job_id, event_type, metadata (JSONB), occurred_at
```

### Key Indexes
- `idx_app_waitlist_fifo` — partial index on `(job_id, queue_position, waitlist_seq) WHERE status = 'WAITLIST'` for fast next-candidate lookup
- `idx_app_ack_deadline` — partial index on active applications with pending deadlines for efficient decay scanning

---

## Role System

| Role | What They Can Do |
|------|-----------------|
| **APPLICANT** | Browse jobs, apply, track own application, acknowledge slot, withdraw |
| **VIEWER** | Read pipeline and analytics for all jobs (read-only) |
| **RECRUITER** | VIEWER + create jobs, bulk import, add notes, update stages, accept/reject |
| **ADMIN** | RECRUITER + force-promote, pause/close jobs, manage webhooks |

All roles register and log in through the same page at `localhost:3000`. After authentication, the frontend routes based on `user.role` — applicants land on the job portal, everyone else lands on the dashboard.

---

## Pipeline Engine

`PipelineEngine.js` is the core of the system — a stateless class whose methods are always called inside a `withTransaction()` block. Every state transition is atomic and isolated at the `SERIALIZABLE` level.

### Key Methods

**`applyForJob`** — Locks the job row, counts active candidates, places the applicant into an active slot or the waitlist. Both paths emit events atomically in the same transaction.

**`promoteNext`** — Uses `SKIP LOCKED` to safely find the next waitlist candidate under concurrency. Promotes them to ACTIVE, sets `ack_deadline`, and decrements all other waitlist positions.

**`applyDecay`** — Moves an unacknowledged ACTIVE candidate to the back of the waitlist with a 3-position penalty, increments their `decay_penalty` counter, then calls `promoteNext` to fill the vacated slot.

**`exitApplication`** — Handles withdrawal or rejection. If the candidate was ACTIVE, triggers `promoteNext`. If WAITLIST, compacts the queue by decrementing positions.

---

## Decay Mechanics

The decay system prevents candidates from holding active slots without engaging.

1. When promoted to ACTIVE, every candidate gets `ack_deadline = NOW() + job.decay_window`
2. The candidate must call `POST /applications/:id/acknowledge` before the deadline
3. On any status check, the server runs `checkDecaysForJob()` which scans for expired deadlines
4. Decayed candidates move to `queue_position = waitlist_depth + 3` (back of queue with penalty)
5. The vacated slot is immediately filled via `promoteNext`

> **Note:** Decay is currently triggered lazily on status fetch rather than by a background cron. See [tradeoffs](#architectural-decisions--tradeoffs) for discussion.

---

## Getting Started

### Prerequisites
- Node.js 18+
- PostgreSQL 14+

### 1. Database setup

```bash
psql -U postgres -c "CREATE DATABASE hiring_pipeline;"
psql -U postgres -c "CREATE USER orgna WITH PASSWORD 'password123';"
psql -U postgres -c "GRANT ALL PRIVILEGES ON DATABASE hiring_pipeline TO orgna;"

# Apply schema (safe to re-run, uses IF NOT EXISTS)
psql -U orgna -d hiring_pipeline -f db/schema.sql

# If upgrading an existing database without the APPLICANT role
psql -U orgna -d hiring_pipeline -f db/add_applicant_role.sql
```

### 2. Configure environment

```bash
cd server
cp .env.example .env
# Edit .env — set DB credentials, JWT_SECRET, ALLOWED_ORIGINS
```

### 3. Start the server

```bash
cd server && npm install && npm run dev
# Server runs on http://localhost:4000
```

### 4. Start the client

```bash
cd client && npm install && npm start
# Client runs on http://localhost:3000
```

### 5. Create your first admin account

Go to `http://localhost:3000` → Register → select **Admin** → fill in details.

### 6. Applicant flow

Go to `http://localhost:3000` → Register → select **Job Applicant** → after login, the job board loads automatically.

---

## API Reference

### Auth (public)
| Method | Path | Description |
|--------|------|-------------|
| POST | `/auth/register` | Register with role: ADMIN, RECRUITER, VIEWER, or APPLICANT |
| POST | `/auth/login` | Login, returns JWT token |
| GET | `/auth/me` | Get current authenticated user |

### Jobs
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/jobs` | Public | List all jobs (paginated) |
| GET | `/jobs/:id` | Public | Get single job |
| POST | `/jobs` | RECRUITER+ | Create a job |
| POST | `/jobs/:id/apply` | Public | Submit an application |
| GET | `/jobs/:id/pipeline` | RECRUITER+ | View active + waitlist candidates |
| GET | `/jobs/:id/analytics` | VIEWER+ | Stats, stage breakdown, dropoff rate |

### Applications
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| GET | `/applications/:id/status` | Public | Get status (also triggers decay check) |
| GET | `/applications/:id/events` | Public | Full event history for this application |
| POST | `/applications/:id/acknowledge` | Public | Acknowledge an active slot |
| POST | `/applications/:id/exit` | Public | Withdraw from pipeline |

### Admin
| Method | Path | Auth | Description |
|--------|------|------|-------------|
| POST | `/admin/applications/:id/force-promote` | ADMIN | Force waitlist → active |
| POST | `/admin/applications/:id/force-accept` | RECRUITER+ | Accept a candidate |
| POST | `/admin/applications/:id/force-reject` | RECRUITER+ | Reject a candidate |
| POST | `/admin/applications/:id/priority` | RECRUITER+ | Move candidate to front of waitlist |
| PATCH | `/admin/applications/:id/stage` | RECRUITER+ | Update interview stage |
| POST | `/admin/applications/:id/notes` | RECRUITER+ | Add a recruiter note |
| GET | `/admin/applications/:id/notes` | RECRUITER+ | Get all recruiter notes |
| POST | `/admin/jobs/:id/bulk-import` | RECRUITER+ | Bulk import candidates |
| PATCH | `/admin/jobs/:id/status` | ADMIN | Open, pause, or close a job |
| POST | `/admin/jobs/:id/webhooks` | ADMIN | Register a webhook endpoint |
| GET | `/admin/jobs/:id/webhooks` | ADMIN | List webhooks for a job |
| DELETE | `/admin/webhooks/:id` | ADMIN | Delete a webhook |

---

## Environment Variables

```env
# PostgreSQL connection
DB_HOST=localhost
DB_PORT=5432
DB_NAME=hiring_pipeline
DB_USER=orgna
DB_PASSWORD=password123

# Optional: full connection string (overrides individual vars above)
# DATABASE_URL=postgres://user:password@localhost:5432/hiring_pipeline

# Auth
JWT_SECRET=change-this-in-production
JWT_EXPIRES_IN=8h

# CORS — comma-separated list of allowed frontend origins
ALLOWED_ORIGINS=http://localhost:3000

# Server
PORT=4000
```

---

## Architectural Decisions & Tradeoffs

### 1. PostgreSQL row locking instead of a message queue

**Decision:** The pipeline engine runs entirely inside PostgreSQL using `SELECT ... FOR UPDATE` and `SKIP LOCKED` rather than a dedicated message broker like RabbitMQ or SQS.

**Why:** A message queue would add significant operational overhead — a separate service to run, monitor, and deploy. For a hackathon, PostgreSQL's native locking primitives give the same concurrent-safe promotion guarantees without extra infrastructure. `SKIP LOCKED` is specifically designed for queue-like workloads.

**Tradeoff:** This approach doesn't scale horizontally past what a single Postgres instance can handle. At very high throughput, contention on the locked job row becomes a bottleneck. A message queue would decouple producers and consumers and scale independently.

---

### 2. Serializable isolation on all transactions

**Decision:** `withTransaction()` always uses `ISOLATION LEVEL SERIALIZABLE` with automatic retry (up to 3 attempts with random backoff) on serialization failures (error code `40001`).

**Why:** The queue logic has a classic read-modify-write pattern: check `active_count < active_capacity`, then insert. Without serializable isolation this is vulnerable to race conditions — two concurrent applications could both read the same count and both believe a slot exists. Serializable isolation catches this at the database level without requiring explicit locking on every intermediary read.

**Tradeoff:** Serializable transactions carry higher overhead than `READ COMMITTED`. The retry loop handles most conflicts gracefully, but under sustained concurrent load the retry rate increases. A more targeted approach would be `SELECT ... FOR UPDATE` only on the job row (already done), combined with `READ COMMITTED` everywhere else.

---

### 3. Lazy decay checking vs. a background cron job

**Decision:** Decay is applied lazily — triggered when a candidate or recruiter calls `GET /applications/:id/status` — rather than by a scheduled background process.

**Why:** A background worker requires a separate process, a scheduler (node-cron, BullMQ, or a system cron), and careful handling of concurrent runs. Avoiding it simplified the initial deployment significantly.

**Tradeoff:** If nobody checks a decayed candidate's status, their slot stays blocked and the next waitlist candidate waits longer than necessary. This undermines the fairness guarantee the decay system is supposed to provide. In production this would need to be a scheduled job running every 2–5 minutes.

---

### 4. Single React app with role-based routing

**Decision:** One React app at `localhost:3000` serves both the admin dashboard and the applicant portal. After login, the root component branches on `user.role`.

**Why:** Single build pipeline, single deployment, shared auth context and API utilities. For a hackathon, splitting into two separately deployed apps adds CI/CD complexity that isn't justified.

**Tradeoff:** The applicant's browser downloads the full bundle including dashboard code they will never use. Code splitting with React lazy loading, or a full micro-frontend split, would address this for production.

---

### 5. JWT in localStorage over httpOnly cookies

**Decision:** The JWT is stored in `localStorage` and sent as a `Bearer` header on every request.

**Why:** Simpler to implement than cookie-based auth — no need to configure `SameSite`, `Secure`, CSRF tokens, or handle preflight requests differently. Stateless tokens also mean no session store is needed.

**Tradeoff:** `localStorage` is accessible to JavaScript, which makes the token vulnerable to XSS attacks. In production, `httpOnly` cookies (inaccessible to JavaScript) are the safer choice. Additionally, JWTs cannot be revoked before expiry without a server-side blocklist — a compromised token stays valid for up to 8 hours.

---

### 6. Raw SQL over an ORM

**Decision:** All database queries are written using the `pg` library with parameterized queries. No ORM is used.

**Why:** The queue logic depends on precise SQL — `FOR UPDATE SKIP LOCKED`, partial indexes, `COALESCE`, `nextval()`, conditional `CASE` expressions in inserts, and interval arithmetic. ORMs abstract these away in ways that are hard to predict or override cleanly. Raw SQL gives full control and makes the locking strategy explicit and auditable.

**Tradeoff:** More verbose, and schema changes require manually written migration SQL. An ORM like Prisma would provide a migration history, type-safe queries, and significantly less boilerplate for simple CRUD operations.

---

### 7. Organisations table is scaffolded but not enforced

**Decision:** The schema includes `organisations` with `org_id` foreign keys on `users` and `jobs`, but no org-scoping is applied in queries.

**Why:** Multi-tenancy was planned but deferred — implementing full org isolation (every query filtered by `org_id`, org-scoped admin permissions) would have taken significant time and was not required to demonstrate the core pipeline mechanics.

**Tradeoff:** Any ADMIN user can currently see and manage all jobs across all organisations. This is a significant security gap for a real SaaS deployment.

---

## What I'd Change With More Time

### High Priority

**Background decay worker**
Replace lazy decay with a scheduled job (node-cron or BullMQ) running every 2–5 minutes. This ensures slots are freed promptly when candidates miss deadlines, regardless of whether anyone queries their status. Without this, the fairness guarantee of the decay system is only partially enforced.

**Email notifications**
The `.env.example` includes SMTP config but it is not wired up in the codebase. Candidates should receive emails at key moments: application received, promoted to active, decay warning (e.g. 24 hours before deadline), accepted, and rejected. A transactional email provider (Resend, SendGrid, or Postmark) with Nodemailer would be the right approach.

**Secure token storage**
Move JWT from `localStorage` to `httpOnly` cookies. Add a silent refresh endpoint so sessions extend automatically without re-login. This eliminates the XSS token theft vector.

**Organisation isolation**
Enforce `org_id` filtering on every query so tenants are properly isolated. Add an organisation creation and invitation flow. This turns the product from a single-tenant tool into an actual multi-tenant SaaS.

**Real-time updates with WebSockets**
Replace the 10-second polling interval with a WebSocket connection (Socket.io or native ws). Recruiters would see promotions, new applications, and stage updates the moment they happen. This also eliminates the wasted requests from polling when nothing has changed.

### Medium Priority

**Proper migration system**
Replace the idempotent `schema.sql` with a versioned migration tool (node-pg-migrate, Flyway, or Prisma Migrate). This gives a tracked history of schema changes and makes collaborative development and production deployments much safer.

**Test coverage**
The `tests/engine.test.js` file exists but covers only basic scenarios. I would add concurrency tests (multiple simultaneous applications hitting capacity edge cases), decay boundary tests (exactly at deadline, just past, and well past), full HTTP integration tests per role, and React component tests with Testing Library.

**Resume uploads**
The `applications` table has a `resume_url` column that is never populated. Integrating object storage (AWS S3 or Cloudflare R2) for resume PDF uploads — with signed URLs for recruiter access — would make this a realistic hiring tool rather than a demo.

**Audit log UI for recruiters**
Event logs are stored but only visible to candidates in the tracker. A filterable, paginated activity feed per job — showing all events across all candidates — would give recruiters full visibility without needing database access.

**Code splitting**
Separate the applicant portal and admin dashboard using React lazy loading (`React.lazy` + `Suspense`) or route-based splitting. Applicants currently download the entire dashboard bundle even though they never see it.

### Nice to Have

- **Dark/light theme toggle** — currently hardcoded dark throughout
- **Keyboard navigation and ARIA labels** — pipeline cards are not keyboard accessible
- **CSV export** — download all applicants for a job as a spreadsheet
- **Calendly/Cal.com integration** — embed scheduling links when advancing to PHONE_SCREEN or TECHNICAL stage
- **Pre-built Slack webhook templates** — common notification patterns (new application, candidate accepted) without custom webhook setup
- **Redis-backed rate limiter** — current in-memory limiter resets on server restart and doesn't work across multiple server instances

---

## Known Limitations

- Decay is lazy — triggered on status fetch, not on a schedule
- No email notifications despite SMTP config being present in `.env.example`
- Organisation isolation is scaffolded in the schema but not enforced in queries
- JWT stored in `localStorage` (XSS risk — use httpOnly cookies in production)
- In-memory rate limiter resets on server restart and does not work in multi-instance deployments
- `resume_url` column exists in the schema but file upload is not implemented

---

