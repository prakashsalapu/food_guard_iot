export type ProgressStep = { id: string; label: string; state: string; timestamp: string | null };
export function trackingSteps(status: string, steps: ProgressStep[]) {
  return steps.map(step => step.id === 'DELIVERED' ? { ...step, state: status === 'DELIVERED' ? 'completed' : 'pending', timestamp: status === 'DELIVERED' ? step.timestamp : null } : step);
}
export function countdown(milliseconds: number) {
  const seconds = Number.isFinite(milliseconds) ? Math.max(0, Math.ceil(milliseconds / 1000)) : 0;
  return `${String(Math.floor(seconds / 60)).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`;
}
