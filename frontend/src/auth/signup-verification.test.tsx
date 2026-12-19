import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { AccountSelectionPage, RegistrationPage } from './public-pages';
import { authApi } from './api';

beforeEach(() => { sessionStorage.clear(); });
afterEach(() => { cleanup(); vi.restoreAllMocks(); sessionStorage.clear(); });
it('verifies the email before accepting a password and showing roles', async () => {
  const send = vi.spyOn(authApi, 'sendSignupCode').mockResolvedValue();
  const verify = vi.spyOn(authApi, 'verifySignupCode').mockResolvedValue();
  const password = vi.spyOn(authApi, 'setSignupPassword').mockResolvedValue();
  render(<MemoryRouter initialEntries={['/register']}><Routes><Route path="/register" element={<AccountSelectionPage />} /><Route path="/register/:role" element={<RegistrationPage />} /></Routes></MemoryRouter>);
  expect(screen.queryByLabelText('Password')).toBeNull();
  fireEvent.change(screen.getByLabelText('Email address'), { target: { value: 'new@example.com' } });
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  fireEvent.change(await screen.findByLabelText('Verification code'), { target: { value: '123456' } });
  expect(send).toHaveBeenCalledWith('new@example.com');
  fireEvent.click(screen.getByRole('button', { name: 'Verify code' }));
  fireEvent.change(await screen.findByLabelText('Password', { exact: true }), { target: { value: 'secure-password' } });
  fireEvent.change(screen.getByLabelText('Confirm password'), { target: { value: 'secure-password' } });
  fireEvent.click(screen.getByRole('button', { name: 'Continue' }));
  expect(await screen.findByRole('radio', { name: /Donor/ })).toBeTruthy();
  expect(verify).toHaveBeenCalledWith('123456');
  expect(password).toHaveBeenCalledWith('secure-password');
  expect(sessionStorage.getItem('foodguard-signup-email')).toBe('new@example.com');
  expect(JSON.stringify(sessionStorage)).not.toContain('secure-password');
});
