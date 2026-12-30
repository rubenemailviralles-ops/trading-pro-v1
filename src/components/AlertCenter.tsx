import React, { useEffect, useMemo, useState } from 'react';
import { useAlertState, watchedAlerts } from '../alerts/alerts';
import { openMarket } from '../alerts/openMarket';
import { askPhone, isPhoneApp } from '../alerts/phone';
import { type AlertMessage, startChecker } from '../alerts/run';
import { CHECK_NOW_EVENT, isTradeWatched, OPEN_TRADES_EVENT, readOpenTrades, useTradeProgress } from '../alerts/trades';
import { useChartStore } from '../replay/savedCharts';
import { notifySystem, showToast } from '../toasts';

const CHECK_MS = 10_000;

const show = ({ id, marketId, title, text }: AlertMessage) => {
  const toast = { id, title, text, button: 'Show', onPress: () => openMarket(marketId) };
  showToast(toast);
  notifySystem(toast);
};

/** Keeps the alerts going: the Android app checks prices itself, elsewhere this page does for as long as it is open. */
export const AlertCenter: React.FC = () => {
  const state = useAlertState();
  const charts = useChartStore();
  const tradeProgress = useTradeProgress();
  const [trades, setTrades] = useState(readOpenTrades);
  useEffect(() => {
    const read = () => setTrades(readOpenTrades());
    read();
    window.addEventListener(OPEN_TRADES_EVENT, read);
    return () => window.removeEventListener(OPEN_TRADES_EVENT, read);
  }, []);
  // The time each was switched on is part of it, so that a new start is noticed too
  const watched = useMemo(() => [
    ...watchedAlerts(state).map(a => `${a.id} ${a.armedAt}`),
    ...trades.filter(t => isTradeWatched(t, tradeProgress)).map(t => `${t.id} ${t.key}`),
  ].join(), [state, charts, trades, tradeProgress]);
  const isWatching = watched !== '';

  useEffect(() => {
    if (isPhoneApp()) askPhone(isWatching ? 'watch' : 'stop');
  }, [watched, isWatching]);

  useEffect(() => {
    if (!isWatching || isPhoneApp()) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    let isStopped = false;
    let release = () => {};
    let stopListening = () => {};
    const start = () => {
      if (isStopped) return;
      const check = startChecker(show); // the journal tells about trades that were closed
      const run = () => { check().catch(e => console.error('Could not check price alerts', e)); };
      run();
      timer = setInterval(run, CHECK_MS);
      window.addEventListener(CHECK_NOW_EVENT, run);
      stopListening = () => window.removeEventListener(CHECK_NOW_EVENT, run);
    };
    // With the app open in two tabs, only one of them checks
    if (navigator.locks) {
      const waiting = new AbortController();
      navigator.locks.request('price-alerts', { signal: waiting.signal }, () => {
        start();
        return new Promise<void>(resolve => { if (isStopped) resolve(); else release = resolve; });
      }).catch(() => { /* no longer needed */ });
      return () => { isStopped = true; clearInterval(timer); stopListening(); waiting.abort(); release(); };
    }
    start();
    return () => { isStopped = true; clearInterval(timer); stopListening(); };
  }, [isWatching]);

  return null;
};
