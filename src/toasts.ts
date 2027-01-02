import { useSyncExternalStore } from 'react';
import { tr } from './i18n';

/** A message over the page that stays until it was read. */
export interface Toast { id: string; title: string; text: string; button: string; onPress: () => void }

const MOST = 3;
const listeners = new Set<() => void>();
let toasts: Toast[] = [];
const publish = (next: Toast[]) => { toasts = next; listeners.forEach(notify => notify()); };

export const showToast = (toast: Toast) => publish([...toasts.filter(t => t.id !== toast.id), toast].slice(-MOST));
export const closeToast = (id: string) => { if (toasts.some(t => t.id === id)) publish(toasts.filter(t => t.id !== id)); };
export const useToasts = () => useSyncExternalStore(notify => { listeners.add(notify); return () => { listeners.delete(notify); }; }, () => toasts);

/** The same as a notification of the computer, for when the user is in another tab or window. */
export const notifySystem = ({ id, title, text, onPress }: Toast) => {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const shown = new Notification(tr(title), { body: tr(text), tag: id, icon: document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href });
    shown.onclick = () => { window.focus(); onPress(); closeToast(id); shown.close(); };
  } catch { /* browsers on phones have no such notifications, so the message on the page has to do */ }
};
