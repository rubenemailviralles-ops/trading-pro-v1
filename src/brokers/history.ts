import { BrokerTrade } from '../brokerImport';

// Turns what brokers write down into finished trades for the journal.

export interface HistoryTrade extends BrokerTrade {
  /** The market as the broker names it. */
  market: string;
}

export interface History {
  trades: HistoryTrade[];
  /** Positions that were opened before the period, so their entry is unknown. */
  startedEarlier: number;
  /** When the oldest position that is still open began. The next sync starts there. */
  openSince?: number;
  currency: string;
}

/** Reads what was closed in a period. Brokers without a limit of their own may also give older trades. */
export type ReadHistory = (since: number, until: number, onProgress?: (done: number) => void) => Promise<History>;

export const roundPrice = (price: number): number => Number(price.toPrecision(10));

// --- Joining single fills ------------------------------------------------------------

export interface Fill {
  symbol: string;
  side: 'Buy' | 'Sell';
  orderId: string;
  price: number;
  size: number;
  /** How much of the size closed a position. The rest opened one. */
  closing: number;
  at: number;
  /** What the closing part made before fees, and what the whole fill cost, where the broker says so for each fill. */
  profit?: number;
  fee?: number;
}

export interface FinishedPosition {
  symbol: string;
  direction: 'long' | 'short';
  openedAt: number;
  closedAt: number;
  opened: number;
  openedValue: number;
  closed: number;
  closedValue: number;
  openOrders: Set<string>;
  closeOrders: Set<string>;
  profit: number;
  fees: number;
}

/** A trade runs from the first fill that opens a position until it is fully closed, however many orders that took. Fills come oldest first. */
export function joinFills(fills: Fill[]): { finished: FinishedPosition[]; startedEarlier: number; openSince?: number } {
  const positions = new Map<string, FinishedPosition>();
  const earlier = new Set<string>();
  const finished: FinishedPosition[] = [];

  fills.forEach(({ symbol, side, orderId, price, size, closing, at, profit = 0, fee = 0 }) => {
    const opening = size - closing;
    if (closing > 0) {
      const direction = side === 'Sell' ? 'long' : 'short';
      const key = `${symbol}/${direction}`;
      const position = positions.get(key);
      const left = position ? position.opened - position.closed : 0;
      if (!position || closing > left * 1.000001) {
        earlier.add(`${key}/${orderId}`);
        positions.delete(key);
      } else {
        position.closed += closing;
        position.closedValue += closing * price;
        position.closeOrders.add(orderId);
        position.profit += profit;
        position.fees += (fee * closing) / size;
        position.closedAt = at;
        if (position.opened - position.closed <= position.opened * 1e-6) {
          finished.push(position);
          positions.delete(key);
        }
      }
    }
    if (opening > size * 1e-6) {
      const direction = side === 'Buy' ? 'long' : 'short';
      const key = `${symbol}/${direction}`;
      const position = positions.get(key) ?? {
        symbol, direction, openedAt: at, closedAt: at, opened: 0, openedValue: 0, closed: 0, closedValue: 0, openOrders: new Set<string>(), closeOrders: new Set<string>(), profit: 0, fees: 0,
      };
      position.opened += opening;
      position.openedValue += opening * price;
      position.openOrders.add(orderId);
      position.fees += (fee * opening) / size;
      positions.set(key, position);
    }
  });

  const openTimes = [...positions.values()].map(p => p.openedAt);
  return { finished, startedEarlier: earlier.size, openSince: openTimes.length ? Math.min(...openTimes) : undefined };
}

/**
 * Works out which part of each fill closed a position, for brokers that do not say. Going back from what is held
 * now gives what was held at the start. A position from before the period is left out until it is gone.
 * Fills are of one market, oldest first, and `heldNow` is negative for a short.
 */
export function splitFills(fills: Omit<Fill, 'closing'>[], heldNow: number): { fills: Fill[]; startedEarlier: number } {
  const signed = (fill: { side: string; size: number }) => (fill.side === 'Buy' ? fill.size : -fill.size);
  const smallest = Math.min(...fills.map(f => f.size), Infinity) * 1e-6;
  let held = heldNow - fills.reduce((sum, fill) => sum + signed(fill), 0);
  if (Math.abs(held) < smallest) held = 0;
  let isEarlier = held !== 0;
  const startedEarlier = isEarlier && fills.length > 0 ? 1 : 0;
  const result: Fill[] = [];
  for (const fill of fills) {
    const change = signed(fill);
    const closing = held * change < 0 ? Math.min(fill.size, Math.abs(held)) : 0;
    held += change;
    if (Math.abs(held) < smallest) held = 0;
    if (!isEarlier) {
      result.push({ ...fill, closing });
    } else if (held === 0 || closing > 0 && fill.size - closing > smallest) {
      isEarlier = false;
      // What is left of a fill that turned the position round opens the first trade we know all of
      const rest = fill.size - closing;
      if (held !== 0) result.push({ ...fill, size: rest, closing: 0, profit: 0, fee: fill.fee && (fill.fee * rest) / fill.size });
    }
  }
  return { fills: result, startedEarlier };
}

// --- Stops ---------------------------------------------------------------------------

/** A stop order as it was placed, for a position in one direction. */
export interface PlacedStop {
  market: string;
  direction: 'long' | 'short';
  price: number;
  at: number;
}

/** The first stop a trade had, which says what was risked. */
export function findStop(stops: PlacedStop[], { market, direction, entryPrice, openedAt, closedAt }: Pick<HistoryTrade, 'market' | 'direction' | 'entryPrice' | 'openedAt' | 'closedAt'>): Pick<BrokerTrade, 'stopLoss' | 'stopIsOriginal'> {
  const first = stops
    .filter(s => s.market === market && s.direction === direction && s.price > 0 && s.at >= openedAt - 5000 && s.at <= closedAt
      && (direction === 'long' ? s.price < entryPrice : s.price > entryPrice))
    .sort((a, b) => a.at - b.at)[0];
  return first ? { stopLoss: first.price, stopIsOriginal: first.at <= openedAt + 60_000 } : {};
}
