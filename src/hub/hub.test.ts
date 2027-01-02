// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { BacktestTrade, LiveTrade, TradingSystem } from '../types';
import { floatingR, phaseOf, reportLive, reportTest, shortTime, sinceJoining, spoken, standings, timeLeft } from './contest';
import { curveOf, statsToShow } from './stats';
import { BoardTrade, Competition, Entry } from './types';

const START = Date.parse('2027-01-01T08:00:00Z');
const at = (minutes: number) => new Date(START + minutes * 60_000).toISOString();

const competition: Competition = {
  id: 'c', community_id: null, host_id: 'host', ended_at: null, created_at: at(0), name: 'Sprint', about: '', kind: 'live', scoring: 'r', account: 'any',
  broker_only: false, markets: [], max_trades: null, minutes_per_trade: 90, minutes_per_person: null, can_join_late: true, starts_at: at(0), ends_at: at(600),
};
const entry = (user_id: string, more: Partial<Entry> = {}): Entry => ({ competition_id: 'c', user_id, joined_at: at(0), show_money: false, has_left: false, is_removed: false, ...more });
let made = 0;
const trade = (user_id: string, score_r: number, more: Partial<BoardTrade> = {}): BoardTrade => ({
  user_id, trade_id: `t${++made}`, pair: 'BTC/USD', direction: 'long', entry: 100, stop: 90, target: null, exit: null, r: score_r, money: null, currency: null, source: 'typed',
  account: null, is_open: false, opened_at: at(made), closed_at: at(made + 1), counts: true, score_r, score_money: 0, why: null, ...more,
});

describe('standings', () => {
  const places = (entries: Entry[], board: BoardTrade[], prices = new Map<string, number>()) => standings(competition, entries, board, prices).map(r => [r.userId, r.place, r.score]);

  it('puts the best result first, and who has no trade yet below who lost', () => {
    expect(places([entry('idle'), entry('down'), entry('up')], [trade('down', -1), trade('up', 2)])).toEqual([['up', 1, 2], ['down', 2, -1], ['idle', 3, 0]]);
  });
  it('shares a place between equal results', () => {
    expect(places([entry('a'), entry('b'), entry('c')], [trade('a', 2), trade('b', 2), trade('c', 1)]).map(r => r[1])).toEqual([1, 1, 3]);
  });
  it('leaves out removed traders and trades that do not count, and puts who left last', () => {
    expect(places([entry('gone', { has_left: true }), entry('out', { is_removed: true }), entry('a')], [trade('gone', 9), trade('out', 9), trade('a', 1), trade('a', 5, { counts: false })]))
      .toEqual([['a', 1, 1], ['gone', 2, 9]]);
  });
  it('keeps open trades apart from the score', () => {
    const [row] = standings(competition, [entry('a')], [trade('a', 1), trade('a', 0, { is_open: true, closed_at: null })], new Map([['BTC/USD', 105]]));
    expect([row.score, row.floating, row.trades, row.open.length]).toEqual([1, 0.5, 1, 1]);
  });
});

it('measures an open trade against its own stop', () => {
  expect(floatingR(trade('a', 0, { entry: 100, stop: 90 }), 120)).toBe(2);
  expect(floatingR(trade('a', 0, { direction: 'short', entry: 100, stop: 110 }), 105)).toBe(-0.5);
  expect(floatingR(trade('a', 0, { stop: null }), 120)).toBeNull();
  expect(floatingR(trade('a', 0), undefined)).toBeNull();
});

it('ends when the host ends it or when the timer does, whichever is first', () => {
  expect(phaseOf(competition, START - 1)).toBe('soon');
  expect(phaseOf(competition, START)).toBe('running');
  expect(phaseOf(competition, START + 600 * 60_000)).toBe('over');
  expect(phaseOf({ ...competition, ended_at: at(5) }, START + 6 * 60_000)).toBe('over');
  expect(phaseOf({ ...competition, ends_at: null }, START + 1e12)).toBe('running');
});

it('tells times in a few letters', () => {
  expect([59_000, 3_600_000, 5_400_000, 90_000_000, -5].map(shortTime)).toEqual(['00:59', '1h', '1h 30m', '1d 1h', '00:00']);
  expect([1, 90, 120, 1440].map(spoken)).toEqual(['1 minute', '90 minutes', '2 hours', '1 day']);
  expect(timeLeft(competition, at(0), START + 60 * 60_000)).toBe(30 * 60_000);
  expect(timeLeft({ minutes_per_trade: null }, at(0), START)).toBeNull();
});

const live = (id: string, openedMs: number, more: Partial<LiveTrade> = {}): LiveTrade => ({
  id, systemId: 's', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, status: 'active', notes: '', date: '',
  broker: { live: { openedAt: openedMs } } as LiveTrade['broker'], ...more,
});

it('only tells a live competition about trades opened since joining', () => {
  const trades = [live('old', START - 120_000), live('new', START + 60_000)];
  expect(sinceJoining(trades, entry('me')).map(t => t.id)).toEqual(['new']);
  expect(reportLive(trades[1])).toMatchObject({ trade_id: 'new', is_open: true, opened_at: at(1), source: 'broker' });
  expect(reportLive(trades[1])).not.toHaveProperty('r');
  expect(reportLive({ ...trades[1], status: 'won', rMultiple: 2, duration: 30 })).toMatchObject({ is_open: false, r: 2, closed_at: at(31) });
});

const test = (id: string, rMultiple: number | '', outcome: BacktestTrade['outcome'] = ''): BacktestTrade => ({ id, tradeNumber: 1, outcome, rMultiple, notes: '' });

it('counts a backtest once it has a result in R', () => {
  expect([test('empty', ''), test('win only', '', 'win'), test('r', -1), test('zero', 0, 'breakeven')].flatMap(reportTest).map(t => [t.trade_id, t.r])).toEqual([['r', -1], ['zero', 0]]);
});

describe('stats that others see', () => {
  const system = (id: string, backtests: BacktestTrade[], sharedId?: string): TradingSystem => ({ id, name: id, description: 'Mine', notes: '', images: [], backtests, createdAt: at(0), sharedId });
  const systems = [system('a', [test('1', 2, 'win'), test('2', -1, 'loss')], 'hub-a'), system('b', [test('3', 3, 'win')])];

  it('shows nothing that was not chosen', () => {
    expect(statsToShow(systems, [], { live: true, test: false })).toEqual([]);
  });
  it('adds all systems together, and only shared ones apart', () => {
    const stats = statsToShow(systems, [], { live: true, test: true });
    expect(stats.map(s => [s.kind, s.system_id, s.trades, s.total_r])).toEqual([['test', null, 3, 4], ['test', 'hub-a', 2, 1]]);
    expect(stats[1]).toMatchObject({ win_rate: 50, avg_r: 0.5, drawdown_r: 1, curve: [2, 1] });
  });
  it('thins a long curve and still ends on the total', () => {
    const curve = curveOf(Array(500).fill(0.1));
    expect([curve.length, curve.at(-1)]).toEqual([60, 50]);
  });
});
