import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AccountSelectionPage, RegistrationPage } from './public-pages';
import { authApi } from './api';

vi.mock('./LocationSelector', () => ({
  LocationSelector: ({ onChange }: { onChange: (value: { address: string; point: { lat: number; lng: number } }) => void }) =>
    <button type="button" onClick={() => onChange({ address: 'Test address', point: { lat: 12, lng: 77 } })}>Select test location</button>,
}));

beforeEach(() => { sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });
function visit() {
  return render(<MemoryRouter initialEntries={['/register']}><Routes><Route path="/register" element={<AccountSelectionPage />} /><Route path="/register/:role" element={<RegistrationPage />} /><Route path="/:role/dashboard" element={<h1>Account dashboard</h1>} /></Routes></MemoryRouter>);
}
function selectRole(role: string) {
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(role, 'i') }));
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
}
async function verifyEmail() {
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  fireEvent.change(await screen.findByLabelText('Verification code digit 1 of 6'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  await screen.findByLabelText('Password', { exact: true });
}
function createPassword() {
  fireEvent.change(screen.getByLabelText('Password', { exact: true }), { target: { value: 'Secure-password1!' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Secure-password1!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
}

it.each([
  ['EMAIL_DISPOSABLE', 'Please use a genuine email address.', 'true'],
  ['EMAIL_CHECK_UNAVAILABLE', 'Email validation is temporarily unavailable. Please try again.', 'false'],
])('shows the correct registration error for %s', async (code, message, invalid) => {
  vi.spyOn(authApi, 'sendSignupCode').mockRejectedValue({ isAxiosError: true, response: { status: code === 'EMAIL_DISPOSABLE' ? 400 : 503, data: { code, message } } });
  visit(); selectRole('Volunteer');
  const email = screen.getByLabelText('Email address');
  fireEvent.change(email, { target: { value: 'test@mailinator.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  expect((await screen.findByRole('alert')).textContent).toBe(message);
  expect(email.getAttribute('aria-invalid')).toBe(invalid);
});

it.each(['Donor', 'Orphanage', 'Volunteer'])('keeps the selected %s role through email verification and password setup', async role => {
  const send = vi.spyOn(authApi, 'sendSignupCode').mockResolvedValue();
  const verify = vi.spyOn(authApi, 'verifySignupCode').mockResolvedValue();
  const password = vi.spyOn(authApi, 'setSignupPassword').mockResolvedValue();
  const register = vi.spyOn(authApi, 'register').mockResolvedValue({ accessToken: 'test', csrfToken: 'test', user: { id: '10000000-0000-4000-8000-000000000001', role: role.toUpperCase() as 'DONOR' | 'ORPHANAGE' | 'VOLUNTEER', approval: 'APPROVED', verified: true } });
  visit();
  expect((screen.getByRole('button', { name: /^Continue$/ }) as HTMLButtonElement).disabled).toBe(true);
  expect(screen.queryByLabelText('Email address')).toBeNull();
  selectRole(role);
  expect(screen.getByText(`${role} account`)).toBeTruthy();
  await verifyEmail();
  createPassword();
  await screen.findByRole('link', { name: 'Change role' });
  expect(await screen.findByText(`${role} account`)).toBeTruthy();
  expect(screen.queryByRole('radio', { name: /Donor/i })).toBeNull();
  expect(send).toHaveBeenCalledWith('new@example.com');
  expect(verify).toHaveBeenCalledWith('123456');
  expect(password).toHaveBeenCalledWith('Secure-password1!');
  expect(JSON.stringify(sessionStorage)).not.toContain('secure-password');
  fireEvent.change(screen.getByLabelText('Display name'), { target: { value: 'Test adult' } });
  fireEvent.change(screen.getByLabelText('Mobile Number'), { target: { value: '9876543210' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(await screen.findByRole('button', { name: 'Select test location' }));
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  fireEvent.click(await screen.findByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByText('Account dashboard');
  expect(register).toHaveBeenCalledWith(expect.objectContaining({ role: role.toUpperCase(), email: 'new@example.com' }));
});

it('allows a role change during and after verification without repeating it', async () => {
  const send = vi.spyOn(authApi, 'sendSignupCode').mockResolvedValue();
  const verify = vi.spyOn(authApi, 'verifySignupCode').mockResolvedValue();
  vi.spyOn(authApi, 'setSignupPassword').mockResolvedValue();
  visit(); selectRole('Donor');
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  await screen.findByLabelText('Verification code digit 1 of 6');
  fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
  selectRole('Orphanage');
  expect(screen.getByLabelText('Verification code digit 1 of 6')).toBeTruthy();
  fireEvent.change(screen.getByLabelText('Verification code digit 1 of 6'), { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  await screen.findByLabelText('Password', { exact: true });
  fireEvent.click(screen.getByRole('button', { name: 'Change role' }));
  selectRole('Volunteer');
  expect(screen.getByLabelText('Password', { exact: true })).toBeTruthy();
  createPassword();
  await screen.findByRole('link', { name: 'Change role' });
  expect(await screen.findByText('Volunteer account')).toBeTruthy();
  fireEvent.click(screen.getByRole('link', { name: 'Change role' }));
  selectRole('Donor');
  expect(await screen.findByText('Donor account')).toBeTruthy();
  expect(send).toHaveBeenCalledTimes(1);
  expect(verify).toHaveBeenCalledTimes(1);
});

it('restores the selected role and verified email after navigating away', async () => {
  vi.spyOn(authApi, 'sendSignupCode').mockResolvedValue();
  const verify = vi.spyOn(authApi, 'verifySignupCode').mockResolvedValue();
  const first = visit(); selectRole('Orphanage'); await verifyEmail();
  first.unmount();
  visit();
  expect((screen.getByRole('radio', { name: /Orphanage/i }) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
  expect(screen.getByLabelText('Password', { exact: true })).toBeTruthy();
  expect(verify).toHaveBeenCalledTimes(1);
});
