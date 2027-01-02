import { useCallback, useEffect, useRef, useState } from 'react';
import type { Drawing } from 'lightweight-charts-drawing';
import type { Market, Timeframe } from '../replay/markets';
import type { Drawings } from '../replay/useDrawings';
import { addAlert, isWatching, type PriceAlert, removeAlert, startAlert, stopAlert, useAlertState, watchedAlerts } from './alerts';
import { canAlert } from './lines';
import { saveSetting } from '../storage';
import { readOpenTrades } from './trades';
import { isIphone } from '../iphone';
import { askPhone, isPhoneApp, onPhoneStatus, type PhoneStatus } from './phone';

const ASKED_SETTING = 'open_trades_asked';

export type Permission = 'granted' | 'default' | 'denied' | 'missing';
// iPhones only show notifications that a server sends
const webPermission = (): Permission => ('Notification' in window && !isIphone() ? Notification.permission : 'missing');

/** The alerts as the live chart offers them, and whether this device lets them through. */
export const useChartAlerts = ({ drawings, market, timeframe, price }: { drawings: Drawings; market: Market; timeframe: Timeframe; price: number | null }) => {
  const state = useAlertState();
  const { alerts, progress } = state;
  const [isOpen, setIsOpen] = useState(false);
  const [phone, setPhone] = useState<PhoneStatus | null>(null);
  const [permission, setPermission] = useState(webPermission);
  const hasShownSetup = useRef(false);

  useEffect(() => {
    if (!isPhoneApp()) return;
    const stop = onPhoneStatus(setPhone);
    const ask = () => { if (document.visibilityState === 'visible') askPhone('status'); }; // also on the way back from Android's settings
    ask();
    document.addEventListener('visibilitychange', ask);
    return () => { stop(); document.removeEventListener('visibilitychange', ask); };
  }, []);

  const allowNotifications = useCallback(() => {
    if (isPhoneApp()) askPhone('allowNotifications');
    else if ('Notification' in window) void Promise.resolve(Notification.requestPermission()).then(() => setPermission(webPermission()));
  }, []);

  /** Called with each new alert, as that is when permission makes sense to the user. */
  const prepare = () => {
    const isReady = phone ? phone.canNotify && phone.canStayAwake : permission === 'granted';
    if (isReady) return;
    if (phone ? !phone.canNotify : permission === 'default') allowNotifications();
    if (!hasShownSetup.current) setIsOpen(true);
    hasShownSetup.current = true;
  };

  /** Asks once whether the app may tell when it closes a trade. On a phone that also covers trades logged without the chart. */
  const askForTrades = () => {
    if (localStorage.getItem(ASKED_SETTING) || (isPhoneApp() ? !phone || phone.canNotify : permission !== 'default')) return;
    saveSetting(ASKED_SETTING, 'true');
    allowNotifications();
  };
  const hasTrades = readOpenTrades().length > 0;
  useEffect(() => { if (phone && hasTrades) askForTrades(); }, [phone, hasTrades]);

  const priceIn = (marketId: string) => (marketId === market.id && price !== null ? price : undefined);
  const findFor = (d: Drawing) => alerts.find(a => a.kind === 'line' && a.drawingId === d.id && a.chartId === drawings.chart?.id);

  return {
    alerts, progress, health: state.health, market, timeframe, phone, permission, isOpen, setIsOpen, allowNotifications, askForTrades,
    watching: watchedAlerts(state).length,
    canAlert: (d: Drawing) => canAlert(d.kind),
    isOnFor: (d: Drawing) => { const alert = findFor(d); return alert !== undefined && isWatching(alert, progress); },
    toggleFor: (d: Drawing) => {
      const alert = findFor(d);
      if (alert && isWatching(alert, progress)) { removeAlert(alert.id); return; }
      const chartId = drawings.saveNow();
      if (alert) startAlert(alert.id, priceIn(alert.marketId));
      else if (chartId) addAlert({ kind: 'line', marketId: market.id, timeframeId: timeframe.id, chartId, drawingId: d.id, price: priceIn(market.id) });
      prepare();
    },
    addSignal: (recipeId: string, side: 'buy' | 'sell' | 'both', timeframeId: string) => {
      addAlert({ kind: 'signal', marketId: market.id, timeframeId, recipeId, side });
      prepare();
    },
    setOn: (alert: PriceAlert, isOn: boolean) => {
      if (!isOn) stopAlert(alert.id);
      else { startAlert(alert.id, priceIn(alert.marketId)); prepare(); }
    },
    remove: removeAlert,
  };
};

export type ChartAlerts = ReturnType<typeof useChartAlerts>;
