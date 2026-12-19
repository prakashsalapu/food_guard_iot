// @vitest-environment jsdom
import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { ForgotPasswordPage } from './ForgotPasswordPage';
import { authApi } from './api';

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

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
  fireEvent.change(password, { target: { value: 'new-password' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'different-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
  expect(await screen.findByText('Passwords do not match.')).toBeTruthy();
  expect(reset).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'new-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Reset password' }));
  await screen.findByText('Your password has been updated.');
  expect(reset).toHaveBeenCalledWith('new-password');
  expect(screen.getByRole('link', { name: 'Sign in' }).getAttribute('href')).toBe('/login');
});
