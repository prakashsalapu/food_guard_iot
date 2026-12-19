// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { EmailVerificationBanner } from './EmailVerificationBanner';
import { authApi } from './api';

beforeEach(() => { vi.restoreAllMocks(); });

it('sends a code and submits it for verification', async () => {
  const send = vi.spyOn(authApi, 'sendAccountCode').mockResolvedValue();
  const verify = vi.spyOn(authApi, 'verifyAccountCode').mockResolvedValue();
  render(<EmailVerificationBanner />);
  fireEvent.click(screen.getByRole('button', { name: 'Send verification code' }));
  const input = await screen.findByLabelText('Verification code digit 1 of 6');
  await waitFor(() => expect((input as HTMLInputElement).matches(':disabled')).toBe(false));
  expect(send).toHaveBeenCalledOnce();
  expect(screen.getByRole('button', { name: 'Verify and continue' }).hasAttribute('disabled')).toBe(true);
  fireEvent.paste(input, { clipboardData: { getData: () => '123456' } });
  expect(screen.getAllByRole('textbox')).toHaveLength(6);
  expect(screen.getAllByRole('textbox').map(box => (box as HTMLInputElement).value)).toEqual(['1', '2', '3', '4', '5', '6']);
  fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
  await waitFor(() => expect(verify).toHaveBeenCalledWith('123456'));
});
