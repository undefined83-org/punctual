SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- What a job printed, as sent with its check-in: redacted, and only the end when it was long.
-- Apart from runs, so the lists and the time line never read it.
CREATE TABLE run_output (
  run_id bigint PRIMARY KEY REFERENCES runs (id) ON DELETE CASCADE,
  job_id uuid NOT NULL REFERENCES jobs (id) ON DELETE CASCADE,
  failed boolean NOT NULL,
  output text NOT NULL,
  -- The beginning was left out.
  cut    boolean NOT NULL
);
-- The newest outputs of a job, kept apart for failed runs.
CREATE INDEX run_output_newest ON run_output (job_id, failed, run_id DESC);
