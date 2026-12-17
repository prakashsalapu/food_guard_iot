import type { Prisma } from '../generated/prisma/client.js';
import type { Tx } from '../donations/repository.js';

export const stages = [
  ['ASSIGNED', 'Accepted'], ['HEADING_TO_PICKUP', 'Heading to Pickup'],
  ['PICKED_UP', 'Picked Up'], ['IN_TRANSIT', 'In Transit'], ['DELIVERED', 'Delivered'],
] as const;
type State = { status: string; checklist?: Prisma.JsonValue; pickup_at?: Date | null; completed_at?: Date | null };
export type ProgressEvent = { to_state: string | null; from_state?: string | null; timestamp: Date | string };
export function checklistOf(job: State) {
  return job.checklist && typeof job.checklist === 'object' && !Array.isArray(job.checklist) ? job.checklist : {};
}
export function headingRecorded(job: State) {
  return typeof checklistOf(job).headingToPickupAt === 'string' && Number.isFinite(Date.parse(String(checklistOf(job).headingToPickupAt)));
}
export function heldStage(job: State, events: ProgressEvent[] = []) {
  const stored = checklistOf(job).heldStage;
  if (stored === 'PICKED_UP' || stored === 'IN_TRANSIT') return stored;
  const hold = events.filter(event => event.to_state === 'HOLD').at(-1);
  if (hold?.from_state === 'PICKED_UP' || hold?.from_state === 'IN_TRANSIT') return hold.from_state;
  return events.some(event => event.to_state === 'IN_TRANSIT') ? 'IN_TRANSIT' : 'PICKED_UP';
}
function date(value: unknown): string | null {
  if (!(typeof value === 'string' || value instanceof Date)) return null;
  const parsed = new Date(value);
  return Number.isFinite(+parsed) ? parsed.toISOString() : null;
}
export function deliveryProgress(job: State, events: ProgressEvent[] = []) {
  const checklist = checklistOf(job);
  // A release starts a new assignment. Old volunteer milestones cannot advance it.
  let reset = -1;
  events.forEach((event, index) => { if (event.to_state === 'AWAITING_CLAIM') reset = index; });
  const history = job.status === 'AWAITING_CLAIM' ? [] : events.slice(reset + 1).filter(event => event.to_state !== event.from_state);
  const stopped = ['HOLD', 'CANCELLED', 'REJECTED'].includes(job.status);
  let phase = job.status;
  if (phase === 'ASSIGNED' && headingRecorded(job)) phase = 'HEADING_TO_PICKUP';
  if (phase === 'HOLD') phase = heldStage(job, history);
  if (phase === 'CANCELLED' || phase === 'REJECTED') {
    const evidence = new Set(history.flatMap(event => [event.from_state, event.to_state]));
    phase = evidence.has('IN_TRANSIT') || checklist.heldStage === 'IN_TRANSIT' || date(checklist.transitAt) ? 'IN_TRANSIT'
      : evidence.has('PICKED_UP') || job.pickup_at ? 'PICKED_UP'
      : evidence.has('HEADING_TO_PICKUP') || headingRecorded(job) ? 'HEADING_TO_PICKUP'
      : evidence.has('ASSIGNED') ? 'ASSIGNED' : 'AWAITING_CLAIM';
  }
  const index = stages.findIndex(([id]) => id === phase);
  const lastTransition = history.at(-1);
  const resumedAt = Object.prototype.hasOwnProperty.call(checklist, 'resumedAt') ? date(checklist.resumedAt)
    : lastTransition && (lastTransition.to_state === 'RESUMED' || lastTransition.from_state === 'HOLD') ? date(lastTransition.timestamp) : null;
  const resumeIsLatest = resumedAt && (!lastTransition || +new Date(resumedAt) >= +new Date(lastTransition.timestamp));
  const current = job.status === 'HOLD' || job.status === 'CANCELLED' || job.status === 'REJECTED'
    ? job.status : resumeIsLatest && ['PICKED_UP', 'IN_TRANSIT'].includes(job.status) ? 'RESUMED' : phase;
  const last = history.filter(event => event.to_state === current).at(-1);
  return {
    current, phase, label: ({ HOLD: 'On Hold', RESUMED: 'Resumed', CANCELLED: 'Cancelled', REJECTED: 'Rejected', AWAITING_CLAIM: 'Awaiting volunteer' } as Record<string, string>)[current] ?? stages.find(([id]) => id === phase)?.[1] ?? phase,
    timestamp: current === 'RESUMED' ? resumedAt : date(last?.timestamp) ??
      (current === 'DELIVERED' ? date(job.completed_at) : current === 'HEADING_TO_PICKUP' ? date(checklist.headingToPickupAt) : current === 'PICKED_UP' ? date(job.pickup_at) : current === 'IN_TRANSIT' ? date(checklist.transitAt) : null),
    steps: stages.map(([id, label], step) => {
      const recorded = history.find(event => event.to_state === id);
      const timestamp = date(recorded?.timestamp) ?? (id === 'HEADING_TO_PICKUP' ? date(checklist.headingToPickupAt) : id === 'PICKED_UP' ? date(job.pickup_at) : id === 'IN_TRANSIT' ? date(checklist.transitAt) : id === 'DELIVERED' && job.status === 'DELIVERED' ? date(job.completed_at) : null);
      const state: 'completed' | 'active' | 'pending' | 'blocked' = step < index || (step === index && (job.status === 'DELIVERED' || (stopped && job.status !== 'HOLD')))
        ? 'completed' : step === index ? job.status === 'HOLD' ? 'blocked' : 'active' : stopped ? 'blocked' : 'pending';
      return { id, label, state, timestamp };
    }),
    events: history.filter(event => ['HOLD', 'RESUMED', 'CANCELLED', 'REJECTED'].includes(event.to_state ?? '') || (event.from_state === 'HOLD' && ['PICKED_UP', 'IN_TRANSIT'].includes(event.to_state ?? ''))).map(event => ({
      state: event.from_state === 'HOLD' && ['PICKED_UP', 'IN_TRANSIT'].includes(event.to_state ?? '') ? 'RESUMED' : event.to_state!, timestamp: date(event.timestamp),
    })),
  };
}

export async function progressForJobs(tx: Pick<Tx, 'auditLog'>, jobs: Array<State & { id: string }>) {
  if (!jobs.length) return new Map<string, ReturnType<typeof deliveryProgress>>();
  const events = await tx.auditLog.findMany({ where: { entity_type: 'DELIVERY', entity_id: { in: jobs.map(job => job.id) }, to_state: { not: null } },
    select: { entity_id: true, from_state: true, to_state: true, timestamp: true }, orderBy: [{ timestamp: 'asc' }, { id: 'asc' }] });
  return new Map(jobs.map(job => [job.id, deliveryProgress(job, events.filter(event => event.entity_id === job.id))]));
}
