import { CodeTrade, ExitWhy } from './types';
import type { Prices } from './series';

/**
 * Fills the orders of a strategy on past candles. An order that is given on a candle is filled from the next one on,
 * as its price is only known once it has closed. When a candle touches a stop and a target, the stop counts.
 */

export interface Lot { id: string; isLong: boolean; size: number; entrySize: number; entry: number; entryAt: number; stop: number | null; target: number | null; first: { stop: number | null; target: number | null }; stops: CodeTrade['stops']; /** The candle that the order was given on. Only exits from then on belong to it. */ givenAt: number; comment: string }
export interface Order { id: string; isLong: boolean; size: number | null; limit?: number; stop?: number; /** Adds to what is open, or turns it around, instead of netting against it */ isEntry: boolean; oca?: string; sl?: number; tp?: number; expires?: number; comment?: string; givenAt?: number }
export interface ExitRule {
  id: string;
  /** The entry it belongs to. All of them without one. */
  from: string | null;
  size: number | null;
  share: number | null;
  stop?: number; limit?: number;
  /** As distances from the entry */
  loss?: number; profit?: number;
  /** The distances are a share of the entry price, such as 0.02 */
  isShare?: boolean;
  trailPrice?: number; trailAfter?: number; trailBy?: number;
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

export class Broker {
  lots: Lot[] = [];
  trades: CodeTrade[] = [];
  /** Money made by each closed trade, in the units of the code */
  netProfit = 0;
  capital = 10_000;
  pyramiding = 0;
  onClose = false;
  /** Trades for and against can be open together, as on most MetaTrader accounts */
  isHedging = false;
  /** The size of an order that gives none */
  sizeOf: (price: number) => number = () => 1;
  private orders: Order[] = [];
  private exits = new Map<string, ExitRule & { at: number; best: Map<Lot, number>; done: Set<Lot> }>();
  private closing: { from: string | null; size: number | null; why: ExitWhy }[] = [];
  /** Candles on which an entry was asked for */
  asked: { buy: number[]; sell: number[] } = { buy: [], sell: [] };
  onFill?: (lot: Lot) => void;
  onExit?: (lot: Lot, trade: CodeTrade) => void;

  constructor(private readonly p: Prices) {}

  get size() { return this.lots.reduce((sum, l) => sum + (l.isLong ? l.size : -l.size), 0); }
  get averagePrice() { const all = this.lots.reduce((s, l) => s + l.size, 0); return all === 0 ? NaN : this.lots.reduce((s, l) => s + l.size * l.entry, 0) / all; }
  openProfit(price: number) { return this.lots.reduce((s, l) => s + (l.isLong ? 1 : -1) * (price - l.entry) * l.size, 0); }
  get pending() { return this.orders; }

  order(order: Order) {
    const { at } = this.p;
    if (order.isEntry) {
      const same = this.lots.filter(l => l.isLong === order.isLong).length;
      if (same > this.pyramiding && this.lots.length > 0) { this.orders = this.orders.filter(o => o.id !== order.id); return; }
      const list = order.isLong ? this.asked.buy : this.asked.sell;
      if (!isNum(order.limit) && !isNum(order.stop) && list[list.length - 1] !== at) list.push(at);
    }
    this.orders = [...this.orders.filter(o => o.id !== order.id), { ...order, givenAt: at }];
  }
  cancel(id: string) { this.orders = this.orders.filter(o => o.id !== id); this.exits.delete(id); }
  cancelAll() { this.orders = []; this.exits.clear(); }
  /** Takes back orders that only counted for the last candle. Stops at a distance from the entry stay. */
  clearOld() {
    this.orders = this.orders.filter(o => o.limit === undefined && o.stop === undefined);
    this.exits.forEach((r, key) => { if (r.stop !== undefined || r.limit !== undefined) this.exits.delete(key); });
  }
  exit(rule: ExitRule) {
    const key = `${rule.id}|${rule.from ?? ''}`;
    const known = this.exits.get(key);
    this.exits.set(key, { ...rule, at: this.p.at, best: known?.best ?? new Map(), done: known?.done ?? new Set() });
  }
  close(from: string | null, size: number | null = null, why: ExitWhy = 'rule') {
    if (this.lots.some(l => from === null || l.id === from) || this.orders.some(o => o.isEntry)) this.closing.push({ from, size, why });
  }
  /** Closes at once, for code that trades at the price of the moment */
  closeNow(lot: Lot, price: number, size = lot.size, why: ExitWhy = 'rule') { this.fillExit(lot, price, size, why, true); }
  openNow(order: Order, price: number) { return this.fillEntry(order, price); }

  private fillExit(lot: Lot, price: number, size: number, why: ExitWhy, isAtOpen: boolean) {
    const part = Math.min(size, lot.size);
    if (!(part > 0)) return;
    lot.size -= part;
    if (lot.size < lot.entrySize * 1e-9) { lot.size = 0; this.lots = this.lots.filter(l => l !== lot); }
    this.netProfit += (lot.isLong ? 1 : -1) * (price - lot.entry) * part;
    const trade: CodeTrade = { isLong: lot.isLong, entryAt: lot.entryAt, entry: lot.entry, exitAt: this.p.at, exit: price, why, isAtOpen, stop: lot.first.stop, target: lot.first.target, stops: lot.stops, size: part, entrySize: lot.entrySize };
    this.trades.push(trade);
    this.onExit?.(lot, trade);
  }
  private closeSize(size: number, price: number, why: ExitWhy, isLong: boolean) {
    for (const lot of this.lots.filter(l => l.isLong === isLong)) {
      if (!(size > 1e-12)) return;
      const part = Math.min(size, lot.size);
      this.fillExit(lot, price, part, why, true);
      size -= part;
    }
  }
  private fillEntry(order: Order, price: number): Lot | null {
    let size = order.size ?? this.sizeOf(price);
    if (!(size > 0)) return null;
    const against = this.isHedging ? 0 : this.lots.filter(l => l.isLong !== order.isLong).reduce((s, l) => s + l.size, 0);
    if (against > 0) {
      this.closeSize(order.isEntry ? against : size, price, 'signal', !order.isLong);
      if (!order.isEntry) size -= against;
      if (!(size > 1e-12)) return null;
    }
    const [stop, target] = [isNum(order.sl) ? order.sl : null, isNum(order.tp) ? order.tp : null];
    const lot: Lot = { id: order.id, isLong: order.isLong, size, entrySize: size, entry: price, entryAt: this.p.at, stop, target, first: { stop, target }, stops: stop === null ? [] : [{ at: this.p.at, price: stop }], givenAt: order.givenAt ?? this.p.at, comment: order.comment ?? '' };
    this.lots.push(lot);
    this.onFill?.(lot);
    return lot;
  }
  private setStop(lot: Lot, price: number, at: number) {
    if (lot.stop === price) return;
    lot.stop = price;
    if (lot.first.stop === null && lot.entryAt >= at - 1) lot.first.stop = price;
    lot.stops.push({ at, price });
  }
  /** Changes the stop or target of a trade that is open */
  protect(lot: Lot, stop: number | null, target: number | null) {
    if (stop === null) lot.stop = null; else this.setStop(lot, stop, this.p.at);
    if (lot.first.target === null && target !== null && lot.entryAt >= this.p.at - 1) lot.first.target = target;
    lot.target = target;
  }

  /** What was given on the candle before is filled at the open of this one, or at its price during it. */
  atOpen(price = this.p.open[this.p.at]) {
    const closing = this.closing;
    this.closing = [];
    closing.forEach(({ from, size, why }) => {
      let left = size ?? Infinity;
      this.lots.filter(l => from === null || l.id === from).forEach(l => { const part = Math.min(l.size, left); this.fillExit(l, price, part, why, true); left -= part; });
    });
    for (const order of [...this.orders]) {
      if (isNum(order.limit) || isNum(order.stop)) continue;
      this.orders = this.orders.filter(o => o !== order);
      if (order.isEntry && this.lots.filter(l => l.isLong === order.isLong).length > this.pyramiding) continue;
      this.fillEntry(order, price);
    }
  }

  /** Orders with a price, stops and targets, on the way through this candle. */
  during() {
    const { p } = this;
    const { at } = p;
    const [open, high, low] = [p.open[at], p.high[at], p.low[at]];
    const fillPending = () => {
      // The nearest to the open is reached first
      const reached = this.orders.flatMap(order => {
        const up = order.isLong;
        let price: number | null = null;
        if (isNum(order.stop) && !isNum(order.limit)) price = up ? (open >= order.stop ? open : high >= order.stop ? order.stop : null) : open <= order.stop ? open : low <= order.stop ? order.stop : null;
        else if (isNum(order.limit) && !isNum(order.stop)) price = up ? (open <= order.limit ? open : low <= order.limit ? order.limit : null) : open >= order.limit ? open : high >= order.limit ? order.limit : null;
        else if (isNum(order.limit) && isNum(order.stop)) price = (up ? high >= order.stop && low <= order.limit : low <= order.stop && high >= order.limit) ? order.limit : null;
        return price === null ? [] : [{ order, price }];
      }).sort((a, b) => Math.abs(a.price - open) - Math.abs(b.price - open));
      for (const { order, price } of reached) {
        if (!this.orders.includes(order)) continue;
        this.orders = this.orders.filter(o => o !== order);
        if (order.oca) this.orders = this.orders.filter(o => o.oca !== order.oca);
        if (order.isEntry && this.lots.filter(l => l.isLong === order.isLong).length > this.pyramiding) continue;
        if (order.isEntry) { const list = order.isLong ? this.asked.buy : this.asked.sell; if (list[list.length - 1] !== at) list.push(at); } // only known once price came there
        const lot = this.fillEntry(order, price);
        // It opened during the candle: the far side of it can still hit the stop
        if (lot) this.hitLevels(lot, price, high, low, false);
      }
      this.orders = this.orders.filter(o => o.expires === undefined || o.expires > p.time[at]);
    };
    [...this.lots].forEach(l => this.hitLevels(l, open, high, low, true));
    fillPending();
    // Exits that go with what was opened, and trailing stops for the next candle
    this.lots.forEach(l => this.trail(l, high, low));
  }

  private rulesFor(lot: Lot) { return [...this.exits.values()].filter(r => (r.from === null || r.from === lot.id) && r.at >= lot.givenAt && !r.done.has(lot)); }

  private hitLevels(lot: Lot, open: number, high: number, low: number, isAtOpen: boolean) {
    const side = lot.isLong ? 1 : -1;
    const { at } = this.p;
    const check = (stop: number | null | undefined, target: number | null | undefined, size: number, isTrail: boolean, done?: () => void): boolean => {
      if (!(lot.size > 0)) return true;
      const worst = lot.isLong ? low : high;
      const best = lot.isLong ? high : low;
      if (isNum(stop)) {
        if (side * (open - stop) <= 0 && isAtOpen) { this.fillExit(lot, open, size, isTrail ? 'trail' : 'stop', false); done?.(); return true; }
        if (side * (worst - stop) <= 0) { this.fillExit(lot, stop, size, isTrail ? 'trail' : 'stop', false); done?.(); return true; }
      }
      if (isNum(target)) {
        if (side * (open - target) >= 0 && isAtOpen) { this.fillExit(lot, open, size, 'target', false); done?.(); return true; }
        if (side * (best - target) >= 0) { this.fillExit(lot, target, size, 'target', false); done?.(); return true; }
      }
      return false;
    };
    for (const rule of this.rulesFor(lot)) {
      const unit = rule.isShare ? lot.entry : 1;
      const fixed = isNum(rule.stop) ? rule.stop : isNum(rule.loss) ? lot.entry - side * rule.loss * unit : null;
      const target = isNum(rule.limit) ? rule.limit : isNum(rule.profit) ? lot.entry + side * rule.profit * unit : null;
      const peak = rule.best.get(lot);
      const trailing = peak !== undefined && isNum(rule.trailBy) ? peak - side * rule.trailBy * unit : null;
      const stop = fixed === null ? trailing : trailing === null ? fixed : side > 0 ? Math.max(fixed, trailing) : Math.min(fixed, trailing);
      if (stop !== null) this.setStop(lot, stop, at);
      if (target !== null && lot.first.target === null && lot.entryAt >= at - 1) lot.first.target = target;
      const size = rule.size ?? (rule.share === null ? lot.size : lot.entrySize * (rule.share / 100));
      const isTrail = stop !== null && lot.first.stop !== null && side * (stop - lot.first.stop) > 0;
      check(stop, target, size, isTrail || (trailing !== null && stop === trailing), () => rule.done.add(lot));
    }
    if (lot.stop !== null || lot.target !== null) {
      const isOwn = this.rulesFor(lot).length === 0;
      if (isOwn) check(lot.stop, lot.target, lot.size, lot.first.stop !== null && lot.stop !== null && side * (lot.stop - lot.first.stop) > 0);
    }
  }
  private trail(lot: Lot, high: number, low: number) {
    const side = lot.isLong ? 1 : -1;
    const best = lot.isLong ? high : low;
    this.rulesFor(lot).forEach(rule => {
      if (!isNum(rule.trailBy)) return;
      const from = isNum(rule.trailPrice) ? rule.trailPrice : isNum(rule.trailAfter) ? lot.entry + side * rule.trailAfter : lot.entry;
      const peak = rule.best.get(lot);
      if (peak === undefined ? side * (best - from) >= 0 : side * (best - peak) > 0) rule.best.set(lot, best);
    });
  }

  /** Ends the test with what is still open. */
  finish() {
    const last = this.p.close[this.p.at];
    [...this.lots].forEach(l => this.fillExit(l, last, l.size, 'end', false));
  }
}
