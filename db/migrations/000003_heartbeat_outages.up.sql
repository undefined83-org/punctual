SET LOCAL lock_timeout = '5s';
SET LOCAL statement_timeout = '60s';

-- Keep all outages that can still touch an open slot, not only the newest one.
ALTER TABLE heartbeat ADD COLUMN outages jsonb NOT NULL DEFAULT '[]'::jsonb;
UPDATE heartbeat
   SET outages = jsonb_build_array(jsonb_build_object('from', down_from, 'to', down_to))
 WHERE down_from IS NOT NULL AND down_to IS NOT NULL;
