// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { authApi } from './api';
import { useAuth } from './store';

afterEach(() => { cleanup(); vi.restoreAllMocks(); useAuth.setState({ user: null }); });

it('prefills the email entered on the sign-in page', () => {
  const { container } = render(<MemoryRouter initialEntries={[{ pathname: '/forgot-password', state: { email: 'person@example.com' } }]}><ForgotPasswordPage /></MemoryRouter>);
  expect(container.querySelector('.auth-experience--recovery')).toBeTruthy();
  expect(screen.getByLabelText('Email address')).toHaveProperty('value', 'person@example.com');
});

it('prefills the registered email for a signed-in user and keeps it editable', async () => {
  const user = { id: 'e59bbf92-24bc-4ee8-bdfc-e23e3de8148f', role: 'DONOR' as const, approval: 'APPROVED' as const, verified: true };
  useAuth.setState({ user });
  vi.spyOn(authApi, 'currentUser').mockResolvedValue({ ...user, email: 'registered@example.com' });
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  const email = screen.getByLabelText('Email address');
  await waitFor(() => expect(email).toHaveProperty('value', 'registered@example.com'));
  fireEvent.change(email, { target: { value: 'other@example.com' } });
  expect(email).toHaveProperty('value', 'other@example.com');
});

it('uses the generic email response, verifies the OTP and resets a matching password', async () => {
  const send = vi.spyOn(authApi, 'sendResetCode').mockResolvedValue();
  const verify = vi.spyOn(authApi, 'verifyResetCode').mockResolvedValue();
  const reset = vi.spyOn(authApi, 'completePasswordReset').mockResolvedValue();
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'User@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }));
  const first = await screen.findByLabelText('Verification code digit 1 of 6');
  await waitFor(() => expect((first as HTMLInputElement).matches(':disabled')).toBe(false));
  expect(send).toHaveBeenCalledWith('user@example.com');
  expect(screen.getByText(/If an eligible account exists/)).toBeTruthy();
  fireEvent.paste(first, { clipboardData: { getData: () => '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  const password = await screen.findByLabelText('New password');
  expect(verify).toHaveBeenCalledWith('123456');
  fireEvent.change(password, { target: { value: 'New-password1!' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'Different-password1!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
  expect(await screen.findByText('Passwords do not match.')).toBeTruthy();
  expect(reset).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'New-password1!' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
  await screen.findByText('Your password has been updated.');
  expect(reset).toHaveBeenCalledWith('New-password1!');
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
});

it('shows a disposable email error inline', async () => {
  vi.spyOn(authApi, 'sendResetCode').mockRejectedValue({ isAxiosError: true, response: { data: { code: 'EMAIL_DISPOSABLE', message: 'Please use a genuine email address.' } } });
  render(<MemoryRouter><ForgotPasswordPage /></MemoryRouter>);
  const email = screen.getByLabelText('Email address');
  fireEvent.change(email, { target: { value: 'person@mailinator.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send OTP' }));
  expect(await screen.findByRole('alert')).toHaveProperty('textContent', 'Please use a genuine email address.');
  expect(email.getAttribute('aria-invalid')).toBe('true');
});
