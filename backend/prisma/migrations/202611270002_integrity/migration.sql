-- Prisma cannot represent these checks, partial indexes, or exclusion constraints.
-- Keep this migration when regenerating the ordinary relational schema.
ALTER TABLE donations ALTER COLUMN allergens SET NOT NULL;
ALTER TABLE users ADD CONSTRAINT users_email_normalized CHECK
  (email = lower(btrim(email)) AND length(email) > 0);
ALTER TABLE capacities ADD CONSTRAINT capacities_quantities CHECK
  (maximum >= 0 AND maximum < 'NaN'::numeric AND reserved >= 0 AND reserved <= maximum
   AND (unit <> 'SERVING' OR (maximum = trunc(maximum) AND reserved = trunc(reserved))));
ALTER TABLE photos ADD CONSTRAINT photos_verified_media CHECK
  (verified_type IN ('image/jpeg', 'image/png') AND size_bytes > 0 AND size_bytes <= 5242880);
ALTER TABLE donations ADD CONSTRAINT donations_quantity CHECK
  (quantity > 0 AND quantity < 'NaN'::numeric AND (unit <> 'SERVING' OR quantity = trunc(quantity))),
  ADD CONSTRAINT donations_times CHECK (isfinite(prepared_at) AND isfinite(use_by) AND use_by > prepared_at),
  ADD CONSTRAINT donations_version CHECK (version > 0),
  ADD CONSTRAINT donations_required_text CHECK
    (length(btrim(description)) > 0 AND length(btrim(storage_history)) > 0
      AND cardinality(allergens) > 0 AND array_position(allergens, NULL) IS NULL),
  ADD CONSTRAINT donations_pickup_point CHECK (NOT ST_IsEmpty(pickup_point::geometry));
ALTER TABLE profiles ADD CONSTRAINT profiles_service_point CHECK
  (service_point IS NULL OR NOT ST_IsEmpty(service_point::geometry));
ALTER TABLE deliveries ADD CONSTRAINT deliveries_version CHECK (version > 0),
  ADD CONSTRAINT deliveries_volunteer CHECK
    (status NOT IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD') OR volunteer_id IS NOT NULL),
  ADD CONSTRAINT deliveries_pickup CHECK
    (status NOT IN ('PICKED_UP','IN_TRANSIT','HOLD','DELIVERED','REJECTED') OR
     (pickup_at IS NOT NULL AND checklist IS NOT NULL AND packaging IS NOT NULL AND rule_id IS NOT NULL)),
  ADD CONSTRAINT deliveries_completion_time CHECK
    (completed_at IS NULL OR (pickup_at IS NOT NULL AND completed_at >= pickup_at));
ALTER TABLE iot_devices ADD CONSTRAINT iot_devices_adc_max CHECK (adc_max > 0);
ALTER TABLE device_assignments ADD CONSTRAINT device_assignments_times CHECK
  (isfinite(start_at) AND (end_at IS NULL OR (isfinite(end_at) AND end_at >= start_at))),
  ADD CONSTRAINT device_assignments_no_overlap EXCLUDE USING gist
    (device_id WITH =, tstzrange(start_at, end_at, '[)') WITH &&);
ALTER TABLE sensor_readings ADD CONSTRAINT sensor_readings_bounds CHECK
  (sequence BETWEEN 0 AND 9007199254740991
   AND (temperature_c IS NULL OR (temperature_c > '-Infinity'::float8 AND temperature_c < 'Infinity'::float8))
   AND (humidity_pct IS NULL OR humidity_pct BETWEEN 0 AND 100)
   AND (gas_resistance_ohm IS NULL OR (gas_resistance_ohm >= 0 AND gas_resistance_ohm < 'Infinity'::float8))
   AND (pressure_hpa IS NULL OR (pressure_hpa > 0 AND pressure_hpa < 'Infinity'::float8))
   AND (mq2_raw IS NULL OR mq2_raw >= 0)),
  ADD CONSTRAINT sensor_readings_capture_time CHECK
    (isfinite(captured_at) AND isfinite(received_at) AND captured_at <= received_at + interval '5 seconds'),
  ADD CONSTRAINT sensor_readings_quality CHECK
    ((quality = 'COMPLETE') = (temperature_c IS NOT NULL AND humidity_pct IS NOT NULL
      AND gas_resistance_ohm IS NOT NULL AND pressure_hpa IS NOT NULL AND mq2_raw IS NOT NULL));
ALTER TABLE receipt_challenges ADD CONSTRAINT receipt_challenges_attempts CHECK (attempts >= 0);
ALTER TABLE waste_records ADD CONSTRAINT waste_records_quantities CHECK
  (accepted_quantity >= 0 AND accepted_quantity < 'NaN'::numeric
   AND rejected_quantity >= 0 AND rejected_quantity < 'NaN'::numeric
   AND ((accepted_quantity > 0 AND rejected_quantity = 0) OR (accepted_quantity = 0 AND rejected_quantity > 0))
   AND (unit <> 'SERVING' OR (accepted_quantity = trunc(accepted_quantity) AND rejected_quantity = trunc(rejected_quantity)))),
  ADD CONSTRAINT waste_records_rejection_details CHECK
    (rejected_quantity = 0 OR (reason IS NOT NULL AND length(btrim(reason)) > 0
      AND disposal_outcome IS NOT NULL AND length(btrim(disposal_outcome)) > 0));
ALTER TABLE location_history ADD CONSTRAINT location_history_accuracy CHECK
  (accuracy_m >= 0 AND accuracy_m < 'Infinity'::float8),
  ADD CONSTRAINT location_history_point CHECK (NOT ST_IsEmpty(point::geometry));
ALTER TABLE outbox ADD CONSTRAINT outbox_attempts CHECK (attempts >= 0);
ALTER TABLE idempotency_keys ADD CONSTRAINT idempotency_keys_status CHECK (result_status BETWEEN 100 AND 599);

CREATE UNIQUE INDEX food_requests_one_accepted ON food_requests(donation_id) WHERE status = 'ACCEPTED';
CREATE UNIQUE INDEX deliveries_one_non_cancelled ON deliveries(donation_id) WHERE status <> 'CANCELLED';
CREATE UNIQUE INDEX deliveries_one_active_volunteer ON deliveries(volunteer_id)
  WHERE status IN ('ASSIGNED','PICKED_UP','IN_TRANSIT','HOLD');
CREATE UNIQUE INDEX device_assignments_one_active_device ON device_assignments(device_id) WHERE end_at IS NULL;
CREATE UNIQUE INDEX device_assignments_one_active_delivery ON device_assignments(delivery_id) WHERE end_at IS NULL;
CREATE UNIQUE INDEX alerts_one_unresolved_cause ON alerts(delivery_id, cause) WHERE status <> 'RESOLVED';
CREATE UNIQUE INDEX receipt_challenges_one_active ON receipt_challenges(delivery_id)
  WHERE used_at IS NULL AND invalidated_at IS NULL;
CREATE INDEX profiles_service_point_gist ON profiles USING gist(service_point);
CREATE INDEX donations_pickup_point_gist ON donations USING gist(pickup_point);
CREATE INDEX location_history_point_gist ON location_history USING gist(point);
CREATE INDEX outbox_pending_due ON outbox(next_attempt_at, id) WHERE sent_at IS NULL;

-- Lock the registry row so concurrent adc_max changes cannot invalidate an insert.
CREATE FUNCTION enforce_sensor_adc() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE maximum integer;
BEGIN
  SELECT adc_max INTO maximum FROM iot_devices WHERE id = NEW.device_id FOR SHARE;
  IF NEW.mq2_raw > maximum THEN
    RAISE EXCEPTION 'Sensor ADC exceeds registered maximum' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER sensor_adc BEFORE INSERT OR UPDATE ON sensor_readings
  FOR EACH ROW EXECUTE FUNCTION enforce_sensor_adc();

CREATE FUNCTION protect_adc_max() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.adc_max < OLD.adc_max AND EXISTS
    (SELECT 1 FROM sensor_readings WHERE device_id = OLD.id AND mq2_raw > NEW.adc_max) THEN
    RAISE EXCEPTION 'ADC maximum conflicts with retained readings' USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER device_adc BEFORE UPDATE OF adc_max ON iot_devices
  FOR EACH ROW EXECUTE FUNCTION protect_adc_max();

-- History may be explicitly purged under the approved retention policy, never rewritten.
CREATE FUNCTION reject_history_update() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Historical record is immutable' USING ERRCODE = '23514';
END;
$$;
CREATE TRIGGER audit_logs_immutable BEFORE UPDATE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION reject_history_update();
CREATE TRIGGER risk_rules_immutable BEFORE UPDATE ON risk_rules
  FOR EACH ROW EXECUTE FUNCTION reject_history_update();
