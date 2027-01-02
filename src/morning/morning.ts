import type { Drawing } from 'lightweight-charts-drawing';
import { tracksOf } from '../alerts/lines';
import { currenciesOf, eventsFor } from '../news/news';
import type { NewsEvent, NewsFile } from '../news/types';
import { Candle, rMultiple } from '../replay/engine';
import { toPosition } from '../replay/live';
import { zonedText } from '../replay/timezone';
import { tr } from '../i18n';
import { addDays, buildReview, weekStartOf } from '../review';
import type { WrittenReview } from '../reviewStore';
import type { LiveTrade, TradingSystem } from '../types';
import { localDay, readFocus } from './settings';

/** The Monday of the user's week. */
export const weekOf = (now: Date): string => weekStartOf(localDay(now))!;

// --- Focus for the week ---------------------------------------------------------

/**
 * Ideas to choose from: last week's focus, what the weekly review wrote, and the mistakes that keep coming back.
 * They are in the user's language, as the one they pick becomes their own text.
 */
export const focusIdeas = (trades: LiveTrade[], systems: TradingSystem[], reviews: Record<string, WrittenReview>, week: string): string[] => {
  const last = addDays(week, -7);
  const written = reviews[last]?.text?.focus;
  const habits = buildReview(trades, systems, last).habits.slice(0, 2)
    .map(h => (h.kind === 'rule' ? tr(`Take a trade only when this rule is met: ${h.label}`) : tr(`Avoid this mistake: ${h.label}`)));
  return [...new Set([readFocus()[last], ...(Array.isArray(written) ? written : []), ...habits])].filter((t): t is string => typeof t === 'string' && t !== '').slice(0, 4);
};

// --- News -----------------------------------------------------------------------

const RECENT_DAYS = 60;

/** The currencies that move what the user trades. Empty when they have not traded for a while. */
export const tradedCurrencies = (trades: LiveTrade[], alertPairs: string[], now: Date): string[] => {
  const since = addDays(localDay(now), -RECENT_DAYS);
  const pairs = trades.filter(t => t.status === 'active' || t.date >= since).map(t => t.pair ?? '');
  return [...new Set([...new Set([...pairs, ...alertPairs])].flatMap(currenciesOf))];
};

export interface DayNews {
  today: NewsEvent[];
  /** The first one after today */
  next: NewsEvent | null;
}

export const dayNews = (file: NewsFile, currencies: string[], timezone: string, now: number): DayNews => {
  const dayOf = (time: number) => zonedText(time, timezone, { year: 'numeric', month: 'numeric', day: 'numeric' });
  const events = eventsFor(file, currencies);
  const today = events.filter(e => Math.abs(e.time - now) < 2 * 86_400 && dayOf(e.time) === dayOf(now));
  return { today, next: events.find(e => e.time > now && !today.includes(e)) ?? null };
};

// --- Prices ---------------------------------------------------------------------

/** How far a market usually moves in a day, from its hourly candles. 0 when that is not known. */
export const usualDay = (hours: Candle[], length = 14): number => {
  const days = new Map<number, { high: number; low: number; count: number }>();
  hours.forEach(c => {
    const day = Math.floor(c.time / 86_400);
    const known = days.get(day);
    days.set(day, known ? { high: Math.max(known.high, c.high), low: Math.min(known.low, c.low), count: known.count + 1 } : { high: c.high, low: c.low, count: 1 });
  });
  // The first and last day are only partly there, and Sunday evening is not a day
  const ranges = [...days.values()].slice(1, -1).filter(d => d.count >= 6).slice(-length).map(d => d.high - d.low);
  return ranges.length > 0 ? ranges.reduce((a, b) => a + b, 0) / ranges.length : 0;
};

export interface Distance {
  /** The line of the drawing that is closest, such as "top". Empty when it has one line. */
  name: string;
  price: number;
  percent: number;
  isAbove: boolean;
  /** No further than the market usually moves in a day */
  isClose: boolean;
}

/** How far the price is from the closest line of a drawing, or null when none of its lines has a price now. */
export const distanceTo = (drawing: Drawing, scale: { candles: Candle[]; seconds: number; isLog: boolean }, price: number, dayRange: number, now: number): Distance | null => {
  const lines = tracksOf(drawing, scale).flatMap(({ name, priceAt }) => { const at = priceAt(now); return at !== null && at > 0 ? [{ name, price: at }] : []; });
  if (lines.length === 0) return null;
  const nearest = lines.reduce((a, b) => (Math.abs(b.price - price) < Math.abs(a.price - price) ? b : a));
  const gap = Math.abs(nearest.price - price);
  return { ...nearest, percent: (gap / price) * 100, isAbove: nearest.price > price, isClose: gap <= dayRange };
};

// --- Room before the loss limit -------------------------------------------------

export interface Room {
  /** Percent of the account that can still be lost today */
  left: number;
  /** Percent that is lost if every open trade hits its stop now */
  atRisk: number;
  /** Open trades without a stop, whose risk is not known */
  unknown: number;
  /** Losses of the usual size that still fit, after those open trades */
  losses: number;
}

export const roomLeft = (open: LiveTrade[], limit: number, usedLimit: number, riskPerTrade: number): Room => {
  const left = Math.max(0, limit * (1 - usedLimit));
  let atRisk = 0;
  let unknown = 0;
  open.forEach(trade => {
    const position = toPosition(trade);
    if (!position) { unknown++; return; }
    atRisk += Math.max(0, -rMultiple(position, position.stop)) * (trade.broker?.live?.riskPercent ?? riskPerTrade);
  });
  return { left, atRisk, unknown, losses: riskPerTrade > 0 ? Math.max(0, Math.floor((left - atRisk) / riskPerTrade + 0.02)) : 0 };
};
