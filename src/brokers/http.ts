import { BrokerError } from './broker';

// Sends requests to brokers straight from this device, so a key is never given to anyone else.

/** Set by the Android app. Its requests are not bound by the rules that keep websites away from some brokers. */
interface AndroidBrokers {
  postMessage: (message: string) => void;
  onmessage: ((event: { data: string }) => void) | null;
}
declare global {
  interface Window { AndroidBrokers?: AndroidBrokers }
}

export interface Answer {
  status: number;
  text: string;
}

const TIMEOUT_MS = 20_000;
const waiting = new Map<string, (answer: Answer | null) => void>();

function askAndroid(bridge: AndroidBrokers, method: string, url: string, headers: Record<string, string>, body?: string): Promise<Answer | null> {
  bridge.onmessage = event => {
    const { id, status, text } = JSON.parse(event.data) as { id: string; status: number; text: string };
    waiting.get(id)?.(status > 0 ? { status, text } : null);
    waiting.delete(id);
  };
  return new Promise(resolve => {
    const id = crypto.randomUUID();
    waiting.set(id, resolve);
    setTimeout(() => { if (waiting.delete(id)) resolve(null); }, TIMEOUT_MS + 5000);
    bridge.postMessage(JSON.stringify({ id, method, url, headers, body }));
  });
}

/** Asks a broker. Fails only when no answer came, and then the request may still have arrived. */
export async function ask(name: string, method: string, url: string, headers: Record<string, string> = {}, body?: string): Promise<Answer> {
  const bridge = typeof window === 'undefined' ? undefined : window.AndroidBrokers;
  if (bridge) {
    const answer = await askAndroid(bridge, method, url, headers, body);
    if (!answer) throw new BrokerError(`Could not reach ${name}. Check your internet connection and that you picked the right region.`);
    return answer;
  }
  try {
    const response = await fetch(url, { method, headers, body, signal: AbortSignal.timeout(TIMEOUT_MS) });
    return { status: response.status, text: await response.text() };
  } catch {
    throw new BrokerError(`Could not reach ${name}. If your internet works, ${name} may not accept connections from websites. Use the Android app for ${name} instead.`);
  }
}

export function parse<T>(name: string, { status, text }: Answer): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    if (status === 403 || status === 451) throw new BrokerError(`${name} refused the connection. It blocks some countries and VPNs, and pauses devices that ask too often.`, status);
    throw new BrokerError(`${name} did not answer properly. Try again in a few minutes.`);
  }
}

const encoder = new TextEncoder();

/** The secret as a key that can sign but never be read back, not even by this app. */
export const toSigningKey = (secret: string, hash: 'SHA-256' | 'SHA-512' = 'SHA-256', isBase64 = false): Promise<CryptoKey> =>
  crypto.subtle.importKey('raw', isBase64 ? Uint8Array.from(atob(secret), c => c.charCodeAt(0)) : encoder.encode(secret), { name: 'HMAC', hash }, false, ['sign']);

const toHex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map(byte => byte.toString(16).padStart(2, '0')).join('');
export const signHex = async (key: CryptoKey, message: string): Promise<string> => toHex(await crypto.subtle.sign('HMAC', key, encoder.encode(message)));
export const signBase64 = async (key: CryptoKey, message: string | ArrayBuffer): Promise<string> =>
  btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.sign('HMAC', key, typeof message === 'string' ? encoder.encode(message) : message))));
export const sha256 = (message: string): Promise<ArrayBuffer> => crypto.subtle.digest('SHA-256', encoder.encode(message));
export const sha512Hex = async (message: string): Promise<string> => toHex(await crypto.subtle.digest('SHA-512', encoder.encode(message)));

export type Params = Record<string, string | number | undefined>;
export const toQuery = (params: Params): string =>
  new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)])).toString();
