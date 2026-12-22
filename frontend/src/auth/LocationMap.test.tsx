import { afterEach, expect, it, vi } from 'vitest';
import { cleanup, render, screen } from '@testing-library/react';
import LocationMap from './LocationMap';

afterEach(() => { cleanup(); vi.unstubAllEnvs(); vi.restoreAllMocks(); });
it('reports a missing map key without selecting a default location', async () => {
  vi.stubEnv('VITE_GOOGLE_MAPS_API_KEY', '');
  const onChange = vi.fn();
  render(<LocationMap onChange={onChange} />);
  expect((await screen.findByRole('alert')).textContent).toContain('Google Maps could not load');
  expect(screen.queryByRole('button', { name: 'Use map center' })).toBeNull();
  expect(onChange).not.toHaveBeenCalled();
});

