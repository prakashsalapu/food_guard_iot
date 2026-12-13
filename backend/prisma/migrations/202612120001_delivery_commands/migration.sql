BEGIN;
-- Existing Phase 6 keys continue to use their reservation reference.
ALTER TABLE idempotency_keys ADD COLUMN result_body jsonb;

-- Only the trusted telemetry evaluator can attest the rule used for a reading.
-- Historical rows with no evidence remain unknown.
ALTER TABLE sensor_readings ADD COLUMN evaluated_rule_id uuid REFERENCES risk_rules(id)
  ON DELETE RESTRICT ON UPDATE RESTRICT;

CREATE FUNCTION guard_assignment_interval() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.end_at IS NOT NULL OR NEW.end_at IS NULL OR
     (NEW.id, NEW.device_id, NEW.delivery_id, NEW.start_at) IS DISTINCT FROM
     (OLD.id, OLD.device_id, OLD.delivery_id, OLD.start_at) THEN
    RAISE EXCEPTION 'Assignment history is immutable' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER device_assignment_close_once BEFORE UPDATE ON device_assignments
FOR EACH ROW EXECUTE FUNCTION guard_assignment_interval();
COMMIT;

