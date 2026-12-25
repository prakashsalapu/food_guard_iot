import { act, fireEvent, render, screen, cleanup } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ThemeProvider } from './ThemeProvider';
import { Appearance } from './Appearance';

let dark = false;
let listener: (() => void) | undefined;
beforeEach(() => {
  localStorage.clear(); dark = false; listener = undefined;
  vi.stubGlobal('matchMedia', vi.fn(() => ({ get matches() { return dark; }, addEventListener: (_: string, callback: () => void) => { listener = callback; }, removeEventListener: () => { listener = undefined; } })));
});
afterEach(() => { cleanup(); localStorage.clear(); delete document.documentElement.dataset.theme; vi.unstubAllGlobals(); });
const mount = () => render(<ThemeProvider><Appearance /></ThemeProvider>);

it('defaults to system and follows live system changes', () => {
  mount();
  expect((screen.getByLabelText(/system default/i) as HTMLInputElement).checked).toBe(true);
  expect(document.documentElement.dataset.theme).toBe('light');
  act(() => { dark = true; listener?.(); });
  expect(document.documentElement.dataset.theme).toBe('dark');
});

it('persists explicit selection, ignores system changes, and restores it after remount', () => {
  const view = mount();
  fireEvent.click(screen.getByLabelText(/dark mode/i));
  expect(localStorage.getItem('foodguard-theme')).toBe('dark');
  expect(document.documentElement.dataset.theme).toBe('dark');
  act(() => { dark = false; listener?.(); });
  expect(document.documentElement.dataset.theme).toBe('dark');
  view.unmount(); mount();
  expect((screen.getByLabelText(/dark mode/i) as HTMLInputElement).checked).toBe(true);
  fireEvent.click(screen.getByLabelText(/system default/i));
  expect(localStorage.getItem('foodguard-theme')).toBeNull();
  expect(document.documentElement.dataset.theme).toBe('light');
});

it('synchronizes an explicit preference from another tab', () => {
  mount();
  localStorage.setItem('foodguard-theme', 'dark');
  act(() => window.dispatchEvent(new StorageEvent('storage', { key: 'foodguard-theme' })));
  expect(document.documentElement.dataset.theme).toBe('dark');
});
