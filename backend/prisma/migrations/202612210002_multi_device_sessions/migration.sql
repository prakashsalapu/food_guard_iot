-- Earlier installations may still enforce one active session per account.
-- Each device already receives an independent, rotating session family.
DROP INDEX IF EXISTS "sessions_one_active_per_user";
