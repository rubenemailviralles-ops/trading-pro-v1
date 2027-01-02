import type { Recipe } from './replay/recipe';
import type { StrategySetup } from './replay/strategy';

export interface BacktestTrade {
  id: string;
  tradeNumber: number;
  pair?: string;
  direction?: 'long' | 'short';
  entryPrice?: number | '';
  stopLoss?: number | '';
  exitPrice?: number | '';
  outcome: 'win' | 'loss' | 'breakeven' | '';
  rMultiple: number | ''; // e.g. -1, -0.5, 0, 1, 1.5, 2, 3, etc. or empty string if unlogged
  notes: string;
  date?: string;
  time?: string;
  tags?: string[];
  duration?: number | ''; // duration in minutes
  /** When it opened and closed in UTC seconds, if not on whole minutes */
  moments?: [opened: number, closed: number];
  closedBy?: ClosedBy;
  needsNote?: boolean;
  snapshots?: { close?: Snapshot | null };
  again?: Again;
}

/** What the trader did when the app replayed this losing trade: its result, or null when it was skipped. */
export interface Again { r: number | null; at: number }

/** The level at which the app closed a trade by itself. */
export type ClosedBy = 'stop' | 'trail' | 'target';

/** A stop that moves by itself. At a distance in R it is a number of its own, as some brokers can do that too. */
export interface Trail {
  /**
   * percent: at a share of the price behind the best one. steps: up by this many R each time the price gains as much.
   * atr: this many average ranges behind the best price. candles: past the last ones. swing: past the last turn that has
   * this many candles on both sides. average: on the exponential average of this length.
   */
  kind: 'percent' | 'steps' | 'atr' | 'candles' | 'swing' | 'average';
  size: number;
  seconds: number; // the length of the candles that it follows
}

/** A picture of the chart, with the trader's drawings, at the moment a trade opened or closed. */
export interface Snapshot {
  image: string; // a small picture as a data URL
  at: number; // the moment it shows, in UTC seconds
  isLate?: boolean; // made some time after that moment, such as when the app was closed
}

export type LiveTradeStatus = 'active' | 'won' | 'lost' | 'breakeven';

export interface LiveTrade {
  id: string;
  systemId: string;
  tradeNumber: number;
  pair: string; // e.g. "EUR/USD", "BTC/USDT"
  direction: 'long' | 'short';
  entryPrice: number;
  stopLoss?: number; // unknown for some trades imported from a broker
  takeProfit?: number;
  exitPrice?: number;
  status: LiveTradeStatus;
  rMultiple?: number;
  notes: string;
  date: string;
  time?: string;
  image?: string; // Optional setup diagram or URL path
  // Pictures of the chart that the app took itself. Null once the trader deleted one, so it is not made again
  snapshots?: { open?: Snapshot | null; close?: Snapshot | null };
  duration?: number; // duration in minutes
  tags?: string[];
  closedBy?: ClosedBy;
  riskPercent?: number; // share of the account lost at the first stop, as chosen when it was logged by hand
  propAccount?: string; // the prop firm account it counts for
  needsNote?: boolean; // closed without the trader, who has not written about it yet
  mistakes?: string[];
  again?: Again;
  // Copied from the system when the trade is logged, so later rule edits don't rewrite history
  rulesFollowed?: string[];
  rulesBroken?: string[];
  // Set on open trades that are followed on the live chart
  chart?: {
    stop: number; // where the stop is now. stopLoss keeps the first one, which R is measured by
    trailR?: number; // how far the stop follows behind the best price, in R
    trail?: Trail; // another way in which it moves by itself
    breakEvenR?: number; // the profit, in R, at which it moves to the entry
    since: number; // these levels count from this moment on, in UTC seconds
    trailedTo?: number; // where a trailing stop has moved to since then
    marketId?: string; // the market it was entered on, as some pairs have two sources
    hit?: { price: number; reason: 'stop' | 'target'; time: number; isDismissed?: boolean };
  };
  // Set on trades that came from a broker, or were sent to one
  broker?: {
    key: string; // identifies the trade, so importing it twice adds it once
    name: string;
    volume?: number;
    profit?: number; // in the account's currency
    currency?: string;
    source?: string; // the connection it was imported from, such as "okx:demo", or "okx:import" for a real account with a key that only reads
    fees?: number; // already taken off the profit. While the trade is open, what entering cost
    live?: {
      broker?: 'binance' | 'okx' | 'bybit' | 'gate' | 'oanda'; // Bybit when it is missing, from when that was the only one
      account: 'demo' | 'real';
      symbol: string;
      openedAt: number; // in UTC milliseconds
      risk: number; // money lost at the first stop, fees included
      riskPercent?: number; // the same as a share of the account
    };
  };
}

/** The very rules that a system was tested with, so that the app can check them on any chart */
export interface SystemPlan { recipe: Recipe; setup: StrategySetup }

export interface TradingSystem {
  id: string;
  name: string;
  description: string;
  notes: string;
  rules?: string[]; // setup checklist, ticked off when logging a live trade
  images: string[]; // URLs or Base64 data
  backtests: BacktestTrade[];
  createdAt: string;
  plan?: SystemPlan; // read it with planOf, which also finds the rules of older systems
}

export interface TradingStats {
  totalTrades: number;
  winRate: number;
  averageR: number;
  totalR: number;
  profitFactor: number;
}

export interface JournalEntry {
  date: string; // YYYY-MM-DD
  personalJournal: string;
  marketOpenThoughts: string;
  tradeExecutionThoughts: string;
  endOfDayAnalysis: string;
  disciplineScore?: number; // 1 to 10
  updatedAt?: string;
}

// Where a panel sits on a PC screen. Phones show every panel in one column.
export type BlockZone = 'top' | 'main' | 'side' | 'wide' | 'lower';

export interface BlockLayoutItem {
  id: string;
  name: string;
  visible: boolean;
  color: string;
  neon: boolean;
  order: number;
  tab: 'backtesting' | 'live';
  zone: BlockZone;
  /** Which default place the panel was last moved to, so a new one is applied once */
  placement?: number;
}


