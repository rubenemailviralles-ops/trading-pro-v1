import { expect, it } from 'vitest';
import { listTrades, overview, readJournal, scoreTrades, suggestions, TradeData } from './tradeQuestions';
import { LiveTrade } from './types';

// 2026-12-18 is a Friday
const trade = (id: string, date: string, time: string, r: number | undefined, more: Partial<LiveTrade> = {}): LiveTrade => ({
  id, systemId: 's1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1.2345, status: r !== undefined && r > 0 ? 'won' : 'lost',
  rMultiple: r, notes: '', date, time, ...more,
});
const data: TradeData = {
  today: '2026-12-21',
  systems: [{
    id: 's1', name: 'Breakout', description: '', notes: '', images: [], createdAt: '', rules: ['Wait for the close'],
    backtests: [
      { id: 'b1', tradeNumber: 1, outcome: 'win', rMultiple: 3, notes: '', date: '2026-01-05', time: '09:00' },
      { id: 'b2', tradeNumber: 2, outcome: '', rMultiple: '', notes: '' },
    ],
  }],
  // Newest first, as the app keeps them
  trades: [
    trade('6', '2026-12-21', '10:00', undefined, { status: 'active' }),
    trade('5', '2026-12-18', '17:00', undefined, { pair: 'XAU/USD', notes: 'No stop set' }),
    trade('4', '2026-12-18', '10:00', -1, { notes: 'Wanted it back', mistakes: ['Revenge'], image: 'PICTURE' }),
    trade('3', '2026-12-18', '09:00', -1),
    trade('2', '2026-12-17', '10:00', 2),
    trade('1', '2026-12-11', '09:00', -0.5),
  ],
  journals: {
    '2026-12-18': { date: '2026-12-18', personalJournal: 'Tired', marketOpenThoughts: '', tradeExecutionThoughts: '', endOfDayAnalysis: '', disciplineScore: 3 },
    '2026-12-01': { date: '2026-12-01', personalJournal: 'Fresh', marketOpenThoughts: '', tradeExecutionThoughts: '', endOfDayAnalysis: '' },
  },
};

it('scores closed trades by group and keeps an unknown R out of every R figure', () => {
  const { answer, check } = scoreTrades(data, { split_by: ['weekday', 'previous_trade'] });
  expect((answer as any).total).toEqual({
    trades: 5, winRatePct: 20, netR: -0.5, averageR: -0.13, unknownR: 1, profitFactor: 0.8, largestDrawdownR: 2, mostLossesInARow: 3, mostWinsInARow: 1,
  });
  expect(check.tables[0]).toEqual({
    by: 'Weekday', leftOut: 0, rows: [
      { label: 'Thursday', trades: 1, winRatePct: 100, netR: 2, averageR: 2, unknownR: 0 },
      { label: 'Friday', trades: 4, winRatePct: 0, netR: -2.5, averageR: -0.83, unknownR: 1 },
    ],
  });
  expect(Object.fromEntries(check.tables[1].rows.map(r => [r.label, r.trades]))).toEqual({ 'First trade of the day': 3, 'After a loss': 2 });
});

it('narrows by any label, whatever its capitals, and by date', () => {
  const { check } = scoreTrades(data, { filters: [{ by: 'weekday', is: ['friday'] }, { by: 'pair', is: ['EUR/USD'] }], from: '2026-12-15' });
  expect(check.about).toEqual([{ text: 'Live trades' }, { text: 'Date range', values: ['2026-12-15 – …'] }, { text: 'Weekday', values: ['Friday'] }, { text: 'Pair', values: ['EUR/USD'] }]);
  expect(check.total).toMatchObject({ trades: 2, netR: -2 });
  expect(scoreTrades(data, { source: 'backtest' }).check.total).toMatchObject({ trades: 1, netR: 3 });
});

it('answers a mistaken request with what exists', () => {
  expect(() => scoreTrades(data, { filters: [{ by: 'pair', is: ['GBP/USD'] }] })).toThrow('These exist: EUR/USD, XAU/USD');
  expect(() => scoreTrades(data, { filters: [{ by: 'constructor', is: ['x'] }] })).toThrow('Cannot filter by');
  expect(() => scoreTrades(data, { split_by: ['mood'] })).toThrow('Cannot split by');
  expect(() => listTrades(data, { from: 'last week' })).toThrow('from must look like');
});

it('lists trades with notes, and never pictures or prices', () => {
  const { answer, check } = listTrades(data, { order: 'worst', limit: 2 });
  const sent = JSON.stringify(answer);
  expect((answer as any).trades.map((t: any) => t.r)).toEqual([-1, -1]);
  expect(sent).toContain('Wanted it back');
  expect(sent).not.toMatch(/PICTURE|1\.2345/);
  expect(check.about).toEqual([{ text: 'Live trades with their notes', values: ['2'] }, { text: 'worst first' }]);
  expect((listTrades(data, { notes_contain: 'STOP' }).answer as any).trades).toMatchObject([{ pair: 'XAU/USD', r: 'unknown' }]);
});

it('reads journal days in a range', () => {
  const { answer } = readJournal(data, { from: '2026-12-10' });
  expect((answer as any).days).toMatchObject([{ date: '2026-12-18', disciplineOutOf10: 3, personal: 'Tired' }]);
});

it('sums up what there is, and suggests the weakest day first', () => {
  expect(overview(data)).toMatchObject({ today: 'Monday 2026-12-21', liveTrades: { stillOpen: 1, from: '2026-12-11', to: '2026-12-18' } });
  expect(suggestions(data)[0]).toBe('Why do I lose on Fridays?');
  expect(suggestions({ ...data, trades: [], systems: [] })).toEqual([]);
});
