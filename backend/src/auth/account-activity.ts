import { db } from './repository.js';

type LoginAudit = { userId: string; familyId: string; issuedAt: Date };

// Called only after the session transaction commits. An audit failure must not
// affect sign-in; the family UUID makes repeated attempts idempotent.
export function recordLogin(audit: LoginAudit, method: 'PASSWORD' | 'GOOGLE'): void {
  void Promise.resolve().then(() => db().auditLog.createMany({ data: [{
    id: audit.familyId, actor_id: audit.userId, entity_type: 'AUTH_LOGIN', entity_id: audit.userId,
    to_state: 'LOGIN', reason: method, request_id: audit.familyId, timestamp: audit.issuedAt,
  }], skipDuplicates: true })).catch(() => console.error('Authentication audit write failed.'));
}

export async function accountActivity(userId: string, page: number, limit: number) {
  // The current, unconsumed row holds the actual family expiry or revocation.
  // Unambiguous endings of older sessions are included with an unknown method.
  const rows = await db().$queryRaw<Array<{ result: {
    lastLogin: string | null; lastLogout: string | null; totalLogins: number;
    total: number; items: Array<{ activity: string; timestamp: string; method: string }>;
  } }>>`
    WITH logins AS (
      SELECT id, timestamp, reason FROM audit_logs
      WHERE entity_type = 'AUTH_LOGIN' AND entity_id = ${userId}::uuid
        AND to_state = 'LOGIN' AND reason IN ('PASSWORD', 'GOOGLE')
    ), old_sessions AS (
      SELECT DISTINCT ON (family_id) family_id, revoked_at, revoked_reason, expires_at
      FROM sessions WHERE user_id = ${userId}::uuid AND consumed_at IS NULL
      ORDER BY family_id, expires_at DESC, id DESC
    ), events AS (
      SELECT id::text || ':login' AS id, 'LOGIN'::text AS activity, timestamp, reason AS method FROM logins
      UNION ALL
      SELECT l.id::text || ':end',
        CASE WHEN s.revoked_at IS NULL OR s.expires_at <= s.revoked_at THEN 'EXPIRED'
          WHEN s.revoked_reason = 'MANUAL_LOGOUT' THEN 'LOGOUT' ELSE 'REVOKED' END,
        CASE WHEN s.revoked_at IS NULL OR s.expires_at <= s.revoked_at THEN s.expires_at ELSE s.revoked_at END,
        l.reason
      FROM logins l JOIN LATERAL (
        SELECT revoked_at, revoked_reason, expires_at FROM sessions
        WHERE family_id = l.id AND user_id = ${userId}::uuid AND consumed_at IS NULL
        ORDER BY expires_at DESC, id DESC LIMIT 1
      ) s ON true
      WHERE s.revoked_at IS NOT NULL OR s.expires_at <= CURRENT_TIMESTAMP
      UNION ALL
      SELECT s.family_id::text || ':end',
        CASE WHEN s.revoked_at IS NULL OR s.expires_at <= s.revoked_at THEN 'EXPIRED'
          WHEN s.revoked_reason = 'MANUAL_LOGOUT' THEN 'LOGOUT' ELSE 'REVOKED' END,
        CASE WHEN s.revoked_at IS NULL OR s.expires_at <= s.revoked_at THEN s.expires_at ELSE s.revoked_at END,
        'UNKNOWN'::text
      FROM old_sessions s
      WHERE NOT EXISTS (SELECT 1 FROM logins l WHERE l.id = s.family_id)
        AND ((s.revoked_at IS NULL AND s.expires_at <= CURRENT_TIMESTAMP)
          OR (s.revoked_at IS NOT NULL AND s.revoked_reason IN ('MANUAL_LOGOUT', 'SECURITY_REVOCATION', 'PASSWORD_CHANGE', 'PASSWORD_RESET', 'USER_REVOCATION', 'APPROVAL_CHANGE', 'REPLACED')))
    ), selected AS (
      SELECT * FROM events ORDER BY timestamp DESC, id DESC LIMIT ${limit} OFFSET ${(page - 1) * limit}
    )
    SELECT json_build_object(
      'lastLogin', (SELECT max(timestamp) FROM events WHERE activity = 'LOGIN'),
      'lastLogout', (SELECT max(timestamp) FROM events WHERE activity = 'LOGOUT'),
      'totalLogins', (SELECT count(*)::int FROM logins),
      'total', (SELECT count(*)::int FROM events),
      'items', COALESCE((SELECT json_agg(json_build_object('activity', activity, 'timestamp', timestamp, 'method', method) ORDER BY timestamp DESC, id DESC) FROM selected), '[]'::json)
    ) AS result`;
  return { ...rows[0]!.result, page, limit };
}
