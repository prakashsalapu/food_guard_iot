import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, act } from '@testing-library/react';
import { DeliveryProgress, DeliveryContact, NavigationButtons } from './Enhancements';
import { contactLinks, navigationLink } from './links';
import { ExpiryCountdown } from '../food/ExpiryCountdown';
import type { Delivery } from '../volunteer/api';
import { useAuth } from '../auth/store';
afterEach(() => { cleanup(); vi.useRealTimers(); });
const delivery = { id: 'delivery', status: 'ASSIGNED', quantity: '1', unit: 'KG', useBy: '2026-12-17T10:00:00Z', permittedActions: [] } as unknown as Delivery;
type Progress = NonNullable<Delivery['progress']>;
const stageLabels = [
  ['ASSIGNED', 'Accepted'], ['HEADING_TO_PICKUP', 'Heading to Pickup'],
  ['PICKED_UP', 'Picked Up'], ['IN_TRANSIT', 'In Transit'], ['DELIVERED', 'Delivered'],
] as const;
function progressFixture(current: string, phase: string, label: string, states: Progress['steps'][number]['state'][]): Progress {
  return { current, phase, label, timestamp: null, events: [], steps: stageLabels.map(([id, text], index) => ({ id, label: text, state: states[index]!, timestamp: null })) };
}
it('navigation uses exact saved coordinates including zero and rejects invalid points', () => {
  render(<NavigationButtons delivery={{ ...delivery, pickupLat: 0, pickupLng: 0, dropoffLat: 17.6868, dropoffLng: 83.2185 }} />);
  expect(screen.getByText('Navigate to pickup').getAttribute('href')).toContain('destination=0%2C0');
  expect(screen.getByText('Navigate to delivery').getAttribute('href')).toContain('17.6868%2C83.2185');
  expect(navigationLink(undefined, 2)).toBeNull(); expect(navigationLink(91, 0)).toBeNull(); expect(navigationLink(NaN, 0)).toBeNull();
});
it('cancelled legacy records show blocked future steps without invented timestamps', () => {
  const progress = progressFixture('CANCELLED', 'AWAITING_CLAIM', 'Cancelled', ['blocked', 'blocked', 'blocked', 'blocked', 'blocked']);
  render(<DeliveryProgress delivery={{ ...delivery, status: 'CANCELLED', progress }} />);
  expect(screen.getByText('Cancelled')).toBeTruthy();
  expect(document.querySelectorAll('[data-state="blocked"]')).toHaveLength(5);
  expect(document.querySelector('time')).toBeNull();
});
it('contacts appear only when provided by the authorized server response and requested by the user', () => {
  useAuth.setState({ user: { role: 'VOLUNTEER' } as never });
  const { rerender } = render(<DeliveryContact delivery={delivery} />);
  expect(screen.queryByText('Call')).toBeNull();
  rerender(<DeliveryContact delivery={{ ...delivery, donorContact: '+919000000001' }} />);
  expect(screen.getByText('Call').getAttribute('href')).toBe('tel:+919000000001');
  expect(screen.getByText('WhatsApp').getAttribute('href')).toBe('https://wa.me/919000000001');
  rerender(<DeliveryContact delivery={{ ...delivery, status: 'CANCELLED' }} />);
  expect(screen.queryByText('Call')).toBeNull();
  expect(contactLinks('javascript:alert(1)')).toBeNull();
  expect(contactLinks('1234567')?.whatsapp).toBeNull();
});
it('countdown crosses expiry live without claiming safety', () => {
  vi.useFakeTimers(); vi.setSystemTime(new Date('2026-12-16T10:00:00Z'));
  render(<ExpiryCountdown useBy="2026-12-16T10:00:01Z" />);
  expect(screen.getByText(/Urgent/).title).toContain('does not establish food safety');
  act(() => vi.advanceTimersByTime(1000));
  expect(screen.getByText('Declared use-by time passed')).toBeTruthy();
});

it('renders the backend projection for legacy transit, hold, resume and delivered states', () => {
  const { rerender } = render(<DeliveryProgress delivery={{ ...delivery, progress: progressFixture('IN_TRANSIT', 'IN_TRANSIT', 'In Transit', ['completed', 'completed', 'completed', 'active', 'pending']) }} />);
  expect(document.querySelectorAll('[data-state="completed"]')).toHaveLength(3);
  expect(document.querySelectorAll('[data-state="active"]')).toHaveLength(1);
  expect(screen.getByText('Headed to pickup').closest('li')?.dataset.state).toBe('completed');
  expect(document.querySelector('time')).toBeNull();
  rerender(<DeliveryProgress delivery={{ ...delivery, progress: progressFixture('HOLD', 'PICKED_UP', 'On Hold', ['completed', 'completed', 'blocked', 'blocked', 'blocked']) }} />);
  expect(screen.getByText('On Hold')).toBeTruthy();
  expect(screen.getByText('In Transit').closest('li')?.dataset.state).toBe('blocked');
  rerender(<DeliveryProgress delivery={{ ...delivery, progress: progressFixture('RESUMED', 'PICKED_UP', 'Resumed', ['completed', 'completed', 'active', 'pending', 'pending']) }} />);
  expect(screen.getByText('Resumed')).toBeTruthy();
  expect(screen.getByText('Picked Up').closest('li')?.getAttribute('aria-current')).toBe('step');
  rerender(<DeliveryProgress delivery={{ ...delivery, progress: progressFixture('DELIVERED', 'DELIVERED', 'Delivered', ['completed', 'completed', 'completed', 'completed', 'completed']) }} />);
  expect(document.querySelectorAll('[data-state="completed"]')).toHaveLength(5);
  expect(document.querySelectorAll('[aria-label="Delivery progress"]')).toHaveLength(1);
});

it('ETA uses a calculated road route from live GPS and does not invent arrival from pickup alone', async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date('2026-12-17T10:00:00Z'));
  const { RouteEstimate } = await import('./roadRoute');
  const route = { distanceM: 1200, durationSeconds: 300, lines: [], source: 'pickup' as const, destination: 'dropoff' as const, calculatedAt: '2026-12-17T10:00:00Z', locationCapturedAt: '2026-12-17T10:00:00Z' };
  const { rerender } = render(<RouteEstimate route={route} />);
  expect(document.querySelector('time')).toBeNull();
  rerender(<RouteEstimate route={{ ...route, source: 'volunteer', destination: 'pickup' }} />);
  expect(document.querySelector('time')?.dateTime).toBe('2026-12-17T10:05:00.000Z');
  expect(screen.getByText('Distance to pickup')).toBeTruthy();
  expect(screen.getByText('1.2 km')).toBeTruthy();
});
