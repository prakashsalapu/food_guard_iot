export type NotificationRecord = { id: string; kind: string; resourceId: string; createdAt: string; readAt: string | null; availability?: string | null; content?: { title: string; description: string } };
const known: Record<string, [string, string, 'green' | 'blue' | 'orange' | 'red' | 'purple' | 'teal' | 'grey']> = {
  DONATION_AVAILABLE: ['Food available nearby', 'A donation is available to view.', 'teal'],
  FOOD_REQUIREMENT_AVAILABLE: ['Food requested nearby', 'An organization needs food.', 'teal'],
  FOOD_REQUIREMENT_URGENT: ['Urgent food request nearby', 'An organization urgently needs food.', 'orange'],
  FOOD_REQUIREMENT_ACCEPTED: ['Your food request has been accepted.', 'A donor has agreed to fulfil your request.', 'green'],
  FOOD_REQUIREMENT_UNAVAILABLE: ['This food request is no longer available.', 'Another donor has accepted this request.', 'grey'],
  DONATION_RESERVED: ['Food reserved', 'A donation has been reserved.', 'green'],
  DELIVERY_AVAILABLE: ['Delivery task available', 'A delivery task is available to view.', 'blue'],
  DELIVERY_CLAIMED: ['Volunteer assigned', 'A volunteer has claimed the delivery.', 'blue'],
  DELIVERY_RECEIPT_CONFIRMED: ['Delivery received', 'The orphanage has confirmed receipt of the delivery.', 'green'],
  PICKUP: ['Food picked up', 'The pickup has been recorded.', 'green'],
  RECEIPT: ['Delivery completed', 'The delivery receipt has been recorded.', 'green'],
  REJECT: ['Delivery rejected', 'A delivery was rejected.', 'red'],
};
export function notificationPresentation(item: NotificationRecord) {
  const normalized = item.kind.toUpperCase();
  const fallback = item.kind.replace(/[_-]+/g, ' ').trim().toLowerCase();
  const info = known[normalized] ?? [fallback ? fallback[0].toUpperCase() + fallback.slice(1) : 'Notification', 'Open to view details.', /CRITICAL|REJECT|CANCEL/.test(normalized) ? 'red' : /HOLD|WARNING|ALERT|PENDING/.test(normalized) ? 'orange' : /DEVICE|MONITOR/.test(normalized) ? 'purple' : 'grey'];
  const title = item.availability === 'ALREADY_RESERVED' ? 'Donation Already Reserved' : item.availability === 'ALREADY_ASSIGNED' ? 'Delivery Already Assigned' : item.content?.title ?? info[0];
  return { title, description: item.content?.description ?? info[1], tone: info[2], action: normalized.startsWith('FOOD_REQUIREMENT_') ? 'View food request' : normalized.includes('DELIVERY') ? 'View delivery' : 'View details' };
}
export function notificationDay(value: string, now: Date) {
  const time = Date.parse(value);
  if (!Number.isFinite(time)) return 'Earlier';
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
  const yesterday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1).getTime();
  return time >= today ? 'Today' : time >= yesterday ? 'Yesterday' : 'Earlier';
}
export function notificationAge(value: string, now: number) {
  const time = Date.parse(value); if (!Number.isFinite(time)) return 'Time unavailable';
  const seconds = Math.max(0, Math.floor((now - time) / 1000));
  if (seconds < 60) return 'Just now'; if (seconds < 3600) return Math.floor(seconds / 60) + ' min ago'; if (seconds < 86400) return Math.floor(seconds / 3600) + ' hr ago';
  const days = Math.floor(seconds / 86400); return days < 7 ? `${days} ${days === 1 ? 'day' : 'days'} ago` : new Intl.DateTimeFormat('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }).format(new Date(time));
}
