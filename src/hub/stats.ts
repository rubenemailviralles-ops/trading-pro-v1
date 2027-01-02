import { maxDrawdownR, scoreTrades, sortChronologically } from '../analytics';
import { INITIAL_SYSTEMS } from '../data';
import { BacktestTrade, LiveTrade, TradingSystem } from '../types';
import { Kind, Stats } from './types';

const CURVE_POINTS = 60;
const round = (value: number) => Number(value.toFixed(3));
/** The app begins with examples whose results are made up. */
const isExample = (system: TradingSystem) => INITIAL_SYSTEMS.some(s => s.id === system.id);

/** The running total after each trade, thinned out to what a small line can show. It always ends on the last one. */
export const curveOf = (results: number[]): number[] => {
  let total = 0;
  const all = results.map(r => round(total += r));
  if (all.length <= CURVE_POINTS) return all;
  return Array.from({ length: CURVE_POINTS }, (_, i) => all[Math.round((i / (CURVE_POINTS - 1)) * (all.length - 1))]);
};

const summarize = (kind: Kind, system_id: string | null, trades: LiveTrade[]): Stats[] => {
  if (trades.length === 0) return [];
  const score = scoreTrades(trades);
  const results = trades.map(t => t.rMultiple ?? 0);
  return [{
    kind, system_id, trades: score.trades, win_rate: round(score.winRate), total_r: round(score.totalR), avg_r: round(score.avgR),
    profit_factor: score.profitFactor === null ? null : round(score.profitFactor), drawdown_r: round(maxDrawdownR(results)), curve: curveOf(results),
  }];
};

/** A backtest as a live trade, so that both are scored by the same rules. */
const STATUS = { win: 'won', loss: 'lost', breakeven: 'breakeven' } as const;
const asLive = (t: BacktestTrade): LiveTrade[] => (t.outcome === '' || t.rMultiple === '' ? [] : [{
  id: t.id, systemId: '', tradeNumber: t.tradeNumber, pair: '', direction: 'long', entryPrice: 0, status: STATUS[t.outcome], rMultiple: Number(t.rMultiple), notes: '', date: '',
}]);

/** What others get to see: all trades together, and apart for each system that is also in the hub. Never single trades. */
export const statsToShow = (systems: TradingSystem[], liveTrades: LiveTrade[], show: { live: boolean; test: boolean }): Stats[] => {
  const closed = sortChronologically(liveTrades.filter(t => t.status !== 'active' && t.rMultiple !== undefined));
  const tested = systems.filter(s => !isExample(s)).map(s => ({ system: s, trades: s.backtests.flatMap(asLive) }));
  const shared = new Map(systems.flatMap(s => (s.sharedId ? [[s.sharedId, s] as const] : [])));
  return [
    ...(show.live ? [...summarize('live', null, closed), ...[...shared].flatMap(([id, s]) => summarize('live', id, closed.filter(t => t.systemId === s.id)))] : []),
    ...(show.test ? [...summarize('test', null, tested.flatMap(t => t.trades)), ...[...shared].flatMap(([id, s]) => summarize('test', id, tested.find(t => t.system === s)?.trades ?? []))] : []),
  ];
};

const SETTING = 'hub_show_stats';
export const readShow = (): { live: boolean; test: boolean } => {
  const saved = (localStorage.getItem(SETTING) ?? '').split(',');
  return { live: saved.includes('live'), test: saved.includes('test') };
};
export const SHOW_CHANGED = 'hub-show-changed';
export const saveShow = (show: { live: boolean; test: boolean }) => {
  localStorage.setItem(SETTING, [show.live && 'live', show.test && 'test'].filter(Boolean).join());
  window.dispatchEvent(new Event(SHOW_CHANGED));
};
