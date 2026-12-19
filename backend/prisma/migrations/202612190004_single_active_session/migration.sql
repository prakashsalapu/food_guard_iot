BEGIN;
-- Prevent concurrent sign-ins from creating duplicate sessions during reconciliation.
LOCK TABLE "sessions" IN ACCESS EXCLUSIVE MODE;
ALTER TABLE "sessions" ADD COLUMN "revoked_reason" TEXT;
ALTER TABLE "push_tokens" ADD COLUMN "session_family_id" UUID;

-- Retain the most recently used unexpired session per user; retire other sessions.
WITH ranked AS (
  SELECT id, row_number() OVER (PARTITION BY user_id ORDER BY last_seen_at DESC NULLS LAST, created_at DESC NULLS LAST, id DESC) AS position
  FROM sessions WHERE revoked_at IS NULL AND consumed_at IS NULL AND expires_at > now()
)
UPDATE sessions SET revoked_at = now(), revoked_reason = 'REPLACED'
WHERE id IN (SELECT id FROM ranked WHERE position > 1);
UPDATE sessions SET revoked_at = now()
WHERE revoked_at IS NULL AND consumed_at IS NULL AND expires_at <= now();
CREATE UNIQUE INDEX "sessions_one_active_per_user" ON sessions (user_id)
WHERE revoked_at IS NULL AND consumed_at IS NULL;
COMMIT;
