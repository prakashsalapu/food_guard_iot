import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { PermissionOnboarding, beginPermissionOnboarding } from './PermissionOnboarding';
import { useAuth } from '../auth/store';
import { accountClient } from '../auth/api';
import { enablePush } from './push';
import type { Role } from '../auth/contracts';
vi.mock('../auth/api', () => ({ accountClient: { patch: vi.fn(async () => ({})) } }));
vi.mock('./push', () => ({ enablePush: vi.fn(async () => undefined) }));
const storageKey = 'foodguard-permission-onboarding-participant';
function setup(role: Role = 'VOLUNTEER') {
  useAuth.setState({ user: { id: 'participant', role, approval: 'APPROVED', verified: true } });
  beginPermissionOnboarding('participant');
  return render(<MemoryRouter initialEntries={[`/${role.toLowerCase()}/dashboard`]}><PermissionOnboarding /></MemoryRouter>);
}
afterEach(() => { cleanup(); useAuth.setState({ user: null, accessToken: null }); localStorage.clear(); vi.restoreAllMocks(); vi.clearAllMocks(); });
it.each(['DONOR', 'ORPHANAGE', 'VOLUNTEER', 'ADMIN'] as const)('%s keeps optional contact sharing off and preserves skip persistence', async role => {
  const view = setup(role);
  await screen.findByRole('dialog', { name: 'Enable permissions' });
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  expect(!!screen.queryByText('Live delivery tracking')).toBe(role === 'VOLUNTEER');
  fireEvent.click(screen.getByRole('button', { name: 'Maybe later' }));
  expect(localStorage.getItem(storageKey)).toBe('done');
  expect(screen.queryByRole('dialog')).toBeNull();
  expect(accountClient.patch).not.toHaveBeenCalled();
  expect(enablePush).not.toHaveBeenCalled();
  view.unmount(); setup(role);
  expect(screen.queryByRole('dialog')).toBeNull();
});
it('changing the local toggle and choosing Maybe later never saves contact consent', async () => {
  setup(); await screen.findByRole('dialog');
  fireEvent.click(screen.getByRole('switch'));
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('true');
  expect(accountClient.patch).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Maybe later' }));
  expect(accountClient.patch).not.toHaveBeenCalled();
});
it.each([false, true])('requests actual browser permission flows and only saves explicit consent=%s', async consent => {
  Object.defineProperty(window, 'isSecureContext', { configurable: true, value: true });
  const gps = vi.fn((success: PositionCallback) => success({} as GeolocationPosition));
  Object.defineProperty(navigator, 'geolocation', { configurable: true, value: { getCurrentPosition: gps } });
  setup(); await screen.findByRole('dialog');
  if (consent) fireEvent.click(screen.getByRole('switch'));
  fireEvent.click(screen.getByRole('button', { name: 'Allow permissions & continue' }));
  await screen.findByRole('button', { name: /^Continue$/ });
  expect(gps).toHaveBeenCalledWith(expect.any(Function), expect.any(Function), expect.objectContaining({ enableHighAccuracy: true, timeout: 12000 }));
  expect(enablePush).toHaveBeenCalledTimes(1);
  if (consent) expect(accountClient.patch).toHaveBeenCalledWith('/me/contact-consent', { consent: true });
  else expect(accountClient.patch).not.toHaveBeenCalled();
  expect(localStorage.getItem(storageKey)).toBe('pending');
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
  await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  expect(localStorage.getItem(storageKey)).toBe('done');
});
