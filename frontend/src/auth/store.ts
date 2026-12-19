import { create } from 'zustand';
import type { SessionResult, User } from './contracts';

type AuthState = {
  user: User | null;
  accessToken: string | null;
  csrfToken: string | null;
  initialized: boolean;
  loading: boolean;
  reconnecting: boolean;
  error: string | null;
  retryAt: number;
  recoveryError: string | null;
};
const empty = { user: null, accessToken: null, csrfToken: null };
export const useAuth = create<AuthState>(() => ({
  ...empty,
  initialized: false,
  loading: false,
  reconnecting: false,
  error: null,
  retryAt: 0,
  recoveryError: null,
}));
export function acceptSession(session: SessionResult) {
  useAuth.setState({ ...session, initialized: true, error: null, recoveryError: null, reconnecting: false });
}
export function clearSession(error: string | null = null) {
  useAuth.setState({ ...empty, initialized: true, loading: false, reconnecting: false, recoveryError: null, retryAt: 0, error });
}
