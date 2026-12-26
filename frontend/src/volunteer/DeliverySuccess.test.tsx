import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AxiosHeaders } from 'axios';
import { DeliveryCompletionBoundary } from './DeliverySuccess';
import { ActivePage, DemoVolunteerHandover } from './Delivery';
import { deliveryApi, refreshDeliveries, type Delivery } from './api';

vi.mock('./Board', () => ({ useActive: () => ({ data: { data: [] }, isPending: false, isError: false }), useDelivery: vi.fn() }));
vi.mock('./api', async original => {
  const actual = await original<typeof import('./api')>();
  return { ...actual, deliveryApi: { ...actual.deliveryApi, handover: vi.fn() }, refreshDeliveries: vi.fn(async () => {}) };
});
const delivery = { id: '6e2c9e8c-5c7b-4cb4-9299-1dc513aa4cf9', description: 'Fresh meals', quantity: '8', unit: 'KG', status: 'IN_TRANSIT', version: 3, useBy: '2030-01-01T00:00:00Z', iotRequired: false, recipientName: 'Hope home', permittedActions: ['volunteer-receipt'] } as Delivery;
let client: QueryClient;
beforeEach(() => {
  client = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  Object.defineProperty(navigator, 'onLine', { configurable: true, value: true });
  Object.defineProperty(HTMLDialogElement.prototype, 'showModal', { configurable: true, value() { this.setAttribute('open', ''); } });
  Object.defineProperty(HTMLDialogElement.prototype, 'close', { configurable: true, value() { this.removeAttribute('open'); } });
  vi.mocked(deliveryApi.handover).mockResolvedValue({ data: { data: { id: delivery.id, status: 'DELIVERED' } }, status: 200, statusText: 'OK', headers: {}, config: { headers: new AxiosHeaders() } });
});
afterEach(() => { cleanup(); client.clear(); vi.clearAllMocks(); });
function setup(arrivalAllowed = true) {
  return render(<QueryClientProvider client={client}><MemoryRouter><Routes><Route path="/" element={<DeliveryCompletionBoundary><DemoVolunteerHandover delivery={delivery} arrivalAllowed={arrivalAllowed} /><p>No active delivery</p></DeliveryCompletionBoundary>} /><Route path="/volunteer/tasks" element={<p>Available tasks</p>} /></Routes></MemoryRouter></QueryClientProvider>);
}
function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Verify delivery OTP' }));
  fireEvent.change(screen.getByLabelText('Verification code digit 1 of 6'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Confirm delivery' }));
}
it('shows actual delivery details only after server confirmation and survives refresh invalidation', async () => {
  let resolve!: (value: Awaited<ReturnType<typeof deliveryApi.handover>>) => void;
  const response = await deliveryApi.handover(delivery.id, 'volunteer-receipt', 'fixture', { otp: '123456' });
  vi.mocked(deliveryApi.handover).mockClear().mockImplementation(() => new Promise(done => { resolve = done; }));
  setup(); submit();
  expect(screen.queryByText('Delivery successful!')).toBeNull();
  await waitFor(() => expect(deliveryApi.handover).toHaveBeenCalledWith(delivery.id, 'volunteer-receipt', expect.any(String), { otp: '123456' }));
  resolve(response);
  await screen.findByText('Delivery successful!');
  expect(screen.getByText('Fresh meals')).toBeTruthy();
  expect(screen.getByText('Hope home')).toBeTruthy();
  expect(screen.queryByText('No active delivery')).toBeNull();
  const seal = document.querySelector('.delivery-success__seal');
  await client.invalidateQueries();
  expect(document.querySelector('.delivery-success__seal')).toBe(seal);
  expect(refreshDeliveries).toHaveBeenCalled();
  fireEvent.click(screen.getByRole('link', { name: /Browse available tasks/ }));
  expect(screen.getByText('Available tasks')).toBeTruthy();
  expect(screen.queryByText('Delivery successful!')).toBeNull();
});
it('does not celebrate an incorrect OTP or failed completion', async () => {
  vi.mocked(deliveryApi.handover).mockRejectedValue(new Error('Invalid OTP'));
  setup(); submit();
  await waitFor(() => expect(refreshDeliveries).toHaveBeenCalled());
  expect(screen.queryByText('Delivery successful!')).toBeNull();
});
it('retains confirmation when a socket removes the active delivery before the HTTP response', async () => {
  let resolve!: (value: Awaited<ReturnType<typeof deliveryApi.handover>>) => void;
  vi.mocked(deliveryApi.handover).mockImplementation(() => new Promise(done => { resolve = done; }));
  function Fixture({ active }: { active: boolean }) {
    return <QueryClientProvider client={client}><MemoryRouter><DeliveryCompletionBoundary>{active ? <DemoVolunteerHandover delivery={delivery} arrivalAllowed /> : <p>No active delivery</p>}</DeliveryCompletionBoundary></MemoryRouter></QueryClientProvider>;
  }
  const view = render(<Fixture active />);
  submit();
  await waitFor(() => expect(deliveryApi.handover).toHaveBeenCalled());
  view.rerender(<Fixture active={false} />);
  resolve({ data: { data: { id: delivery.id, status: 'DELIVERED' } } } as never);
  await screen.findByText('Delivery successful!');
  expect(screen.queryByText('No active delivery')).toBeNull();
});
it('preserves GPS and six-digit OTP gates', () => {
  setup(false);
  expect(screen.getByRole('button', { name: 'Verify delivery OTP' }).hasAttribute('disabled')).toBe(true);
  expect(deliveryApi.handover).not.toHaveBeenCalled();
});
it('does not treat a different delivery response as this completion', async () => {
  vi.mocked(deliveryApi.handover).mockResolvedValue({ data: { data: { id: 'other', status: 'DELIVERED' } } } as never);
  setup(); submit();
  await waitFor(() => expect(refreshDeliveries).toHaveBeenCalled());
  expect(screen.queryByText('Delivery successful!')).toBeNull();
});
it('keeps the normal empty state on a fresh visit', () => {
  render(<MemoryRouter><ActivePage /></MemoryRouter>);
  expect(screen.getByText('No active delivery')).toBeTruthy();
  expect(screen.queryByText('Delivery successful!')).toBeNull();
});
