import { Platform } from 'react-native';
import { requireOptionalNativeModule } from 'expo';
import { nativePost, type Session } from './auth';

type GoogleModule = { signIn(clientId: string, nonce: string): Promise<string>; clearSession(): Promise<void> };
type Binding = { flowId: string; proof: string };
export type GooglePending = Binding & { step: 'link' | 'onboard'; email: string; displayName: string };
let onboarding: GooglePending | null = null;
export const pendingGoogleOnboarding = () => onboarding;
export const clearGoogleOnboarding = () => { onboarding = null; };
export const nativeGoogleAvailable = () => Platform.OS === 'android' && !!requireOptionalNativeModule<GoogleModule>('FoodGuardGoogle');
export async function clearNativeGoogleSession() {
  onboarding = null;
  await requireOptionalNativeModule<GoogleModule>('FoodGuardGoogle')?.clearSession();
}
export async function beginNativeGoogle(): Promise<(Session & { step: 'authenticated' }) | GooglePending> {
  onboarding = null;
  const module = requireOptionalNativeModule<GoogleModule>('FoodGuardGoogle');
  if (!module) throw new Error('Google sign-in requires the latest FoodGuard app. Please sign in with email for now.');
  const start = await nativePost<Binding & { clientId: string; nonce: string }>('google/start', {});
  let credential: string;
  try { credential = await module.signIn(start.clientId, start.nonce); }
  catch { throw new Error('Google sign-in was cancelled or could not connect. Please try again or use email sign-in.'); }
  const result = await nativePost<(Session & { step: 'authenticated' }) | Omit<GooglePending, keyof Binding>>('google/credential', { flowId: start.flowId, proof: start.proof, credential });
  if (result.step === 'authenticated') return result;
  const pending: GooglePending = { ...result, flowId: start.flowId, proof: start.proof };
  if (pending.step === 'onboard') onboarding = pending;
  return pending;
}
