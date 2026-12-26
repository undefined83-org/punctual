SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- A job that should run on a schedule (SPEC.md).
CREATE TABLE jobs (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  checkin_key   text NOT NULL UNIQUE,
  name          text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 100),
  schedule      jsonb NOT NULL,
  grace_seconds bigint NOT NULL CHECK (grace_seconds BETWEEN 60 AND 604800),
  -- The open slot; null for a new or a paused job.
  next_due_at   timestamptz,
  -- Set by /start, taken by the next check-in.
  started_at    timestamptz,
  paused_at     timestamptz,
  -- The last alert was about a problem that is still open.
  alerting      boolean NOT NULL DEFAULT false,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX jobs_next_due ON jobs (next_due_at) WHERE next_due_at IS NOT NULL;

CREATE TABLE runs (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  job_id      uuid NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  outcome     text NOT NULL CHECK (outcome IN ('ok', 'late', 'missed', 'failed', 'unknown')),
  due_at      timestamptz,
  started_at  timestamptz,
  finished_at timestamptz,
  exit_code   smallint,
  -- The moment the run stands at on the time line and in its day.
  at          timestamptz NOT NULL GENERATED ALWAYS AS (coalesce(due_at, finished_at)) STORED,
  CHECK (finished_at IS NOT NULL OR outcome IN ('missed', 'unknown'))
);
-- One run per slot.
CREATE UNIQUE INDEX runs_slot ON runs (job_id, due_at) WHERE due_at IS NOT NULL;
-- The newest run and the pages of the list go by id; the time line and the days go by time.
CREATE INDEX runs_job_id ON runs (job_id, id DESC);
CREATE INDEX runs_job_at ON runs (job_id, at DESC);
CREATE INDEX runs_at ON runs (at);

-- One row: when the deadline pass last ran, and our own last outage. A slot that was due
-- in the outage can expire in a later pass, so the outage is kept.
CREATE TABLE heartbeat (
  one       boolean PRIMARY KEY DEFAULT true CHECK (one),
  at        timestamptz NOT NULL,
  down_from timestamptz,
  down_to   timestamptz
);

-- Alerts already delivered, so a retried send never rings twice.
CREATE TABLE alerts_sent (
  id      uuid PRIMARY KEY,
  sent_at timestamptz NOT NULL DEFAULT now()
);

-- Browser sign-in (@punctual/auth): revocable sessions and single-use states.
CREATE TABLE auth_session (
  id           text PRIMARY KEY,
  subject      text NOT NULL,
  created_at   timestamptz NOT NULL,
  last_seen_at timestamptz NOT NULL,
  revoked_at   timestamptz
);
CREATE INDEX auth_session_created_idx ON auth_session (created_at);
CREATE TABLE auth_login_state (
  state_hash text PRIMARY KEY,
  expires_at timestamptz NOT NULL
);
CREATE INDEX auth_login_state_expiry_idx ON auth_login_state (expires_at);
