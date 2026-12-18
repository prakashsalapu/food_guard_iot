import { afterEach, expect, it, vi } from 'vitest';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import type { Job } from '../volunteer/api';
import { DeliverySummary, DeliverySummaryList, isCurrentDelivery } from './DeliverySummary';
vi.mock('./roadRoute', async importOriginal => ({ ...await importOriginal<object>(), useRoadRoute: () => ({ data: undefined }) }));
const date = Date.parse('2026-12-17T12:00:00Z');
const job = (status: Job['status'], useBy = new Date(date + 3600000).toISOString()): Job => ({ id: status, status, useBy, category: 'COOKED', description: status, quantity: '2', unit: 'KG', version: 1, distanceM: null, createdAt: new Date(date).toISOString() });
afterEach(() => { cleanup(); vi.useRealTimers(); });
it.each(['ASSIGNED', 'PICKED_UP', 'IN_TRANSIT', 'HOLD'] as const)('keeps unexpired %s without changing its state', status => {
  expect(isCurrentDelivery(job(status), date)).toBe(true);
  expect(isCurrentDelivery(job(status, new Date(date - 1).toISOString()), date)).toBe(false);
});
it.each(['CANCELLED', 'REJECTED', 'DELIVERED', 'AWAITING_CLAIM'] as const)('excludes inactive %s', status => expect(isCurrentDelivery(job(status), date)).toBe(false));
it('closes the dashboard summary at its declared deadline without a socket event', () => {
  vi.useFakeTimers(); vi.setSystemTime(date);
  render(<MemoryRouter><DeliverySummaryList deliveries={[job('ASSIGNED', new Date(date + 1000).toISOString())]} role="donor" /></MemoryRouter>);
  expect(screen.getByRole('link', { name: 'Track Delivery' }).getAttribute('href')).toBe('/donor/deliveries/ASSIGNED');
  act(() => { vi.advanceTimersByTime(1100); });
  expect(screen.getByText('No active deliveries')).toBeTruthy();
  expect(screen.queryByRole('link', { name: 'Track Delivery' })).toBeNull();
  expect(screen.getByRole('link', { name: 'Safety & expired delivery review' }).getAttribute('href')).toBe('/donor/deliveries?view=review');
});
it('animates the same stage elements from actual status updates and uses exact volunteer IDs', () => {
  const view = render(<MemoryRouter><DeliverySummary delivery={job('ASSIGNED')} role="volunteer" now={date} /></MemoryRouter>);
  const step = within(screen.getByRole('list', { name: 'Delivery progress' })).getByText('In Transit').closest('li');
  expect(step?.dataset.state).toBe('pending');
  view.rerender(<MemoryRouter><DeliverySummary delivery={{ ...job('IN_TRANSIT'), id: 'ASSIGNED' }} role="volunteer" now={date} /></MemoryRouter>);
  expect(within(screen.getByRole('list', { name: 'Delivery progress' })).getByText('In Transit').closest('li')).toBe(step);
  expect(step?.dataset.state).toBe('current');
  expect(within(screen.getByRole('list', { name: 'Delivery progress' })).getByText('Picked Up').closest('li')?.dataset.state).toBe('completed');
  expect(screen.getByRole('link', { name: 'Track Delivery' }).getAttribute('href')).toBe('/volunteer/delivery?id=ASSIGNED');
});
it('keeps legitimate holds blocked and never pulses them as moving', () => {
  const held = { ...job('HOLD'), progress: { current: 'HOLD', phase: 'IN_TRANSIT', label: 'On Hold', timestamp: null, steps: [], events: [] } };
  const { container } = render(<MemoryRouter><DeliverySummary delivery={held} role="orphanage" now={date} /></MemoryRouter>);
  expect(within(screen.getByRole('list', { name: 'Delivery progress' })).getByText('In Transit').closest('li')?.dataset.state).toBe('blocked');
  expect(container.querySelector('[data-state="current"]')).toBeNull();
  expect(screen.getByText('ETA: Paused for safety review')).toBeTruthy();
});
