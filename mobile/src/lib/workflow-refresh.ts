type WorkflowEvent = { ownerId?: string } | undefined;
type Listener = (event?: WorkflowEvent) => void;
type WorkflowSocket = { connected?: boolean; on(event: string, listener: Listener): unknown; off(event: string, listener: Listener): unknown };

// Location updates have their own tracking path and must not reload dashboards.
const events = ['delivery-updated', 'donation-updated', 'availability-changed', 'notification-created', 'connect'] as const;

export function subscribeWorkflowRefresh(socket: WorkflowSocket, ownerId: string, refresh: () => void, delay = 300) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const schedule: Listener = event => {
    if (event?.ownerId && event.ownerId !== ownerId) return;
    if (timer) return;
    timer = setTimeout(() => { timer = undefined; refresh(); }, delay);
  };
  for (const event of events) socket.on(event, schedule);
  if (socket.connected) schedule();
  return () => {
    if (timer) clearTimeout(timer);
    for (const event of events) socket.off(event, schedule);
  };
}
