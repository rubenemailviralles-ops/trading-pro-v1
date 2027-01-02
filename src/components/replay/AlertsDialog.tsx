import React, { useState } from 'react';
import { Bell, Trash2, TrendingUp, Wand2 } from 'lucide-react';
import { alertPlace, alertTitle, brokenReason, isWatching, type PriceAlert, progressOf } from '../../alerts/alerts';
import { askPhone, isPhoneApp } from '../../alerts/phone';
import type { ChartAlerts } from '../../alerts/useChartAlerts';
import { useChartLook } from '../../replay/chartLook';
import { findMarket, TIMEFRAMES } from '../../replay/markets';
import type { Recipe, Side } from '../../replay/recipe';
import { zonedText } from '../../replay/timezone';
import { ReplayDialog } from './IndicatorPicker';
import { Toggle } from './IndicatorSettings';

export const AlertButton: React.FC<{ alerts: ChartAlerts }> = ({ alerts: { watching, setIsOpen } }) => (
  <button type="button" onClick={() => setIsOpen(true)} className="replay-icon alert-button" aria-label={watching > 0 ? `Price alerts, ${watching} on` : 'Price alerts'} title="Price alerts">
    <Bell className="w-4 h-4" />{watching > 0 && <span>{watching}</span>}
  </button>
);

const Notice: React.FC<{ text: string; button?: string; onClick?: () => void }> = ({ text, button, onClick }) => (
  <div className="alert-notice"><p>{text}</p>{button && <button type="button" onClick={onClick} className="replay-button">{button}</button>}</div>
);

/** What still keeps alerts from reaching the user on this device. */
const Setup: React.FC<{ alerts: ChartAlerts }> = ({ alerts: { phone, permission, allowNotifications } }) => {
  if (phone) {
    return (<>
      {!phone.canNotify && <Notice text="Notifications are off for Trading Pro, so alerts cannot reach you." button="Turn on" onClick={allowNotifications} />}
      {!phone.canStayAwake && <Notice text="Battery saving can pause alerts while your phone sleeps." button="Allow" onClick={() => askPhone('allowAwake')} />}
    </>);
  }
  if (isPhoneApp()) return null; // the app answers in a moment
  if (permission === 'default') return <Notice text="Get a notification when you are in another tab or window." button="Turn on" onClick={allowNotifications} />;
  if (permission === 'denied') return <Notice text="Your browser blocks notifications from this page, so alerts only show inside the app. You can allow them in the browser’s settings for this site." />;
  return null;
};

const AlertRow: React.FC<{ alert: PriceAlert; alerts: ChartAlerts }> = ({ alert, alerts: { progress, setOn, remove } }) => {
  const { timezone } = useChartLook();
  const isOn = isWatching(alert, progress);
  const { hit } = progressOf(alert, progress);
  const broken = brokenReason(alert);
  const title = alertTitle(alert);
  const at = hit && `${hit.price.toFixed(findMarket(alert.marketId).digits)}, ${zonedText(hit.time, timezone, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  const status = broken ?? (hit ? (alert.kind === 'line' ? `Touched at ${at}` : `Last: ${hit.what} at ${at}`) : isOn ? 'Watching' : 'Off');
  const Icon = alert.kind === 'line' ? TrendingUp : Wand2;
  return (
    <li className="alert-row">
      <Icon className="w-4 h-4 shrink-0 text-zinc-500" />
      <p><b>{title}</b><small className={broken || (hit && alert.kind === 'line') ? 'is-noted' : ''}>{alertPlace(alert)}. {status}</small></p>
      {!broken && <Toggle label={`Alert for ${title}`} checked={isOn} onChange={next => setOn(alert, next)} />}
      <button type="button" onClick={() => remove(alert.id)} className="replay-icon" aria-label={`Delete the alert for ${title}`} title="Delete"><Trash2 className="w-4 h-4" /></button>
    </li>
  );
};

const SIDES: Record<Side | 'both', string> = { both: 'Buy and sell', buy: 'Buy', sell: 'Sell' };

const SignalForm: React.FC<{ alerts: ChartAlerts; recipes: Recipe[]; onMake: () => void }> = ({ alerts, recipes, onMake }) => {
  const able = recipes.filter(r => r.signals.buy.length + r.signals.sell.length > 0);
  const [recipeId, setRecipeId] = useState(able[0]?.id ?? '');
  const [side, setSide] = useState<Side | 'both'>('both');
  const [timeframeId, setTimeframeId] = useState(alerts.timeframe.id);
  const recipe = able.find(r => r.id === recipeId) ?? able[0];
  if (!recipe) {
    return <Notice text={recipes.length > 0 ? 'Your indicators have no buy or sell signals yet. Add a signal to one to get alerts from it.' : 'Make your own indicator with buy or sell signals to get alerts from it.'} button="Create" onClick={onMake} />;
  }
  const sides = recipe.signals.buy.length === 0 ? ['sell' as const] : recipe.signals.sell.length === 0 ? ['buy' as const] : ['both' as const, 'buy' as const, 'sell' as const];
  const chosen = sides.find(s => s === side) ?? sides[0];
  const isAdded = alerts.alerts.some(a => a.kind === 'signal' && a.recipeId === recipe.id && a.side === chosen && a.timeframeId === timeframeId && a.marketId === alerts.market.id);
  return (
    <form className="alert-form" onSubmit={e => { e.preventDefault(); alerts.addSignal(recipe.id, chosen, timeframeId); }}>
      <select aria-label="Indicator" value={recipe.id} onChange={e => setRecipeId(e.target.value)} className="look-select">{able.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</select>
      <select aria-label="Signal" value={chosen} onChange={e => setSide(e.target.value as Side | 'both')} className="look-select">{sides.map(s => <option key={s} value={s}>{SIDES[s]}</option>)}</select>
      <select aria-label="Candle size" value={timeframeId} onChange={e => setTimeframeId(e.target.value)} className="look-select">{TIMEFRAMES.filter(t => t.seconds >= 60).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}</select>
      <button type="submit" disabled={isAdded} className="replay-button is-strong">{isAdded ? 'Added' : 'Add'}</button>
    </form>
  );
};

/** All alerts, with what each one is waiting for. */
export const AlertsDialog: React.FC<{ alerts: ChartAlerts; recipes: Recipe[]; onMake: () => void }> = ({ alerts, recipes, onMake }) => {
  const { timezone } = useChartLook();
  const { health, setIsOpen, market } = alerts;
  const close = () => setIsOpen(false);
  return (
    <ReplayDialog title="Price alerts" onClose={close} className="sm:max-w-lg">
      <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4">
        <Setup alerts={alerts} />
        {health && alerts.watching > 0 && <Notice text={`Alerts are waiting for prices since ${zonedText(health.since / 1000, timezone, { hour: '2-digit', minute: '2-digit' })}. ${health.problem}`} />}
        {alerts.alerts.length > 0
          ? <ul>{[...alerts.alerts].reverse().map(a => <AlertRow key={a.id} alert={a} alerts={alerts} />)}</ul>
          : <p className="py-3 text-center text-[13px] text-zinc-400">Tap a line on your chart, then the bell, to hear when price touches it.</p>}
        <section>
          <h4 className="mb-2 text-xs font-semibold text-zinc-500">Signals on {market.pair}</h4>
          <SignalForm alerts={alerts} recipes={recipes} onMake={() => { close(); onMake(); }} />
        </section>
      </div>
      <p className="px-5 py-3 border-t border-zinc-800 text-xs leading-relaxed text-zinc-500">
        {isPhoneApp()
          ? 'Alerts keep working while the app is closed. If your phone was off or had no internet, they come once it is back. '
          : 'On this device, alerts only come while this page is open. What you missed shows when you open it again. The Android app also alerts you while it is closed. '}
        Markets that use your Twelve Data key, such as forex, can be about 5 minutes late. Signals come when their candle closes.
      </p>
    </ReplayDialog>
  );
};
