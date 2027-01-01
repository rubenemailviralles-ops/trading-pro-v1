import { describe, expect, it } from 'vitest';
import { checkJournals, checkLiveTrades, checkSystems } from './checkData';

const trade = { id: 'a', systemId: 's', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1, stopLoss: 0.9, status: 'won', notes: '', date: '2026-05-01' };

describe('damaged saved data', () => {
  it('returns sound data itself, so nothing is saved again', () => {
    const systems = [{ id: 's', name: 'One', description: '', notes: '', images: [], createdAt: '2026-05-01T00:00:00Z', backtests: [{ id: 'b', tradeNumber: 1, outcome: 'win', rMultiple: 1, notes: '' }] }];
    const trades = [trade];
    const journals = { '2026-05-01': { date: '2026-05-01', personalJournal: '', marketOpenThoughts: '', tradeExecutionThoughts: '', endOfDayAnalysis: '' } };
    expect(checkSystems(systems)).toBe(systems);
    expect(checkLiveTrades(trades)).toBe(trades);
    expect(checkJournals(journals)).toBe(journals);
  });

  it('repairs what it can and leaves out what is no record', () => {
    const fixed = checkLiveTrades([null, 'x', trade, { ...trade, entryPrice: '1.5', stopLoss: NaN, tags: 'News', pair: null }, {}]);
    expect(fixed).toHaveLength(3);
    expect(fixed[1]).toMatchObject({ entryPrice: 1.5, stopLoss: undefined, tags: undefined, pair: '' });
    expect(new Set(fixed.map(t => t.id)).size).toBe(3);
    expect(fixed[2].status).not.toBe('active');
    expect(checkSystems([{ name: 'No log' }])[0]).toMatchObject({ name: 'No log', backtests: [], images: [] });
    expect([checkSystems(null), checkLiveTrades({}), checkJournals([])]).toEqual([[], [], {}]);
    expect(checkJournals({ '2026-05-01': { personalJournal: 5 }, nonsense: {}, '2026-05-02': null })).toEqual({
      '2026-05-01': { date: '2026-05-01', personalJournal: '5', marketOpenThoughts: '', tradeExecutionThoughts: '', endOfDayAnalysis: '' },
    });
  });
});
