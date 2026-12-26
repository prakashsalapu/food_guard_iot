import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { Client } from 'pg';
import { Prisma } from '../generated/prisma/client.js';
import { workflowEvents } from '../donations/repository.js';
import { env } from '../config/env.js';
import { getPrisma } from '../database/client.js';
import { verifyAccess } from '../auth/security.js';
import { operationalEligibility } from '../auth/eligibility.js';
import { isDisposableEmail } from '../auth/email-policy.js';

export function ownsNotification(ownerId: string, principalId: string | undefined, socketUserId: unknown) {
  return principalId === ownerId && socketUserId === ownerId;
}

export function startRealtime(server: HttpServer) {
  const io = new Server(server, { path: '/api/socket.io', cors: { origin: env.FRONTEND_ORIGIN, credentials: true } });
  const valid = async (token: unknown, monitor = false) => {
    if (typeof token !== 'string') return null;
    let identity: ReturnType<typeof verifyAccess>;
    try { identity = verifyAccess(token); } catch { return null; }
    const { userId, sessionId } = identity;
    const session = await getPrisma().session.findUnique({ where: { id: sessionId }, select: { user_id: true, revoked_at: true, consumed_at: true, expires_at: true, user: { select: { email: true, role: true, approval: true, verified_at: true, policy_accepted_at: true } } } });
    if (!session || session.user_id !== userId || session.revoked_at || session.consumed_at || session.expires_at <= new Date() || session.user.approval === 'SUSPENDED' || isDisposableEmail(session.user.email) ||
        (!monitor && ((session.user.role !== 'ADMIN' && !session.user.policy_accepted_at) || !operationalEligibility({ role: session.user.role, approval: session.user.approval, verified: !!session.user.verified_at })))) return null;
    return { id: userId, role: session.user.role };
  };
  async function authorizedSockets() {
    const tokens = new Map<string, { userId: string; sessionId: string }>();
    for (const socket of io.sockets.sockets.values()) {
      try { tokens.set(socket.id, verifyAccess(socket.handshake.auth.accessToken)); }
      catch { socket.disconnect(true); }
    }
    if (!tokens.size) return new Map<string, { id: string; role: string }>();
    const ids = [...new Set([...tokens.values()].map(token => token.sessionId))];
    const sessions = await getPrisma().$queryRaw<Array<{ session_id: string; id: string; email: string; role: string; approval: string; verified: boolean; policy_accepted: boolean; revoked_reason: string | null; active: boolean }>>(Prisma.sql`
      SELECT s.id AS session_id,u.id,u.email,u.role,u.approval,(u.verified_at IS NOT NULL) AS verified,
        (u.policy_accepted_at IS NOT NULL) AS policy_accepted, s.revoked_reason, (s.revoked_at IS NULL AND s.consumed_at IS NULL AND s.expires_at>clock_timestamp()) AS active
      FROM sessions s JOIN users u ON u.id=s.user_id
      WHERE s.id IN (${Prisma.join(ids.map(id => Prisma.sql`${id}::uuid`))})`);
    const bySession = new Map(sessions.map(session => [session.session_id, session]));
    const authorized = new Map<string, { id: string; role: string }>();
    for (const [socketId, token] of tokens) {
      const user = bySession.get(token.sessionId);
      const socket = io.sockets.sockets.get(socketId);
      if (user?.id === token.userId && user.active && !isDisposableEmail(user.email) && user.approval !== 'SUSPENDED' && socket?.data.monitor) continue;
      if (user?.id === token.userId && user.active && !isDisposableEmail(user.email) && (user.role === 'ADMIN' || user.policy_accepted) && operationalEligibility(user)) authorized.set(socketId, user);
      else {
        if (user?.id === token.userId && user.revoked_reason === 'REPLACED') socket?.emit('session-replaced');
        socket?.disconnect(true);
      }
    }
    return authorized;
  }
  io.use(async (socket, next) => {
    const monitor = socket.handshake.auth.monitor === true;
    try {
      const userId = await valid(socket.handshake.auth.accessToken, monitor);
      if (!userId) return next(new Error('UNAUTHENTICATED'));
      socket.data.userId = userId.id;
      socket.data.role = userId.role;
      socket.data.monitor = monitor;
      next();
    } catch { next(new Error('TEMPORARILY_UNAVAILABLE')); }
  });
  io.on('connection', socket => {
    if (socket.data.monitor) return;
    socket.join(`user:${socket.data.userId as string}`);
    socket.on('join-delivery', async (id: unknown, ack?: (result: object) => void) => {
      try {
        const principal = await valid(socket.handshake.auth.accessToken);
        if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || !principal) { ack?.({ ok: false, status: 403 }); return; }
        const delivery = await getPrisma().delivery.findUnique({ where: { id }, select: { donation: { select: { donor_id: true } }, orphanage_id: true, volunteer_id: true } });
        if (!delivery || (principal.role !== 'ADMIN' && ![delivery.donation.donor_id, delivery.orphanage_id, delivery.volunteer_id].includes(principal.id))) { ack?.({ ok: false, status: 403 }); return; }
        socket.join(`delivery:${id}`);
        ack?.({ ok: true });
      } catch { ack?.({ ok: false, status: 503 }); }
    });
  });
  const databaseTime = () => getPrisma().$queryRaw<Array<{ time: Date }>>`SELECT clock_timestamp() AS time`;
  const overlapMs = 5 * 60_000;
  const seen = new Map<string, number>();
  const initialize = async () => {
    const rows = await databaseTime();
    const started = rows[0]!.time;
    // Never mark events committed after startup as already delivered.
    const existing = await getPrisma().notification.findMany({ where: { created_at: { gt: new Date(+started - overlapMs), lte: started } }, select: { id: true, created_at: true }, take: 5000 });
    for (const row of existing) seen.set(row.id, +row.created_at);
    return started;
  };
  const ready = initialize().catch(() => undefined);
  let last: Date | undefined;
  let polling = false;
  const pollNotifications = async (principals: Map<string, { id: string; role: string }>) => {
    if (polling) return;
    polling = true;
    try {
      // Retry initialization too if the database was unavailable at startup.
      last ??= await ready ?? await initialize();
      const end = (await databaseTime())[0]!.time;
      const owners = [...new Set([...io.sockets.sockets.values()].map(socket => socket.data.userId as string))];
      const since = new Date(+last - overlapMs);
      let cursor: string | undefined;
      while (owners.length) {
        const rows = await getPrisma().notification.findMany({
          where: { owner_id: { in: owners }, created_at: { gt: since, lte: end } },
          orderBy: [{ created_at: 'asc' }, { id: 'asc' }],
          select: { id: true, owner_id: true, event_id: true, created_at: true, event: { select: { timestamp: true, to_state: true, from_state: true } } },
          ...(cursor ? { cursor: { id: cursor }, skip: 1 } : {}),
          take: 500,
        });
        for (const row of rows) {
          if (seen.has(row.id)) continue;
          const room = io.sockets.adapter.rooms.get(`user:${row.owner_id}`);
          for (const socketId of room ?? []) {
            const socket = io.sockets.sockets.get(socketId);
            const principal = principals.get(socketId);
            if (socket && ownsNotification(row.owner_id, principal?.id, socket.data.userId)) socket.emit('notification-created', {
              id: row.id, notificationId: row.id, eventId: row.event_id, ownerId: row.owner_id,
              createdAt: row.event.timestamp.toISOString(), severity: row.event.to_state === 'HOLD' && row.event.from_state !== 'HOLD' ? 'CRITICAL' : 'NORMAL',
            });
            else socket?.disconnect(true);
          }
          seen.set(row.id, +row.created_at);
        }
        if (rows.length < 500) break;
        cursor = rows.at(-1)!.id;
      }
      last = end;
      for (const [id, created] of seen) if (created <= +since) seen.delete(id);
    } catch (error) { console.error('Notification polling failed:', error instanceof Error ? error.name : 'unknown error'); }
    finally { polling = false; }
  };
  let dispatching = false;
  const dispatch = async (principals: Map<string, { id: string; role: string }>) => {
    if (dispatching) return;
    dispatching = true;
    try {
      const rows = await getPrisma().outbox.findMany({ where: { channel: 'SOCKET', sent_at: null, next_attempt_at: { lte: new Date() } }, include: { event: { select: { timestamp: true, to_state: true, from_state: true } } }, orderBy: { id: 'asc' }, take: 100 });
      for (const row of rows) {
        const deliveryId = row.destination.startsWith('delivery:') ? row.destination.slice(9) : null;
        const adminUpdate = row.destination === 'role:ADMIN';
        if (!deliveryId && !adminUpdate) continue;
        const delivery = deliveryId ? await getPrisma().delivery.findUnique({ where: { id: deliveryId }, select: { donation: { select: { donor_id: true } }, orphanage_id: true, volunteer_id: true, status: true } }) : null;
        if (deliveryId && !delivery) continue;
        const recipients = delivery ? [delivery.donation.donor_id, delivery.orphanage_id, delivery.volunteer_id] : [];
        const availabilityOwners = deliveryId && ['RESERVED', 'ASSIGNED'].includes(row.event.to_state ?? '')
          ? await getPrisma().$queryRaw<Array<{ owner_id: string }>>(Prisma.sql`SELECT DISTINCT n.owner_id FROM notifications n JOIN deliveries j ON j.id=${deliveryId}::uuid WHERE (n.kind='DELIVERY_AVAILABLE' AND n.resource_id=j.id) OR (n.kind='DONATION_AVAILABLE' AND n.resource_id=j.donation_id)`) : [];
        for (const owner of availabilityOwners) {
          for (const socketId of io.sockets.adapter.rooms.get(`user:${owner.owner_id}`) ?? []) {
            if (principals.get(socketId)?.id === owner.owner_id) io.sockets.sockets.get(socketId)?.emit('availability-changed');
          }
        }
        for (const socket of io.sockets.sockets.values()) {
          if (socket.data.monitor) continue;
          if (socket.data.role !== 'ADMIN' && !recipients.includes(socket.data.userId as string)) continue;
          const principal = principals.get(socket.id);
          if (!principal) { socket.disconnect(true); continue; }
          if (principal.role !== 'ADMIN' && !recipients.includes(principal.id)) continue;
          const payload = row.payload as Record<string, unknown>;
          if (payload.type === 'location-updated' && (payload.volunteerId !== delivery?.volunteer_id || !delivery || !['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(delivery.status))) continue;
          const event = typeof payload.type === 'string' ? payload.type : 'delivery-updated';
          socket.emit(event, { eventId: row.event_id, ownerId: principal.id, createdAt: row.event.timestamp.toISOString(),
            severity: row.event.to_state === 'HOLD' && row.event.from_state !== 'HOLD' ? 'CRITICAL' : 'NORMAL', deliveryId, data: payload });
        }
        await getPrisma().outbox.updateMany({ where: { id: row.id, sent_at: null }, data: { sent_at: new Date() } });
      }
    } catch { /* Durable outbox is retried after recovery. */ }
    finally { dispatching = false; }
  };
  let requested = false;
  let draining: Promise<void> | undefined;
  let stopped = false;
  function wake() {
    requested = true;
    if (draining || stopped) return;
    draining = (async () => {
      while (requested && !stopped) {
        requested = false;
        const principals = await authorizedSockets();
        await Promise.all([pollNotifications(principals), dispatch(principals)]);
      }
    })().catch(() => { /* The recovery tick retries after database availability returns. */ }).finally(() => { draining = undefined; if (requested && !stopped) wake(); });
  }
  workflowEvents.on('committed', wake);
  const routeUpdated = (event: { deliveryId: string; version: number }) => {
    void (async () => {
      const principals = await authorizedSockets();
      const delivery = await getPrisma().delivery.findUnique({ where: { id: event.deliveryId }, select: { version: true, status: true, volunteer_id: true, orphanage_id: true, donation: { select: { donor_id: true } } } });
      if (!delivery || delivery.version !== event.version || !['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'].includes(delivery.status)) return;
      const recipients = [delivery.volunteer_id, delivery.orphanage_id, delivery.donation.donor_id];
      for (const [id, principal] of principals) if (principal.role === 'ADMIN' || recipients.includes(principal.id)) {
        const socket = io.sockets.sockets.get(id);
        if (socket && !socket.data.monitor) socket.emit('route-updated', event);
      }
    })().catch(() => { /* Periodic authorized route reads recover missed signals. */ });
  };
  workflowEvents.on('route-updated', routeUpdated);
  // Password resets publish after commit so all workers promptly revalidate
  // connected sessions. The periodic wake remains the recovery path.
  let listener: Client | undefined;
  let listenerRetry: ReturnType<typeof setTimeout> | undefined;
  const connectListener = async () => {
    if (stopped || !env.DATABASE_URL) return;
    const client = new Client({ connectionString: env.DATABASE_URL });
    listener = client;
    const retry = () => {
      if (listener !== client) return;
      listener = undefined;
      void client.end().catch(() => {});
      if (!stopped) listenerRetry = setTimeout(() => void connectListener(), 3000);
    };
    client.on('error', retry);
    client.on('end', retry);
    client.on('notification', wake);
    try { await client.connect(); await client.query('LISTEN foodguard_session_replaced'); }
    catch { retry(); }
  };
  void connectListener();
  const recovery = setInterval(wake, 1500);
  return async () => {
    stopped = true;
    workflowEvents.off('committed', wake);
    workflowEvents.off('route-updated', routeUpdated);
    clearInterval(recovery);
    clearTimeout(listenerRetry);
    await listener?.end().catch(() => {});
    await draining;
    await io.close();
  };
}
