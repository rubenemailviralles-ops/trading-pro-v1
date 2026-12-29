/**
 * The Supabase project that holds the profiles. Both values are public by design: they only say where
 * to sign in, and the database gives each profile its own rows and nothing else.
 * While they are empty, the app works without profiles and keeps everything on the device.
 */
export const CLOUD_URL: string = import.meta.env.VITE_CLOUD_URL ?? '';
export const CLOUD_KEY: string = import.meta.env.VITE_CLOUD_KEY ?? '';
export const isCloudOn = CLOUD_URL !== '' && CLOUD_KEY !== '';

/** Where links in emails lead. The Android app has no address of its own that an email could open. */
export const SITE_URL = 'https://rubenemailviralles-ops.github.io/trading-pro-v1/';
