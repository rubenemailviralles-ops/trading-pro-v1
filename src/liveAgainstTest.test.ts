import { describe, expect, it } from 'vitest';
import { compareWithTest, judgeAgainst, scoreR } from './liveAgainstTest';
import { BacktestTrade, LiveTrade } from './types';

const backtests = (rs: (number | '')[], pair = 'BTC/USDT') => rs.map((rMultiple, i): BacktestTrade => ({ id: `b${i}`, tradeNumber: i + 1, pair, outcome: rMultiple === '' ? '' : rMultiple > 0 ? 'win' : 'loss', rMultiple, notes: '' }));
const live = (rs: (number | undefined)[], more: (i: number) => Partial<LiveTrade> = () => ({})) => rs.map((rMultiple, i): LiveTrade => ({
  id: `l${i}`, systemId: 's', tradeNumber: i + 1, pair: 'BTC/USDT', direction: 'long', entryPrice: 1, status: (rMultiple ?? 0) > 0 ? 'won' : 'lost', rMultiple, notes: '', date: `2026-10-${String(i + 1).padStart(2, '0')}`, ...more(i),
}));
const repeat = (pattern: number[], times: number) => Array.from({ length: times }, () => pattern).flat();
const TEST = backtests(repeat([2, -1, 2, -1, -1], 20)); // 40% won, +0.2R a trade

describe('a live system against its own test', () => {
  it('asks for more trades before it compares', () => {
    expect(compareWithTest([], live([1])).status).toBe('no-test');
    expect(compareWithTest(backtests(['', '']), live([1])).status).toBe('no-test');
    expect(compareWithTest(backtests([2, -1]), live([1])).status).toBe('few-tests');
    expect(compareWithTest(TEST, []).status).toBe('no-live');
    const early = compareWithTest(TEST, live([-1, -1, -1]));
    expect(early.status).toBe('early');
    expect(judgeAgainst(early).text).toContain('After 7 more');
  });

  it('calls a system worse only when bad luck does not explain it', () => {
    expect(compareWithTest(TEST, live(repeat([2, -1, -1, 2, -1], 4))).status).toBe('in-line');
    expect(compareWithTest(TEST, live([-1, -1, -1, 2, -1, -1, -1, -1, 2, -1])).status).toBe('in-line');
    expect(compareWithTest(TEST, live(repeat([-1], 20))).status).toBe('worse');
    expect(compareWithTest(TEST, live(repeat([2], 20))).status).toBe('better');
  });

  it('notices a deep drop behind a good total', () => {
    const result = compareWithTest(TEST, live([...repeat([2], 10), ...repeat([-1], 22)]));
    expect(result.status).toBe('worse');
    expect(judgeAgainst(result).title).toBe('Its drop is deeper than in the test');
  });

  it('raises the alarm in about 1 of 20 systems that do trade like their test', () => {
    let seed = 5;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const alarms = Array.from({ length: 300 }, () => compareWithTest(TEST, live(Array.from({ length: 30 }, () => (random() < 0.4 ? 2 : -1))), { withPath: false }).status === 'worse').filter(Boolean).length;
    expect(alarms / 300).toBeLessThan(0.05);
  });

  it('gives the same answer each time, with or without the path', () => {
    const trades = live(repeat([2, -1, -1], 10));
    const [full, quick] = [compareWithTest(TEST, trades), compareWithTest(TEST, trades, { withPath: false })];
    expect(compareWithTest(TEST, trades)).toEqual(full);
    expect(quick).toEqual({ ...full, path: [] });
    expect(full.path[0].live).toBe(0);
    expect(full.path[full.path.length - 1]).toMatchObject({ trade: 30, live: 0, range: [full.expected!.low, full.expected!.high] });
  });

  it('follows live trades by date, and leaves out open ones and those without an R', () => {
    const trades = [...live([-1, 2]).reverse(), ...live([undefined, undefined], i => ({ id: `x${i}`, status: i === 0 ? 'active' : 'won' }))];
    const result = compareWithTest(TEST, trades);
    expect(result.path.map(p => p.live)).toEqual([0, -1, 1]);
    expect(result.unmeasured).toBe(1);
  });

  it('says what the difference comes from', () => {
    const result = compareWithTest(TEST, live(repeat([2, -2, -2, 2, -2], 4), i => ({ pair: i < 5 ? 'btcusdt' : 'ETH/USDT', ...(i % 5 === 0 ? { rulesFollowed: ['a'] } : { rulesBroken: ['a'] }) })));
    expect(result.reasons).toEqual([
      'Your losers cost 2.00R on average, against 1.00R in the test.',
      'The 16 trades where you broke a rule made -1.00R on average. The 4 where you followed them all made +2.00R.',
      '15 of your 20 live trades were on ETH/USDT, which the test never covered.',
    ]);
  });

  it('scores results in R', () => {
    expect(scoreR([2, -1, 0, -1])).toEqual({ trades: 4, winRate: 25, averageR: 0, totalR: 0, averageWin: 2, averageLoss: 2 / 3, worstDrop: 2 });
    expect(scoreR([1]).averageLoss).toBe(0);
  });
});
