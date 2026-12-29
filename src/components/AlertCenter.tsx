import React, { useEffect, useMemo, useState } from 'react';
import { Bell, X } from 'lucide-react';
import { useAlertState, watchedAlerts } from '../alerts/alerts';
import { openMarket } from '../alerts/openMarket';
import { askPhone, isPhoneApp } from '../alerts/phone';
import { type AlertMessage, startChecker } from '../alerts/run';
import { useChartStore } from '../replay/savedCharts';
import { ModalPortal } from './ModalPortal';

const CHECK_MS = 10_000;

const notify = ({ id, marketId, title, text }: AlertMessage) => {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    const shown = new Notification(title, { body: text, tag: id, icon: document.querySelector<HTMLLinkElement>('link[rel="apple-touch-icon"]')?.href });
    shown.onclick = () => { window.focus(); openMarket(marketId); shown.close(); };
  } catch { /* browsers on phones have no such notifications, so the message on the page has to do */ }
};

/** Keeps the alerts going: the Android app checks prices itself, elsewhere this page does for as long as it is open. */
export const AlertCenter: React.FC = () => {
  const state = useAlertState();
  const charts = useChartStore();
  const [messages, setMessages] = useState<AlertMessage[]>([]);
  // The time each was switched on is part of it, so that a new start is noticed too
  const watched = useMemo(() => watchedAlerts(state).map(a => `${a.id} ${a.armedAt}`).join(), [state, charts]);
  const isWatching = watched !== '';

  useEffect(() => {
    if (isPhoneApp()) askPhone(isWatching ? 'watch' : 'stop');
  }, [watched, isWatching]);

  useEffect(() => {
    if (!isWatching || isPhoneApp()) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let isStopped = false;
    let release = () => {};
    const start = () => {
      if (isStopped) return;
      const check = startChecker(message => {
        setMessages(list => [...list.filter(m => m.id !== message.id), message].slice(-3));
        notify(message);
      });
      const run = () => { check().catch(e => console.error('Could not check price alerts', e)); };
      run();
      timer = setInterval(run, CHECK_MS);
    };
    // With the app open in two tabs, only one of them checks
    if (navigator.locks) {
      const waiting = new AbortController();
      navigator.locks.request('price-alerts', { signal: waiting.signal }, () => {
        start();
        return new Promise<void>(resolve => { if (isStopped) resolve(); else release = resolve; });
      }).catch(() => { /* no longer needed */ });
      return () => { isStopped = true; clearInterval(timer); waiting.abort(); release(); };
    }
    start();
    return () => { isStopped = true; clearInterval(timer); };
  }, [isWatching]);

  if (messages.length === 0) return null;
  const close = (id: string) => setMessages(list => list.filter(m => m.id !== id));
  return (
    <ModalPortal>
      <div className="alert-toasts" role="alert">
        {messages.map(m => (
          <div key={m.id} className="alert-toast">
            <Bell className="w-4 h-4 shrink-0" />
            <p><b>{m.title}</b><span>{m.text}</span></p>
            <button type="button" className="replay-button" onClick={() => { openMarket(m.marketId); close(m.id); }}>Show</button>
            <button type="button" className="replay-icon" aria-label="Close" onClick={() => close(m.id)}><X className="w-4 h-4" /></button>
          </div>
        ))}
      </div>
    </ModalPortal>
  );
};
