import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { readLook } from '../replay/chartLook';
import { findMarket } from '../replay/markets';
import { loadLatest } from '../replay/prices';
import { calculateRecipe, drawnForRecipe } from '../replay/recipe';
import { zonedText } from '../replay/timezone';
import { saveSetting } from '../storage';
import {
  alertPlace, brokenReason, drawingOf, drawingsFor, HEALTH_SETTING, type Hit, neededSince, notifyAlerts, type PriceAlert, PROGRESS_SETTING, readAlerts, readHealth, readProgress, recipeOf,
} from './alerts';
import { createChecker } from './checker';
import { exitMessage, readOpenTrades, readTradeProgress, readUrgent, saveTradeProgress } from './trades';
import { TOOL_NAMES } from '../replay/drawingTools';

export interface AlertMessage { id: string; marketId: string; title: string; text: string }

/** The words of a notification. */
export const messageFor = (alert: PriceAlert, hit: Hit, count: number): AlertMessage => {
  const market = findMarket(alert.marketId);
  const { timezone } = readLook();
  const isToday = Date.now() / 1000 - hit.time < 12 * 3600;
  const at = zonedText(hit.time, timezone, { ...(isToday ? {} : { weekday: 'short', day: 'numeric', month: 'short' }), hour: '2-digit', minute: '2-digit' });
  const price = hit.price.toFixed(market.digits);
  if (alert.kind === 'signal') {
    const more = count > 1 ? ` ${count - 1} earlier ${count === 2 ? 'signal' : 'signals'} came while prices could not be checked.` : '';
    return {
      id: alert.id, marketId: market.id, title: `${hit.what === 'buy' ? 'Buy' : 'Sell'} signal on ${alertPlace(alert)}`,
      text: `${recipeOf(alert)?.name ?? 'Your indicator'} at ${price}, ${at}.${more}`,
    };
  }
  const drawing = drawingOf(alert);
  const name = (drawing && TOOL_NAMES[drawing.kind]?.toLowerCase()) ?? 'line';
  return { id: alert.id, marketId: market.id, title: `${market.pair} touched your ${name}`, text: `${hit.what ? `The ${hit.what}, at` : 'At'} ${price}, ${at}.` };
};

/** The checker with the app's own prices, storage and indicators. */
export const startChecker = (onAlert: (message: AlertMessage) => void, onExit: (message: AlertMessage) => void = () => {}) => {
  const checker = createChecker({
    now: () => Date.now() / 1000,
    load: loadLatest, readAlerts, readProgress, drawingOf, recipeOf,
    saveProgress: progress => { saveSetting(PROGRESS_SETTING, JSON.stringify(progress)); notifyAlerts(); },
    isBroken: alert => brokenReason(alert) !== null,
    isLog: () => readLook().isLog,
    neededSince: (recipe, market) => neededSince(recipe, market.id),
    signalsOf: async (recipe, candles, market, { seconds }) => {
      const { buys, sells } = await calculateRecipe(recipe, candles, seconds, {
        timeframe: seconds >= 86400 ? '1D' : String(seconds / 60), timezone: 'Etc/UTC', session: '24x7', tickerid: market.pair, currency: market.pair.split('/')[1] ?? 'USD',
        mintick: 1 / 10 ** market.digits, symbolType: 'forex', lastBarConfirmed: true, now: (candles[candles.length - 1].time + seconds) * 1000,
      }, loadIndicator, drawnForRecipe(recipe, drawingsFor(market.id), candles, seconds));
      return { buy: buys, sell: sells };
    },
    onHit: (alert, hit, count) => onAlert(messageFor(alert, hit, count)),
    readTrades: readOpenTrades, readTradeProgress, saveTradeProgress, readUrgent,
    onExit: (trade, position, exit) => onExit(exitMessage(trade, position, exit)),
  });

  let running: ReturnType<typeof checker.check> | null = null;
  /** One round, or the one that is still going. */
  return () => (running ??= checker.check().then(result => {
    const health = readHealth();
    if ((health?.problem ?? null) !== result.problem) {
      saveSetting(HEALTH_SETTING, JSON.stringify(result.problem ? { problem: result.problem, since: health?.since ?? Date.now() } : null));
      notifyAlerts();
    }
    return result;
  }).finally(() => { running = null; }));
};
