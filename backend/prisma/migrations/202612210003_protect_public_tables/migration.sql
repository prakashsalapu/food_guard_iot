BEGIN;
-- FoodGuard's API accesses these tables through its database role, not the
-- Supabase Data API. Deny browser-facing roles and add RLS as defense in depth.
DO $$
DECLARE
  table_name text;
  api_role text;
BEGIN
  FOREACH table_name IN ARRAY ARRAY[
    '_prisma_migrations', 'alerts', 'audit_logs', 'auth_tokens', 'capacities',
    'deliveries', 'device_assignments', 'donations', 'food_requests',
    'google_auth_flows', 'idempotency_keys', 'iot_devices', 'location_history',
    'notifications', 'outbox', 'photos', 'profile_image_cleanup', 'profiles',
    'provider_identities', 'push_tokens', 'receipt_challenges', 'risk_rules',
    'sensor_readings', 'sessions', 'signup_verifications', 'users', 'waste_records'
  ] LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', table_name);
    EXECUTE format('REVOKE ALL ON TABLE public.%I FROM PUBLIC', table_name);
    FOREACH api_role IN ARRAY ARRAY['anon', 'authenticated'] LOOP
      IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
        EXECUTE format('REVOKE ALL ON TABLE public.%I FROM %I', table_name, api_role);
      END IF;
    END LOOP;
  END LOOP;
END $$;
COMMIT;
