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
  const input = await screen.findByLabelText('Verification code');
  expect(send).toHaveBeenCalledOnce();
  fireEvent.change(input, { target: { value: '123456' } });
  fireEvent.click(screen.getByRole('button', { name: 'Verify and continue' }));
  await waitFor(() => expect(verify).toHaveBeenCalledWith('123456'));
});
