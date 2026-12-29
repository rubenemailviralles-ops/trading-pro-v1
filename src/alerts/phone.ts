/** What the Android app says about watching prices while it is closed. */
export interface PhoneStatus {
  canNotify: boolean;
  /** Battery saving does not hold the app back */
  canStayAwake: boolean;
}

interface Bridge { postMessage: (message: string) => void; onmessage: ((event: { data: string }) => void) | null }

const bridge = () => (window as unknown as { AndroidAlerts?: Bridge }).AndroidAlerts;

/** In the Android app, a part of the app that keeps running checks the prices. Elsewhere the page does. */
export const isPhoneApp = () => bridge() !== undefined;

type Request = 'watch' | 'stop' | 'status' | 'allowNotifications' | 'allowAwake';
export const askPhone = (step: Request) => bridge()?.postMessage(JSON.stringify({ step }));

export const onPhoneStatus = (listener: (status: PhoneStatus) => void) => {
  const phone = bridge();
  if (!phone) return () => {};
  phone.onmessage = event => listener(JSON.parse(event.data));
  return () => { phone.onmessage = null; };
};
