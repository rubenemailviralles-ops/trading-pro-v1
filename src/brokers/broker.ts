import { checkLevels, Direction } from '../replay/engine';
import type { ReadHistory } from './history';

// What every broker has in common. Each broker has a file of its own next to this one, and brokers/index.ts lists them.

export type TradeAccount = 'demo' | 'real';
export type BrokerId = 'binance' | 'okx' | 'bybit' | 'gate' | 'oanda';

/** A failure worded for the trader. */
export class BrokerError extends Error {
  /**
   * `code` is the broker's own, or none when it never answered. An order may have gone through all the same when
   * `isUnsure`, so it has to be looked up and never sent again.
   */
  constructor(message: string, readonly code?: number | string, readonly isUnsure = code === undefined) { super(message); }
}

/** The order is known to have opened nothing, so sending a new one cannot open the trade twice. */
export class NotOpened extends BrokerError {}

/** Reaches one account at one broker. Saved on this device only, apart from the app's data and never in a backup. */
export interface TradeKey {
  broker: BrokerId;
  account: TradeAccount;
  region: string;
  /** The public half of the key, or the whole token at a broker that has no secret. */
  apiKey: string;
  /** Signs requests. The browser never gives the secret back, so it cannot be copied out of the app. */
  key?: CryptoKey;
  passphrase?: string;
  /** Which account to trade on, where one key can open several. */
  accountId?: string;
}

/** What the trader types in to connect. */
export interface Credentials {
  region: string;
  apiKey: string;
  secret: string;
  passphrase: string;
  accountId?: string;
}

/** Sizes are always in units of the market, such as coins or euros, also at brokers that count in contracts. */
export interface Contract {
  symbol: string;
  tick: string;
  step: string;
  minSize: number;
  maxSize: number;
  minValue: number;
}

export interface AccountRules {
  contract: Contract;
  takerFee: number;
  /** The broker gave the fee of this account. Otherwise it is the standard one. */
  isFeeExact: boolean;
  isIsolated: boolean;
}

export interface Quote extends AccountRules {
  bid: number;
  ask: number;
  /** Everything in the trading account, in its own currency. The risk is a share of this. */
  equity: number;
  /** What is free for new trades, or null when the broker does not say. */
  available: number | null;
  leverage: number | null;
  isHedged: boolean;
  hasPosition: boolean;
  /** The account's currency. */
  currency: string;
  /** What one unit of the price's currency is worth in the account's currency. */
  rate: number;
}

/** A trade that is open at the broker, with the exits that the broker really holds. */
export interface OpenPosition {
  symbol: string;
  direction: Direction;
  size: number;
  stopLoss: number | null;
  takeProfit: number | null;
  /** How far the stop follows behind the price, when the broker trails it. */
  trailing: number | null;
}

/** Those left out stay as they are, and null removes one. */
export interface Exits {
  stopLoss?: string;
  takeProfit?: string | null;
  trailingStop?: string | null;
}

export interface OrderResult {
  orderId: string;
  size: number;
  price: number;
  /** Paid for this order in the account's currency, or null when the broker did not say. */
  fee: number | null;
  at: number;
}

export interface Closing {
  size: number;
  price: number;
  /** After fees, in the account's currency. */
  profit: number;
  fees: number;
  at: number;
}

/** What an account holds right now. */
export interface AccountState {
  /** The account's currency, and the one of every amount in its ledger. */
  currency: string;
  /** Everything in the account, with open trades counted at their value now. */
  equity: number;
  /** What the open trades have made or lost so far. */
  openProfit: number;
  /** What is free for new trades, or null when the broker does not say. */
  available: number | null;
}

/**
 * One change to the balance. Transfers are everything that did not come from trading: deposits, withdrawals and
 * bonuses. A cost is negative.
 */
export interface LedgerEntry {
  at: number;
  kind: 'trade' | 'fee' | 'funding' | 'transfer';
  amount: number;
}

/** An open line to one account. */
export interface BrokerSession {
  /** Refuses a key that cannot trade, or that can take money out where the broker lets the app see that. */
  check: () => Promise<void>;
  /** What rarely changes, so it is asked once per connection. */
  readRules: (symbol: string) => Promise<AccountRules>;
  readQuote: (rules: AccountRules) => Promise<Quote>;
  /** Sends an entry that fills at once within the price limit. What is left of it is cancelled. */
  sendEntry: (quote: Quote, direction: Direction, order: SizedOrder, linkId: string) => Promise<unknown>;
  /** How an order ended, null while it is still being worked on, or undefined when the broker has no such order. */
  findOrder: (symbol: string, linkId: string) => Promise<OrderResult | null | undefined>;
  readPositions: (symbols: string[]) => Promise<OpenPosition[]>;
  setExits: (position: OpenPosition, exits: Exits) => Promise<void>;
  closePosition: (position: OpenPosition) => Promise<unknown>;
  /** What the broker has written down about the exits of a trade since it opened. */
  readClosing: (symbol: string, direction: Direction, openedAt: number) => Promise<Closing | null>;
  /** Refuses a key that cannot be used for importing only, as far as the broker lets the app see that. */
  checkImport: () => Promise<void>;
  /** Every trade that was closed in a period, in all markets and wherever it was placed. */
  readHistory: ReadHistory;
  readAccount: () => Promise<AccountState>;
  /** Every change to the balance since then, in any order. */
  readLedger: (since: number) => Promise<LedgerEntry[]>;
}

export interface Broker {
  id: BrokerId;
  name: string;
  /** What it offers, in a few words. */
  offers: string;
  /** The broker's own symbol for each market of the live chart that it has. */
  symbols: Record<string, string>;
  regions: Record<string, { name: string; api: string; site: string }>;
  /** The demo account has one address for everyone, so there is no region to pick. */
  demoHasRegions: boolean;
  hash?: 'SHA-256' | 'SHA-512';
  /** What the broker calls the parts of a key. Those left out do not exist there. */
  labels: { apiKey: string; secret?: string; passphrase?: string; accountId?: string };
  /** Where and how to make a key. */
  steps: Record<TradeAccount, string[]>;
  keyPage: Record<TradeAccount, string>;
  /** The app can see whether a key may withdraw, and refuses it. Otherwise the trader has to look. */
  seesWithdrawals: Record<TradeAccount, boolean>;
  /** The stop goes along with the entry. Otherwise it follows right after, and a lost connection could come in between. */
  sendsStopWithEntry: boolean;
  canTrail: boolean;
  /** What a trade costs there without a discount, for the app to show. */
  standardFee: string;
  /** How far back its history can be read. */
  historyDays: number;
  /** How to make a key that can only read. */
  importSteps: string[];
  open: (key: TradeKey) => Promise<BrokerSession>;
}

// --- Sizes and prices ---------------------------------------------------------------

export const number = (text?: string | number | null): number => Number(text) || 0;
/** Writes a small number out in full, so 1e-7 becomes 0.0000001. */
export const plain = (value: number): string => (Number.isInteger(value) ? String(value) : value.toFixed(12).replace(/0+$/, ''));
/** Dollars and the coins worth one. Other coins in an account change in value by themselves, so they are left out of the ledger. */
export const isDollar = (currency: string): boolean => /^USD/.test(currency);
/** The parts of one entry that are not zero. */
export const entriesOf = (at: number, parts: Partial<Record<LedgerEntry['kind'], number>>): LedgerEntry[] =>
  (Object.entries(parts) as [LedgerEntry['kind'], number][]).filter(([, amount]) => amount !== 0).map(([kind, amount]) => ({ at, kind, amount }));
/** Products such as 0.01 × 3 without the noise at the end. */
export const tidy = (value: number): number => Number(value.toPrecision(12));

const placesOf = (step: string): number => (step.replace(/0+$/, '').split('.')[1] ?? '').length;
/** Rounds to a step of the broker's, down unless told otherwise. */
export const toStep = (value: number, step: string, round: (value: number) => number = v => Math.floor(v + 1e-9)): string =>
  (round(value / Number(step)) * Number(step)).toFixed(placesOf(step));

export const money = (amount: number, currency = 'USD'): string => {
  const isDollar = /^USD[TC]?$/.test(currency);
  return `${amount < 0 ? '-' : ''}${isDollar ? '$' : ''}${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${isDollar ? '' : ` ${currency}`}`;
};

/** The most that can be risked on one trade, so a slip such as 10 for 1.0 is caught. */
export const MAX_RISK_PERCENT = 10;
/** An entry may cost this share of the stop distance more than the price shown. Beyond that it is not filled. */
const ENTRY_SLACK = 0.03;

export interface OrderPlan {
  direction: Direction;
  stop: number;
  target: number | null;
  riskPercent: number;
}

/** The worst price and the largest size that an order may still have. */
export interface OrderCap {
  price: number;
  size: number;
}

/** The price a new trade gets right now: a buyer pays the higher one of the two. */
export const entryPrice = ({ bid, ask }: Pick<Quote, 'bid' | 'ask'>, direction: Direction) => (direction === 'long' ? ask : bid);
export const isWorse = (price: number, than: number, direction: Direction) => (direction === 'long' ? price > than : price < than);

export interface SizedOrder {
  size: string;
  /** The price it should fill at, and the worst one it may fill at. */
  entry: number;
  limit: string;
  stop: string;
  target: string | null;
  // Everything below is in the account's currency
  value: number;
  /** Money lost at the stop with fees, and as a share of the account. */
  loss: number;
  lossPercent: number;
  /** Money made at the target after fees. */
  gain: number | null;
  entryFee: number;
  stopFee: number;
  targetFee: number | null;
}

/**
 * The largest size that loses no more than the chosen share of the account at the stop, with the fees of both the
 * entry and the exit counted. Gives a text instead when the trade cannot be placed like this. With a cap it never
 * fills at a worse price than that one.
 */
export function sizeOrder(quote: Quote, { direction, stop: wantedStop, target: wantedTarget, riskPercent }: OrderPlan, name: string, cap?: OrderCap): SizedOrder | string {
  const { contract, bid, ask, equity, takerFee, rate, currency } = quote;
  const isLong = direction === 'long';
  const side = isLong ? 1 : -1;
  const entry = entryPrice(quote, direction);
  const show = (amount: number) => money(amount, currency);

  if (quote.hasPosition) return `You already have a ${contract.symbol} trade open on ${name}. Close it first, as ${name} would merge the two and change what you risk.`;
  if (!(riskPercent > 0)) return 'Enter how much of your account to risk.';
  if (riskPercent > MAX_RISK_PERCENT) return `The most you can risk on one trade is ${MAX_RISK_PERCENT}%.`;
  if (!(equity > 0)) return `Your ${name} trading account is empty.`;
  if (!(rate > 0)) return `${name} did not say what this market is worth in ${currency}, so the size cannot be worked out.`;
  const stop = toStep(wantedStop, contract.tick, Math.round);
  const target = wantedTarget === null ? null : toStep(wantedTarget, contract.tick, Math.round);
  // A stop triggers on the other side of the spread
  const wrong = checkLevels(direction, isLong ? bid : ask, Number(stop), target === null ? null : Number(target));
  if (wrong) return wrong;

  const distance = Math.abs(entry - Number(stop));
  const lossPerUnit = (distance + takerFee * (entry + Number(stop))) * rate;
  const size = toStep(Math.min((equity * riskPercent) / 100 / lossPerUnit, cap?.size ?? Infinity), contract.step);
  const amount = Number(size);
  if (amount < contract.minSize || amount * entry < contract.minValue) {
    const smallest = Math.max(contract.minSize, Number(toStep(contract.minValue / entry, contract.step, Math.ceil)));
    return `${name}'s smallest trade here would risk ${((smallest * lossPerUnit * 100) / equity).toFixed(2)}% of your account (${show(smallest * lossPerUnit)}). Use a closer stop or a higher risk.`;
  }
  if (amount > contract.maxSize) return `This is larger than ${name} allows in one trade. Use a wider stop or a lower risk.`;
  if (quote.isIsolated && quote.leverage && distance / entry >= 0.9 / quote.leverage) {
    return `At ${quote.leverage}x leverage ${name} would close this trade before your stop. Lower the leverage on ${name} or use a closer stop.`;
  }
  const value = amount * entry * rate;
  const margin = quote.leverage ? value / quote.leverage + value * takerFee * 2 : 0;
  if (quote.available !== null && margin > quote.available) {
    return `This trade needs about ${show(margin)} free at ${quote.leverage}x leverage, and you have ${show(quote.available)}. Use a wider stop, a lower risk, or raise the leverage on ${name}.`;
  }

  const loss = amount * lossPerUnit;
  const targetFee = target === null ? null : amount * Number(target) * takerFee * rate;
  const entryFee = value * takerFee;
  const slack = entry + side * Math.max(distance * ENTRY_SLACK, Number(contract.tick));
  const worst = cap && isWorse(slack, cap.price, direction) ? cap.price : slack;
  return {
    size, entry, stop, target, value, loss,
    limit: toStep(worst, contract.tick, isLong ? v => Math.floor(v + 1e-9) : v => Math.ceil(v - 1e-9)),
    lossPercent: (loss * 100) / equity,
    entryFee,
    stopFee: amount * Number(stop) * takerFee * rate,
    targetFee,
    gain: target === null ? null : amount * Math.abs(Number(target) - entry) * rate - entryFee - targetFee!,
  };
}
