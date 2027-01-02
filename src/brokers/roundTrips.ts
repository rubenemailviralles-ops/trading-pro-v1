import type { History, HistoryTrade } from './history';
import { roundPrice } from './history';

// Joins single buys and sells into trades, for brokers and files that do not list finished trades.

export interface Execution {
  symbol: string;
  side: 'buy' | 'sell';
  size: number;
  price: number;
  at: number;
  /** What it cost. Negative when the trader was paid. */
  fee?: number;
  /** Whether it opens or closes, where the broker says so. */
  effect?: 'open' | 'close';
  /** The broker called it a short sale. */
  isShortSale?: boolean;
  /** An option that ran out or was exercised. It closes what is left, so its side and size do not matter. */
  isExpiry?: boolean;
  /** What a closing one made before costs. */
  profit?: number;
  /** The same after costs. */
  netProfit?: number;
  currency?: string;
  /** What one unit makes when the price moves by one. The result stays unknown without it. */
  pointValue?: number;
}

export interface RoundTrip {
  symbol: string;
  direction: 'long' | 'short';
  openedAt: number;
  closedAt: number;
  size: number;
  entryPrice: number;
  exitPrice: number;
  fees: number;
  /** After costs. */
  profit?: number;
  currency?: string;
  /** Opened by a plain sale, which may have been of something that was held already. */
  isPlainSale: boolean;
}

interface Position extends Omit<RoundTrip, 'size' | 'entryPrice' | 'exitPrice'> {
  opened: number;
  openedValue: number;
  closed: number;
  closedValue: number;
  pointValue?: number;
  gross?: number;
  net?: number;
}

interface Options {
  /** What was held before the first one, negative for a short. */
  heldAtStart?: (symbol: string) => number;
  /** What is held now, for brokers that only tell that. */
  heldNow?: (symbol: string) => number;
  /** A share of a position that may be left over and still count as closed. Spot fees are often taken from the coins. */
  dust?: number;
}

/**
 * A trade runs from the first buy or sell that opens a position until it is fully closed. Executions come oldest
 * first. A position whose start is not known is left out, as its entry would be wrong.
 */
export function joinExecutions(executions: Execution[], { heldAtStart, heldNow, dust = 1e-6 }: Options = {}): { finished: RoundTrip[]; startedEarlier: number; openSince?: number; stillOpen: number } {
  const finished: RoundTrip[] = [];
  const open: Position[] = [];
  let startedEarlier = 0;
  const bySymbol = new Map<string, Execution[]>();
  executions.forEach(e => {
    // Long and short are kept apart where the broker says what opens and what closes, as both can be open at once
    const book = e.effect ? `${e.symbol}/${(e.side === 'buy') === (e.effect === 'open') ? 'long' : 'short'}` : e.symbol;
    bySymbol.set(book, [...(bySymbol.get(book) ?? []), e]);
  });
  // An option that ran out closes whichever side is open
  for (const [book, list] of bySymbol) {
    if (!list.every(e => e.isExpiry) || book.includes('/long') || book.includes('/short')) continue;
    const sides = [`${book}/long`, `${book}/short`].filter(b => bySymbol.has(b));
    if (sides.length === 0) continue;
    sides.forEach(side => bySymbol.set(side, [...bySymbol.get(side)!, ...list].sort((a, b) => a.at - b.at)));
    bySymbol.delete(book);
  }

  for (const list of bySymbol.values()) {
    const { symbol } = list[0];
    const signed = (e: Execution) => (e.side === 'buy' ? e.size : -e.size);
    const smallest = Math.min(...list.filter(e => e.size > 0).map(e => e.size), Infinity) * 1e-6;
    let earlier = list[0].effect ? 0 : heldAtStart?.(symbol) ?? (heldNow ? heldNow(symbol) - list.reduce((sum, e) => sum + signed(e), 0) : 0);
    if (Math.abs(earlier) < smallest) earlier = 0;
    if (earlier !== 0) startedEarlier++;
    let position: Position | null = null;

    const finish = (p: Position) => {
      const side = p.direction === 'long' ? 1 : -1;
      const value = p.gross ?? (p.pointValue === undefined ? undefined : (p.closedValue - p.openedValue * (p.closed / p.opened)) * side * p.pointValue);
      const profit = p.net ?? (value === undefined ? undefined : value - p.fees);
      const { symbol: name, direction, openedAt, closedAt, currency, isPlainSale } = p;
      finished.push({
        symbol: name, direction, openedAt, closedAt, currency, isPlainSale, size: Number(p.opened.toPrecision(12)), fees: Number(p.fees.toFixed(6)),
        entryPrice: roundPrice(p.openedValue / p.opened), exitPrice: roundPrice(p.closedValue / p.closed), profit,
      });
    };

    for (const e of list) {
      let { side, size } = e;
      if (e.isExpiry) {
        const held = position ? (position.direction === 'long' ? 1 : -1) * (position.opened - position.closed) : earlier;
        if (held === 0) continue;
        side = held > 0 ? 'sell' : 'buy';
        size = size > 0 ? Math.min(size, Math.abs(held)) : Math.abs(held);
      }
      if (!(size > 0)) continue;
      let left = size;
      const change = side === 'buy' ? 1 : -1;
      if (earlier !== 0) {
        if (earlier * change > 0) {
          earlier += change * left;
          continue;
        }
        const used = Math.min(left, Math.abs(earlier));
        earlier += change * used;
        if (Math.abs(earlier) < smallest) earlier = 0;
        left -= used;
        if (left < smallest) continue;
      }
      if (position && (position.direction === 'long' ? change < 0 : change > 0)) {
        const rest = position.opened - position.closed;
        // More was sold than the file shows being bought, so part of it was held before
        if (e.effect === 'close' && left > rest * 1.001 + smallest) {
          startedEarlier++;
          position = null;
          continue;
        }
        const used = Math.min(left, rest);
        position.closed += used;
        position.closedValue += used * e.price;
        position.closedAt = e.at;
        position.fees += ((e.fee ?? 0) * used) / size;
        if (e.profit !== undefined) position.gross = (position.gross ?? 0) + e.profit;
        if (e.netProfit !== undefined) position.net = (position.net ?? 0) + e.netProfit;
        left -= used;
        if (position.opened - position.closed <= position.opened * dust) {
          finish(position);
          position = null;
          if (left <= used * dust) continue;
        }
        if (left < smallest) continue;
      }
      if (e.effect === 'close' || e.isExpiry) {
        startedEarlier++;
        continue;
      }
      position ??= {
        symbol, direction: side === 'buy' ? 'long' : 'short', openedAt: e.at, closedAt: e.at, opened: 0, openedValue: 0, closed: 0, closedValue: 0, fees: 0,
        currency: e.currency, pointValue: e.pointValue, isPlainSale: side === 'sell' && !e.effect && !e.isShortSale,
      };
      position.opened += left;
      position.openedValue += left * e.price;
      position.fees += ((e.fee ?? 0) * left) / size;
    }
    if (position) open.push(position);
  }
  return {
    finished: finished.sort((a, b) => a.closedAt - b.closedAt), startedEarlier, stillOpen: open.length,
    openSince: open.length ? Math.min(...open.map(p => p.openedAt)) : undefined,
  };
}

/** The trades of a broker that only lists its fills. `nameOf` gives the symbol as the journal reads it. */
export function toHistory(prefix: string, executions: Execution[], currency: string, options: Options & { nameOf?: (market: string) => string } = {}): History {
  const { finished, startedEarlier, openSince } = joinExecutions([...executions].sort((a, b) => a.at - b.at), options);
  const seen = new Map<string, number>();
  const trades = finished.map((t): HistoryTrade => {
    const base = `${prefix}:${t.symbol}:${t.direction}:${t.openedAt}`;
    const again = seen.get(base) ?? 0;
    seen.set(base, again + 1);
    return {
      key: again ? `${base}#${again}` : base, market: t.symbol, symbol: options.nameOf?.(t.symbol) ?? t.symbol, direction: t.direction, volume: t.size,
      entryPrice: t.entryPrice, exitPrice: t.exitPrice, openedAt: t.openedAt, closedAt: t.closedAt, timesAreUtc: true,
      profit: t.profit === undefined ? undefined : Number(t.profit.toFixed(2)), fees: Number(t.fees.toFixed(4)), currency: t.currency ?? currency,
    };
  });
  return { trades, startedEarlier, openSince, currency };
}
