// @vitest-environment jsdom
import { act, renderHook, waitFor } from '@testing-library/react';
import { useState } from 'react';
import { describe, expect, it } from 'vitest';
import { applyImport, parseBrokerFile, planImport } from './brokerImport';
import { rememberDeleted } from './brokerSync';
import { CloudRequest, readSent, SentRow, SentTrade, toBrokerTrade, useMetaTraderSync } from './metatrader';
import { LiveTrade } from './types';

const at = (text: string) => Date.parse(text) / 1000;
const sent = (change: Partial<SentTrade> = {}): SentRow => ({
  account: '5012345', rev: 1, data: {
    id: '77', symbol: 'EURUSD.r', side: 'long', size: 0.5, entry: 1.1, exit: 1.12, opened: at('2026-07-01T10:00:00Z'), closed: at('2026-07-01T12:30:05Z'),
    stop: 1.09, lastStop: 1.115, target: 1.13, profit: 996.5, costs: 3.5, currency: 'USD', offset: 2, ...change,
  },
});
const WINTER = Date.parse('2027-01-01T12:00:00Z');

describe('MetaTrader add-on', () => {
  it('turns the clock of the broker into UTC, in summer and winter', () => {
    const open = (change: Partial<SentTrade>) => new Date(toBrokerTrade(sent(change), WINTER).openedAt).toISOString();
    expect(open({})).toBe('2026-07-01T07:00:00.000Z');
    expect(open({ opened: at('2026-12-01T10:00:00Z') })).toBe('2026-12-01T08:00:00.000Z');
    // A broker on UTC stays there all year
    expect(open({ offset: 0 })).toBe('2026-07-01T10:00:00.000Z');
  });

  it('takes R from the stop at the entry, or the last one when there was none', () => {
    expect(toBrokerTrade(sent())).toMatchObject({ stopLoss: 1.09, stopIsOriginal: true, profit: 996.5, fees: 3.5 });
    expect(toBrokerTrade(sent({ stop: 0 }))).toMatchObject({ stopLoss: 1.115, stopIsOriginal: false });
    expect(toBrokerTrade(sent({ stop: 0, lastStop: 0, target: 0 }))).toMatchObject({ stopLoss: undefined, takeProfit: undefined });
  });

  it('adds a trade once when it also came from a saved report', () => {
    const cells = ['2026.07.01 10:00:00', '77', 'EURUSD.r', 'buy', '0.5', '1.10000', '1.09000', '1.13000', '2026.07.01 12:30:05', '1.12000', '-3.50', '0.00', '1000.00'];
    const heads = ['Time', 'Position', 'Symbol', 'Type', 'Volume', 'Price', 'S / L', 'T / P', 'Time', 'Price', 'Commission', 'Swap', 'Profit'];
    const row = (list: string[]) => `<tr>${list.map(c => `<td>${c}</td>`).join('')}</tr>`;
    const report = parseBrokerFile(`<html><body><table><tr><td>Account: 5012345 (USD, Demo)</td></tr>${row(heads)}${row(cells)}</table></body></html>`);
    const journal = applyImport([], planImport(report, [], { clock: 'metatrader' }).rows, 's');
    const live = { format: 'MetaTrader', trades: [toBrokerTrade(sent(), WINTER)], currency: 'USD', unreadable: 0, dateOrderUnclear: false };
    expect(planImport(live, journal, { clock: '0' })).toEqual({ rows: [], alreadyImported: 1 });
    expect(planImport(live, [], { clock: '0' }).rows[0].trade).toMatchObject({ date: journal[0].date, time: journal[0].time, rMultiple: 2, pair: 'EUR/USD' });
  });

  it('reads on from page to page', async () => {
    const all = Array.from({ length: 2300 }, (_, i) => ({ ...sent(), rev: i + 1 }));
    const asked: string[] = [];
    const rows = await readSent(async path => {
      asked.push(path);
      const from = Number(path.match(/gt\.(\d+)/)![1]);
      return all.filter(r => r.rev > from).slice(0, 1000) as never;
    }, 200);
    expect(rows).toHaveLength(2100);
    expect(asked).toHaveLength(3);
  });
});

describe('reading what the add-on sent', () => {
  it('adds it once, leaves out what is too old, and stops when it is disconnected', async () => {
    localStorage.clear();
    const soon = Date.now() / 1000 + 7200;
    const rows = [{ ...sent({ opened: soon - 600, closed: soon }), rev: 4 }, { ...sent({ id: '76', opened: 1_000_000, closed: 1_000_600 }), rev: 5 }];
    const calls: [string, unknown][] = [];
    const request = (async (path: string, body?: unknown) => {
      calls.push([path, body]);
      if (path.startsWith('metatrader_trades')) return rows.filter(r => r.rev > Number(path.match(/gt\.(\d+)/)![1]));
      return path.startsWith('metatrader_links') ? [{ last_push: null }] : null;
    }) as CloudRequest;
    const { result } = renderHook(() => {
      const [journal, setJournal] = useState<LiveTrade[]>([]);
      return { journal, setJournal, sync: useMetaTraderSync({ request, liveTrades: journal, onChange: setJournal, systems: [{ id: 's' }] }) };
    });
    expect(calls).toHaveLength(0);
    await act(async () => { await result.current.sync.connect({ systemId: 's', from: Date.now() - 86_400_000 }); });
    await waitFor(() => expect(result.current.sync.link?.rev).toBe(5));
    expect(calls[0]).toEqual(['rpc/metatrader_link', { code: expect.stringMatching(/^[0-9a-f]{40}$/) }]);
    expect(result.current.journal.map(t => [t.broker!.key.split(':')[1], t.systemId, t.broker!.source])).toEqual([['77', 's', 'metatrader:5012345']]);

    // The same trade sent again after it was deleted here
    act(() => { rememberDeleted(result.current.journal); result.current.setJournal([]); });
    rows[0].rev = 9;
    await act(async () => { document.dispatchEvent(new Event('visibilitychange')); });
    await waitFor(() => expect(result.current.sync.link?.rev).toBe(9));
    expect(result.current.journal).toHaveLength(0);
    await act(async () => { await result.current.sync.disconnect(); });
    expect(calls.at(-1)).toEqual(['rpc/metatrader_link', { code: null }]);
    expect(result.current.sync.link).toBeNull();
  });
});
