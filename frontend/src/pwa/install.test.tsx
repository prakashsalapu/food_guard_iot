import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useLayoutEffect } from 'react';
import { AppSettings } from './Settings';

vi.mock('../auth/api', () => ({ accountClient: { get: vi.fn(async () => ({ data: { data: { consent: false } } })) } }));
vi.mock('./push', () => ({ disablePush: vi.fn(), enablePush: vi.fn(), pushConfigured: false, pushOptedIn: () => false }));
vi.mock('./notification-sound', () => ({ notificationSoundEnabled: () => false, setNotificationSound: vi.fn(), unlockNotificationAudio: vi.fn() }));

function settings() {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(<QueryClientProvider client={client}><AppSettings section="notifications" /></QueryClientProvider>);
}
function installEvent() {
  const prompt = vi.fn(async () => {});
  const event = Object.assign(new Event('beforeinstallprompt', { cancelable: true }), { prompt, userChoice: Promise.resolve({ outcome: 'dismissed' }) });
  window.dispatchEvent(event);
  return { event, prompt };
}
afterEach(() => { cleanup(); window.dispatchEvent(new Event('appinstalled')); });

it('retains the browser event and prompts once after the user chooses to install', async () => {
  const { event, prompt } = installEvent();
  expect(event.defaultPrevented).toBe(true);
  settings();
  fireEvent.click(screen.getByRole('button', { name: 'Install FoodGuard' }));
  expect(prompt).toHaveBeenCalledOnce();
  await waitFor(() => expect(screen.queryByRole('button', { name: 'Install FoodGuard' })).toBeNull());
});

it('clears a stale prompt even if installation happens before settings opens', () => {
  installEvent();
  window.dispatchEvent(new Event('appinstalled'));
  settings();
  expect(screen.queryByRole('button', { name: 'Install FoodGuard' })).toBeNull();
  expect(screen.getByText(/Install FoodGuard from your browser menu/)).toBeTruthy();
});

it('shows an install event received between render and subscribing to updates', () => {
  function BrowserPrompt() { useLayoutEffect(() => { installEvent(); }, []); return null; }
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(<QueryClientProvider client={client}><AppSettings section="notifications" /><BrowserPrompt /></QueryClientProvider>);
  expect(screen.getByRole('button', { name: 'Install FoodGuard' })).toBeTruthy();
});
