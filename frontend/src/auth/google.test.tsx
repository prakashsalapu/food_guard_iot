import { StrictMode } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { authTransport, googleApi } from './api';
import { clearSession } from './store';
import {
  AccountSelectionPage,
  LoginPage,
  RegistrationPage,
} from './public-pages';
import { GoogleOnboarding } from './GoogleOnboarding';
import { GoogleButton } from './GoogleButton';

const flowId = '10000000-0000-4000-8000-000000000001';
const next = {
  step: 'onboard' as const,
  email: 'adult@example.invalid',
  displayName: 'Synthetic adult',
};
const session = {
  step: 'authenticated' as const,
  accessToken: 'test',
  csrfToken: 'test',
  user: {
    id: flowId,
    role: 'ORPHANAGE' as const,
    approval: 'PENDING' as const,
    verified: true,
  },
};
vi.mock('./LocationMap', () => ({
  default: ({
    onChange,
  }: {
    onChange: (p: { lat: number; lng: number }) => void;
  }) => (
    <button type="button" onClick={() => onChange({ lat: 12, lng: 77 })}>
      Select test point
    </button>
  ),
}));

beforeEach(() => {
  sessionStorage.clear();
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(360);
  vi.spyOn(authTransport, 'post').mockImplementation(async (path) => { if (path === '/location/reverse') return { data: { data: { address: 'Test address' } } }; throw new Error('Location lookup unavailable'); });
  clearSession();
  vi.stubEnv('VITE_GOOGLE_CLIENT_ID', 'test-client');
  let credential: (response: { credential?: string }) => void;
  window.google = {
    accounts: {
      id: {
        initialize: vi.fn((options) => {
          expect(options.nonce).toBe('test-nonce');
          expect(options.auto_select).toBe(false);
          expect(options).not.toHaveProperty('use_fedcm_for_button');
          expect(options.button_auto_select).toBe(false);
          credential = options.callback;
        }),
        renderButton: vi.fn((element: HTMLElement, options: unknown) => {
          const button = document.createElement('button');
          expect(options).toMatchObject({ shape: 'pill', theme: document.documentElement.dataset.theme === 'dark' ? 'filled_black' : 'outline', size: 'large', text: 'continue_with', logo_alignment: 'center', width: 320 });
          button.textContent = 'Continue with Google';
          button.onclick = () => {
            credential({ credential: 'test-credential' });
            credential({ credential: 'test-credential' });
          };
          element.append(button);
        }),
      },
    },
  } as unknown as typeof window.google;
  vi.spyOn(googleApi, 'start').mockResolvedValue({
    flowId,
    nonce: 'test-nonce',
    clientId: 'test-client',
  });
  vi.spyOn(googleApi, 'exchange').mockResolvedValue(next);
  vi.spyOn(googleApi, 'context').mockResolvedValue(next);
});
afterEach(() => {
  cleanup();
  sessionStorage.clear();
  Reflect.deleteProperty(window, 'google');
  delete document.documentElement.dataset.theme;
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});
it('rerenders the Google button for the resolved theme without restarting sign-in', async () => {
  render(<MemoryRouter><GoogleButton /></MemoryRouter>);
  await screen.findByRole('button', { name: 'Continue with Google' });
  const initialize = window.google?.accounts?.id?.initialize;
  const renderButton = window.google?.accounts?.id?.renderButton;
  act(() => { document.documentElement.dataset.theme = 'dark'; });
  await waitFor(() => expect(renderButton).toHaveBeenCalledTimes(2));
  expect(screen.getAllByRole('button', { name: 'Continue with Google' })).toHaveLength(1);
  expect(initialize).toHaveBeenCalledTimes(1);
  expect(googleApi.start).toHaveBeenCalledTimes(1);
});
async function chooseGoogle() {
  const button = await screen.findByRole('button', { name: 'Continue with Google' });
  expect(googleApi.start).toHaveBeenCalledTimes(1);
  expect(window.google?.accounts?.id?.initialize).toHaveBeenCalledTimes(1);
  expect(googleApi.exchange).not.toHaveBeenCalled();
  expect(screen.queryByRole('dialog')).toBeNull();
  await act(async () => { fireEvent.click(button); });
  expect(googleApi.exchange).toHaveBeenCalledTimes(1);
}
function visit(path: string) {
  render(
    <StrictMode><MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route path="/login" element={<LoginPage />} />
        <Route path="/register" element={<AccountSelectionPage />} />
        <Route path="/register/google" element={<GoogleOnboarding />} />
        <Route path="/register/:role" element={<RegistrationPage />} />
        <Route path="/account/status" element={<h1>Email verification pending</h1>} />
        <Route
          path="/orphanage/dashboard"
          element={<h1>Orphanage dashboard</h1>}
        />
      </Routes>
    </MemoryRouter></StrictMode>,
  );
}
it('completes passwordless onboarding from login after explicit role, contact and location selection', async () => {
  const register = vi.spyOn(googleApi, 'register').mockResolvedValue(session);
  visit('/login');
  await chooseGoogle();
  expect(googleApi.exchange).toHaveBeenCalledWith(flowId, 'test-credential');
  fireEvent.click(await screen.findByRole('radio', { name: /Orphanage/ }));
  fireEvent.click(screen.getByRole('button', { name: /^Continue$/ }));
  expect(
    ((await screen.findByLabelText('Organization name')) as HTMLInputElement)
      .value,
  ).toBe(next.displayName);
  expect(screen.queryByLabelText('Password')).toBeNull();
  fireEvent.change(screen.getByLabelText('Mobile Number'), {
    target: { value: '9876543210' },
  });
  expect((screen.getByRole('button', { name: 'Create account' }) as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole('checkbox'));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByText('Choose a service location before submitting.');
  expect(register).not.toHaveBeenCalled();
  fireEvent.click(await screen.findByText('Select test point'));
  await screen.findByDisplayValue('Test address');
  fireEvent.click(screen.getByRole('button', { name: 'Confirm location' }));
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
  await screen.findByText('Orphanage dashboard');
  expect(register).toHaveBeenCalledWith(flowId, {
    policyAccepted: true,
    role: 'ORPHANAGE',
    displayName: next.displayName,
    adultContact: '9876543210',
    servicePoint: { lat: 12, lng: 77 },
    address: 'Test address',
  });
});
it.each(['Donor', 'Orphanage', 'Volunteer'])('keeps the selected %s role through Google signup', async (role) => {
  visit('/register');
  fireEvent.click(screen.getByRole('radio', { name: new RegExp(role, 'i') }));
  await chooseGoogle();
  await screen.findByText(`${role} account`);
  expect(await screen.findByLabelText(role === 'Orphanage' ? 'Organization name' : 'Display name')).toBeTruthy();
});
it('requires explicit password confirmation for a collision from role onboarding', async () => {
  const collision = { ...next, step: 'link' as const };
  vi.mocked(googleApi.exchange).mockResolvedValue(collision);
  vi.mocked(googleApi.context).mockResolvedValue(collision);
  const link = vi.spyOn(googleApi, 'link').mockResolvedValue(session);
  visit('/register/donor');
  await chooseGoogle();
  fireEvent.change(
    await screen.findByLabelText('FoodGuard password', { exact: true }),
    { target: { value: 'test password' } },
  );
  expect(link).not.toHaveBeenCalled();
  fireEvent.click(
    screen.getByRole('button', { name: 'Link account and sign in' }),
  );
  await screen.findByText('Orphanage dashboard');
  expect(link).toHaveBeenCalledWith(flowId, 'test password');
});
it('routes a returning approved identity using the FoodGuard session', async () => {
  vi.mocked(googleApi.exchange).mockResolvedValue({
    ...session,
    user: { ...session.user, approval: 'APPROVED' },
  });
  visit('/login');
  await chooseGoogle();
  await screen.findByText('Orphanage dashboard');
});
it('offers a new attempt when the credential exchange fails', async () => {
  vi.mocked(googleApi.exchange).mockRejectedValue(new Error('network'));
  visit('/login');
  await chooseGoogle();
  await screen.findByRole('alert');
  fireEvent.click(screen.getByRole('button', { name: 'Retry' }));
  await screen.findByRole('button', { name: 'Continue with Google' });
  expect(googleApi.start).toHaveBeenCalledTimes(2);
});

it('reuses one initialized, unconsumed flow when navigating between login and registration', async () => {
  render(<StrictMode><MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<><Link to="/register">Register</Link><GoogleButton /></>} />
    <Route path="/register" element={<><Link to="/login">Login</Link><GoogleButton signup role="VOLUNTEER" /></>} />
    <Route path="/register/google" element={<p>Google onboarding</p>} />
  </Routes></MemoryRouter></StrictMode>);
  await screen.findByRole('button', { name: 'Continue with Google' });
  fireEvent.click(screen.getByRole('link', { name: 'Register' }));
  await screen.findByRole('button', { name: 'Continue with Google' });
  expect(googleApi.start).toHaveBeenCalledTimes(1);
  expect(window.google?.accounts?.id?.initialize).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole('button', { name: 'Continue with Google' }));
  await screen.findByText('Google onboarding');
  expect(googleApi.exchange).toHaveBeenCalledTimes(1);
});

it('shares an in-flight Google flow if navigation occurs before startup completes', async () => {
  let complete!: (flow: { flowId: string; nonce: string; clientId: string }) => void;
  vi.mocked(googleApi.start).mockReturnValueOnce(new Promise(resolve => { complete = resolve; }));
  render(<StrictMode><MemoryRouter initialEntries={['/login']}><Routes>
    <Route path="/login" element={<><Link to="/register">Register</Link><GoogleButton /></>} />
    <Route path="/register" element={<GoogleButton signup />} />
  </Routes></MemoryRouter></StrictMode>);
  await waitFor(() => expect(googleApi.start).toHaveBeenCalledTimes(1));
  fireEvent.click(screen.getByRole('link', { name: 'Register' }));
  await act(async () => { complete({ flowId, nonce: 'test-nonce', clientId: 'test-client' }); });
  await screen.findByRole('button', { name: 'Continue with Google' });
  expect(googleApi.start).toHaveBeenCalledTimes(1);
  expect(window.google?.accounts?.id?.initialize).toHaveBeenCalledTimes(1);
});
