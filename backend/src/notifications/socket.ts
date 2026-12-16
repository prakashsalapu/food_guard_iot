import type { Server as HttpServer } from 'node:http';
import { Server } from 'socket.io';
import { env } from '../config/env.js';
import { getPrisma } from '../database/client.js';
import { verifyAccess } from '../auth/security.js';
import { operationalEligibility } from '../auth/eligibility.js';

export function startRealtime(server: HttpServer) {
  const io = new Server(server, { path: '/api/socket.io', cors: { origin: env.FRONTEND_ORIGIN, credentials: true } });
  const valid = async (token: unknown) => {
    if (typeof token !== 'string') return null;
    try {
      const { userId, sessionId } = verifyAccess(token);
      const session = await getPrisma().session.findUnique({ where: { id: sessionId }, include: { user: true } });
      if (!session || session.user_id !== userId || session.revoked_at || session.consumed_at || session.expires_at <= new Date() ||
          (session.user.role !== 'ADMIN' && !session.user.policy_accepted_at) || !operationalEligibility({ role: session.user.role, approval: session.user.approval, verified: !!session.user.verified_at })) return null;
      return { id: userId, role: session.user.role };
    } catch { return null; }
  };
  io.use(async (socket, next) => {
    const userId = await valid(socket.handshake.auth.accessToken);
    if (!userId) return next(new Error('UNAUTHENTICATED'));
    socket.data.userId = userId.id;
    next();
  });
  io.on('connection', socket => {
    socket.join(`user:${socket.data.userId as string}`);
    socket.on('join-delivery', async (id: unknown, ack?: (result: object) => void) => {
      const principal = await valid(socket.handshake.auth.accessToken);
      if (typeof id !== 'string' || !/^[0-9a-f-]{36}$/i.test(id) || !principal) { ack?.({ ok: false, status: 403 }); return; }
      const delivery = await getPrisma().delivery.findUnique({ where: { id }, select: { donation: { select: { donor_id: true } }, orphanage_id: true, volunteer_id: true } });
      if (!delivery || (principal.role !== 'ADMIN' && ![delivery.donation.donor_id, delivery.orphanage_id, delivery.volunteer_id].includes(principal.id))) { ack?.({ ok: false, status: 403 }); return; }
      socket.join(`delivery:${id}`);
      ack?.({ ok: true });
    });
  });
  const databaseTime = () => getPrisma().$queryRaw<Array<{ time: Date }>>`SELECT clock_timestamp() AS time`;
  const overlapMs = 5 * 60_000;
  const seen = new Set<string>();
  const initialize = async () => {
    const rows = await databaseTime();
    const started = rows[0]!.time;
    // Never mark events committed after startup as already delivered.
    const existing = await getPrisma().notification.findMany({ where: { created_at: { gt: new Date(+started - overlapMs), lte: started } }, select: { id: true }, take: 5000 });
    for (const row of existing) seen.add(row.id);
    return started;
  };
  const ready = initialize().catch(() => undefined);
  let last: Date | undefined;
  let polling = false;
  const timer = setInterval(async () => {
    if (polling) return;
    polling = true;
    try {
      // Retry initialization too if the database was unavailable at startup.
      last ??= await ready ?? await initialize();
      const end = (await databaseTime())[0]!.time;
      const rows = await getPrisma().notification.findMany({ where: { created_at: { gt: new Date(+last - overlapMs), lte: end } }, orderBy: { created_at: 'asc' }, take: 5000 });
      for (const row of rows) {
        if (seen.has(row.id)) continue;
        const room = io.sockets.adapter.rooms.get(`user:${row.owner_id}`);
        for (const socketId of room ?? []) {
          const socket = io.sockets.sockets.get(socketId);
          const principal = socket && await valid(socket.handshake.auth.accessToken);
          if (socket && principal?.id === row.owner_id) socket.emit('notification-created', { id: row.id, eventId: row.event_id });
          else socket?.disconnect(true);
        }
        seen.add(row.id);
      }
      if (rows.length < 5000) last = end;
      else last = rows.at(-1)!.created_at;
      if (seen.size > 10000) { seen.clear(); for (const row of rows) seen.add(row.id); }
    } catch (error) { console.error('Notification polling failed:', error instanceof Error ? error.name : 'unknown error'); }
    finally { polling = false; }
  }, 1500);
  let dispatching = false;
  const events = setInterval(async () => {
    if (dispatching) return;
    dispatching = true;
    try {
      const rows = await getPrisma().outbox.findMany({ where: { channel: 'SOCKET', sent_at: null, next_attempt_at: { lte: new Date() } }, orderBy: { id: 'asc' }, take: 100 });
      for (const row of rows) {
        const deliveryId = row.destination.startsWith('delivery:') ? row.destination.slice(9) : null;
        if (!deliveryId) continue;
        const delivery = await getPrisma().delivery.findUnique({ where: { id: deliveryId }, select: { donation: { select: { donor_id: true } }, orphanage_id: true, volunteer_id: true } });
        if (!delivery) continue;
        const recipients = [delivery.donation.donor_id, delivery.orphanage_id, delivery.volunteer_id];
        for (const socket of io.sockets.sockets.values()) {
          const principal = await valid(socket.handshake.auth.accessToken);
          if (!principal) { socket.disconnect(true); continue; }
          if (principal.role !== 'ADMIN' && !recipients.includes(principal.id)) continue;
          const payload = row.payload as Record<string, unknown>;
          const event = typeof payload.type === 'string' ? payload.type : 'delivery-updated';
          socket.emit(event, { eventId: row.event_id, deliveryId, data: payload });
        }
        await getPrisma().outbox.updateMany({ where: { id: row.id, sent_at: null }, data: { sent_at: new Date() } });
      }
    } catch { /* Durable outbox is retried after recovery. */ }
    finally { dispatching = false; }
  }, 1500);
  return async () => { clearInterval(timer); clearInterval(events); await io.close(); };
}
