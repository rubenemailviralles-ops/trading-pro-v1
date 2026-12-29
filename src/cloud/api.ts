import { AuthClient, AuthError, isAuthRetryableFetchError, Session } from '@supabase/auth-js';
import { CLOUD_KEY, CLOUD_URL, SITE_URL } from './config';

export const AUTH_STORAGE_KEY = 'trading_pro_session';

/** Its message is written for the trader. `needsSignIn` means that only signing in again helps. */
export class CloudError extends Error {
  constructor(message: string, readonly needsSignIn = false) {
    super(message);
  }
}

type Client = InstanceType<typeof AuthClient>;
let client: Client | null = null;
/** Made on first use. It keeps the trader signed in and renews the session by itself. */
export const auth = (): Client => (client ??= new AuthClient({
  url: `${CLOUD_URL}/auth/v1`, headers: { apikey: CLOUD_KEY }, storageKey: AUTH_STORAGE_KEY,
  persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'implicit',
}));

const OFFLINE = 'Could not reach your online storage. Check your connection.';

const MESSAGES: Record<string, string> = {
  invalid_credentials: 'That email and password do not match. Check both, or choose Forgot password.',
  email_not_confirmed: 'Open the link in the email we sent you first, then sign in.',
  user_already_exists: 'That email already has a profile. Sign in instead.',
  email_exists: 'That email already has a profile. Sign in instead.',
  email_address_invalid: 'That email address does not look right.',
  validation_failed: 'That email address does not look right.',
  email_address_not_authorized: 'This app can only send email to its owner. Use the address of your Supabase account.',
  over_email_send_rate_limit: 'Too many emails were sent. Wait an hour, then try again.',
  over_request_rate_limit: 'Too many tries. Wait a few minutes, then try again.',
  weak_password: 'That password is too easy to guess. Make it longer, or mix letters, numbers and symbols.',
  same_password: 'That is your current password. Choose another one.',
  signup_disabled: 'New profiles are switched off for this app.',
};

const throwAuth = (error: AuthError): never => {
  const code = String(error.code ?? '');
  const known = MESSAGES[code];
  if (!known) console.error('Sign-in failed', error);
  throw new CloudError(known ?? 'Something went wrong. Try again in a moment.');
};

export interface User { id: string; email: string }
const toUser = (user: { id: string; email?: string }): User => ({ id: user.id, email: user.email ?? '' });

export async function signIn(email: string, password: string): Promise<User> {
  const { data, error } = await auth().signInWithPassword({ email, password });
  if (error) throwAuth(error);
  return toUser(data.user!);
}

/** Null means that the trader has to open the link in an email first. */
export async function createProfile(email: string, password: string): Promise<User | null> {
  const { data, error } = await auth().signUp({ email, password, options: { emailRedirectTo: SITE_URL } });
  if (error) throwAuth(error);
  // This is how an address that is taken is reported while emails have to be confirmed
  if (data.user?.identities?.length === 0) throw new CloudError(MESSAGES.user_already_exists);
  return data.session ? toUser(data.user!) : null;
}

export async function sendPasswordLink(email: string): Promise<void> {
  const { error } = await auth().resetPasswordForEmail(email, { redirectTo: SITE_URL });
  if (error) throwAuth(error);
}

export async function setPassword(password: string): Promise<User> {
  const { data, error } = await auth().updateUser({ password });
  if (error) throwAuth(error);
  return toUser(data.user!);
}

/** Ends the session on this device only. Works without a connection too. */
export async function endSession(): Promise<void> {
  await auth().signOut({ scope: 'local' }).catch(() => undefined);
  localStorage.removeItem(AUTH_STORAGE_KEY);
}

async function sessionOf(userId: string): Promise<Session> {
  const { data, error } = await auth().getSession();
  if (error && isAuthRetryableFetchError(error)) throw new CloudError(OFFLINE);
  if (data.session?.user.id !== userId) throw new CloudError('Sign in again to keep syncing.', true);
  return data.session;
}

async function request<T>(userId: string, path: string, body?: unknown): Promise<T> {
  const { access_token } = await sessionOf(userId);
  let response: Response;
  try {
    response = await fetch(`${CLOUD_URL}/rest/v1/${path}`, {
      method: body ? 'POST' : 'GET',
      headers: { apikey: CLOUD_KEY, Authorization: `Bearer ${access_token}`, 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
      signal: AbortSignal.timeout(60_000),
    });
  } catch {
    throw new CloudError(OFFLINE);
  }
  if (response.ok) return response.json();
  console.error('Sync was refused', response.status, await response.text().catch(() => ''));
  if (response.status === 401) throw new CloudError('Sign in again to keep syncing.', true);
  if (response.status === 540) throw new CloudError('Your online storage was paused because it was not used for a while. Open your Supabase project and choose Restore.');
  throw new CloudError('Your online storage could not save the changes. They are safe on this device, and the app keeps trying.');
}

export interface PulledRow { kind: string; id: string; data: string | null; rev: number }
export interface Change { kind: string; id: string; data: string | null; rev: number }
export interface PushedRow { kind: string; id: string; rev: number | null }

export interface CloudApi {
  pull: (after: number) => Promise<PulledRow[]>;
  push: (changes: Change[]) => Promise<PushedRow[]>;
  pictures: (names: string[]) => Promise<{ id: string; data: string }[]>;
}

export const cloudApi = (userId: string): CloudApi => ({
  pull: after => request(userId, 'rpc/pull_changes', { after }),
  push: changes => request(userId, 'rpc/push_changes', { changes }),
  pictures: async wanted => {
    const found: { id: string; data: string }[] = [];
    // One at a time, because each can be some megabytes
    for (const name of wanted) found.push(...await request<{ id: string; data: string }[]>(userId, `sync_records?kind=eq.picture&id=eq.${name}&select=id,data`));
    return found;
  },
});
