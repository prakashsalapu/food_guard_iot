import React from 'react';
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen, act, fireEvent } from '@testing-library/react';
import { DeliveryTimeline, DeliveryContact, NavigationButtons } from './Enhancements';
import { contactLinks, navigationLink } from './links';
import { ExpiryCountdown } from '../food/ExpiryCountdown';
import type { Delivery } from '../volunteer/api';
import { useAuth } from '../auth/store';
afterEach(() => { cleanup(); vi.useRealTimers(); });
const delivery = { id: 'delivery', status: 'ASSIGNED', quantity: '1', unit: 'KG', useBy: '2026-12-17T10:00:00Z', permittedActions: [] } as unknown as Delivery;
it('navigation uses exact saved coordinates including zero and rejects invalid points', () => {
  render(<NavigationButtons delivery={{ ...delivery, pickupLat: 0, pickupLng: 0, dropoffLat: 17.6868, dropoffLng: 83.2185 }} />);
  expect(screen.getByText('Navigate to pickup').getAttribute('href')).toContain('destination=0%2C0');
  expect(screen.getByText('Navigate to delivery').getAttribute('href')).toContain('17.6868%2C83.2185');
  expect(navigationLink(undefined, 2)).toBeNull(); expect(navigationLink(91, 0)).toBeNull(); expect(navigationLink(NaN, 0)).toBeNull();
});
it('timeline displays recorded cancellation and never invents pickup, transit or receipt', () => {
  render(<DeliveryTimeline delivery={{ ...delivery, status: 'CANCELLED', timeline: [
    { id: 'a', to_state: 'AVAILABLE', timestamp: '2026-12-16T10:00:00Z' },
    { id: 'b', to_state: 'CANCELLED', timestamp: '2026-12-16T11:00:00Z' },
  ] }} />);
  expect(screen.getByText('Published')).toBeTruthy(); expect(screen.getByText('Cancelled')).toBeTruthy();
  expect(screen.queryByText('Picked up')).toBeNull(); expect(screen.queryByText('Receipt confirmed')).toBeNull(); expect(screen.queryByText('In transit')).toBeNull();
  expect(document.querySelector('time')?.dateTime).toBe('2026-12-16T10:00:00Z');
});
it('contacts appear only when provided by the authorized server response and requested by the user', () => {
  useAuth.setState({ user: { role: 'VOLUNTEER' } as never });
  const { rerender } = render(<DeliveryContact delivery={delivery} />);
  expect(screen.queryByText('Call')).toBeNull();
  rerender(<DeliveryContact delivery={{ ...delivery, donorContact: '+919000000001' }} />);
  expect(screen.queryByText('Call')).toBeNull();
  fireEvent.click(screen.getByText('Show contact options'));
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
