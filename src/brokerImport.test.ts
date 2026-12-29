// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import { applyImport, BrokerFile, decodeFile, ImportError, parseBrokerFile, planImport, tidySymbol, toUtc } from './brokerImport';
import { LiveTrade } from './types';

const mt5 = `<!DOCTYPE html><html><body><table>
<tr><th colspan="14">Trade History Report</th></tr>
<tr><th colspan="4">Account:</th><th colspan="10">5012345 (USD, Demo-Server, demo, Hedge)</th></tr>
<tr><th colspan="14"><div><b>Positions</b></div></th></tr>
<tr><td><b>Time</b></td><td><b>Position</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>S / L</b></td><td><b>T / P</b></td><td><b>Time</b></td><td><b>Price</b></td><td><b>Commission</b></td><td><b>Swap</b></td><td colspan="2"><b>Profit</b></td></tr>
<tr><td>2026.07.01 11:00:00</td><td>101</td><td>EURUSDm</td><td>buy</td><td class="hidden" colspan="8">note</td><td>0.50</td><td>1.10000</td><td>1.09500</td><td>1.11000</td><td>2026.07.01 13:30:00</td><td>1.11000</td><td>-3.50</td><td>0.00</td><td colspan="2">1 500.00</td></tr>
<tr><td>2026.12.01 10:00:00</td><td>102</td><td>XAUUSD</td><td>sell</td><td class="hidden" colspan="8"></td><td>0.10</td><td>2 400.00</td><td>2 390.00</td><td></td><td>2026.12.01 11:00:00</td><td>2 390.00</td><td>0.00</td><td>0.00</td><td colspan="2">100.00</td></tr>
<tr><th colspan="14"><div><b>Orders</b></div></th></tr>
<tr><td><b>Open Time</b></td><td><b>Order</b></td><td><b>Symbol</b></td><td><b>Type</b></td><td><b>Volume</b></td><td><b>Price</b></td><td><b>S / L</b></td><td><b>T / P</b></td><td><b>Time</b></td><td><b>State</b></td></tr>
<tr><td>2026.07.01 11:00:00</td><td>101</td><td>EURUSDm</td><td>buy</td><td>0.50</td><td>1.1</td><td></td><td></td><td>2026.07.01 11:00:00</td><td>filled</td></tr>
</table></body></html>`;

const mt4 = `<html><body><table>
<tr><td colspan=2><b>Account: 777</b></td><td colspan=5><b>Name: Test</b></td><td colspan=2><b>Currency: EUR</b></td></tr>
<tr><td colspan=13><b>Closed Transactions:</b></td></tr>
<tr><td>Ticket</td><td>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td>Close Time</td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr><td>1</td><td>2026.01.02 09:00</td><td>balance</td><td colspan=10>Deposit</td><td>5 000.00</td></tr>
<tr><td>2</td><td>2026.01.05 09:00</td><td>sell</td><td>0.01</td><td>audnzd</td><td>1.10303</td><td>1.10503</td><td>1.09900</td><td>2026.01.05 14:00</td><td>1.10503</td><td>0.00</td><td>0.00</td><td>-0.10</td><td>-1.90</td></tr>
<tr><td>3</td><td>2026.01.06 09:00</td><td>buy limit</td><td>0.01</td><td>audnzd</td><td>1.1</td><td>0.0</td><td>0.0</td><td>2026.01.06 14:00</td><td>1.2</td><td colspan=4>cancelled</td></tr>
<tr><td colspan=14><b>Open Trades:</b></td></tr>
<tr><td>Ticket</td><td>Open Time</td><td>Type</td><td>Size</td><td>Item</td><td>Price</td><td>S / L</td><td>T / P</td><td></td><td>Price</td><td>Commission</td><td>Taxes</td><td>Swap</td><td>Profit</td></tr>
<tr><td>4</td><td>2026.01.07 09:00</td><td>buy</td><td>0.01</td><td>eurusd</td><td>1.1</td><td>0.0</td><td>0.0</td><td></td><td>1.2</td><td>0</td><td>0</td><td>0</td><td>9</td></tr>
</table></body></html>`;

const utc = { clock: '0' as const };
const logged = (changes: Partial<LiveTrade>): LiveTrade => ({
  id: 'mine', systemId: 's1', tradeNumber: 1, pair: 'EUR/USD', direction: 'long', entryPrice: 1.1001, stopLoss: 1.0975,
  status: 'active', notes: 'my plan', date: '2026-07-01', time: '08:00', ...changes,
});

describe('reading broker files', () => {
  it('reads closed positions from a MetaTrader 5 report', () => {
    const file = parseBrokerFile(mt5);
    expect(file).toMatchObject({ format: 'MetaTrader', currency: 'USD', unreadable: 0 });
    expect(file.trades).toHaveLength(2);
    expect(file.trades[0]).toMatchObject({ symbol: 'EURUSDm', direction: 'long', volume: 0.5, entryPrice: 1.1, exitPrice: 1.11, stopLoss: 1.095, profit: 1496.5 });
    expect(file.trades[1]).toMatchObject({ entryPrice: 2400, exitPrice: 2390 });
  });

  it('reads a MetaTrader 4 statement without deposits, cancelled orders or open trades', () => {
    const file = parseBrokerFile(mt4);
    expect(file.currency).toBe('EUR');
    expect(file.trades).toHaveLength(1);
    expect(file.trades[0]).toMatchObject({ symbol: 'audnzd', direction: 'short', profit: -2 });
  });

  it('reads the encodings brokers use', () => {
    const utf16 = new Uint8Array([0xff, 0xfe, ...[...'Né'].flatMap(c => [c.charCodeAt(0), 0])]);
    expect(decodeFile(utf16.buffer)).toBe('Né');
    expect(decodeFile(new Uint8Array([0x4e, 0xe9]).buffer)).toBe('Né');
    expect(() => decodeFile(new Uint8Array([0x50, 0x4b, 3, 4]).buffer)).toThrow(ImportError);
  });

  it('reads CSV with quotes, split date columns, percent columns and account details on top', () => {
    const file = parseBrokerFile([
      'Account,123',
      'Symbol,Side,Qty,Open Date,Open Time,Entry Price,Close Date,Close Time,Exit Price,Profit %,Profit,Comment',
      '"US30",Sell,1,2026-03-04,2:05 PM,"39,000.5",2026-03-04,3:05 PM,"39,100.5",-1.2%,(100.00),"a ""b"", c"',
    ].join('\n'));
    expect(file.trades[0]).toMatchObject({ direction: 'short', entryPrice: 39000.5, profit: -100, openedAt: Date.UTC(2026, 2, 4, 14, 5) });
  });

  it('handles comma decimals and asks about unclear dates', () => {
    const csv = (date: string) => `Symbol;Type;Open time;Open price;Close time;Close price\nEURUSD;buy;${date} 10:00;1,1000;${date} 11:00;1,1050`;
    const unclear = parseBrokerFile(csv('03/04/2026'), 'mdy');
    expect(unclear.dateOrderUnclear).toBe(true);
    expect(unclear.trades[0]).toMatchObject({ entryPrice: 1.1, openedAt: Date.UTC(2026, 2, 4, 10) });
    const clear = parseBrokerFile(csv('25/04/2026'), 'mdy');
    expect(clear.dateOrderUnclear).toBe(false);
    expect(clear.trades[0].openedAt).toBe(Date.UTC(2026, 3, 25, 10));
  });

  it('keeps the time zone when the file gives one', () => {
    const file = parseBrokerFile('Symbol,Type,Open time,Open price,Close time,Close price\nEURUSD,buy,2026-01-05T10:00:00+02:00,1.1,2026-01-05T10:00:00Z,1.2');
    expect(file.trades[0]).toMatchObject({ timesAreUtc: true, openedAt: Date.UTC(2026, 0, 5, 8), closedAt: Date.UTC(2026, 0, 5, 10) });
  });

  it('explains files that do not list finished trades', () => {
    expect(() => parseBrokerFile('Symbol,Side,Price\nEURUSD,buy,1.1')).toThrow(/finished trades/);
    expect(() => parseBrokerFile('<html><body>Hello</body></html>')).toThrow(/closed trades/);
  });
});

describe('planning an import', () => {
  it('converts MetaTrader time in winter, summer and the weeks between the clock changes', () => {
    expect(toUtc(Date.UTC(2026, 0, 5, 10), 'metatrader')).toBe(Date.UTC(2026, 0, 5, 8));
    expect(toUtc(Date.UTC(2026, 6, 1, 10), 'metatrader')).toBe(Date.UTC(2026, 6, 1, 7));
    expect(toUtc(Date.UTC(2026, 2, 16, 10), 'metatrader')).toBe(Date.UTC(2026, 2, 16, 7));
  });

  it('writes pairs the way the journal does', () => {
    expect(['EURUSD.raw', 'eurusdm', 'XAUUSD', 'BTCUSDT', 'EUR/USD', 'US30.cash', 'AAPL', '1000PEPEUSDT', 'SOLUSDC'].map(tidySymbol))
      .toEqual(['EUR/USD', 'EUR/USD', 'XAU/USD', 'BTC/USDT', 'EUR/USD', 'US30.CASH', 'AAPL', '1000PEPE/USDT', 'SOL/USDC']);
  });

  it('works out R from the stop, and leaves it out when the stop was moved past the entry', () => {
    const { rows } = planImport(parseBrokerFile(mt5), [], utc);
    expect(rows.map(row => row.trade.pair)).toEqual(['XAU/USD', 'EUR/USD']);
    expect(rows[0].trade).toMatchObject({ status: 'won', stopLoss: undefined, rMultiple: undefined });
    expect(rows[1].trade).toMatchObject({ status: 'won', stopLoss: 1.095, rMultiple: 2, duration: 150, date: '2026-07-01', time: '11:00' });
  });

  it('works out R from the money result when a risk is given', () => {
    const { rows } = planImport(parseBrokerFile(mt5), [], { ...utc, riskAmount: 50 });
    expect(rows.map(row => row.trade.rMultiple)).toEqual([2, 29.93]);
  });

  it('adds each trade once, even with a different clock setting', () => {
    const file = parseBrokerFile(mt5);
    const journal = applyImport([], planImport(file, [], utc).rows, 's1');
    expect(journal.map(t => t.tradeNumber)).toEqual([2, 1]);
    expect(planImport(file, journal, { clock: 'metatrader' })).toEqual({ rows: [], alreadyImported: 2 });
  });

  it('closes a trade that was logged as open, keeping its notes and original stop', () => {
    const journal = [logged({})];
    const { rows } = planImport(parseBrokerFile(mt5), journal, { clock: 'metatrader', riskAmount: 5 });
    expect(rows[1].kind).toBe('closes');
    const [, mine] = applyImport(journal, rows, 's2');
    expect(mine).toMatchObject({ id: 'mine', systemId: 's1', notes: 'my plan', stopLoss: 1.0975, status: 'won', rMultiple: 4, exitPrice: 1.11 });
  });

  it('points out trades already typed in, and does not match different ones', () => {
    const file: BrokerFile = parseBrokerFile(mt5);
    const kind = (changes: Partial<LiveTrade>) => planImport(file, [logged(changes)], utc).rows[1].kind;
    expect(kind({ status: 'won' })).toBe('logged');
    expect(kind({ direction: 'short' })).toBe('new');
    expect(kind({ entryPrice: 1.12 })).toBe('new');
    expect(kind({ date: '2026-06-20' })).toBe('new');
  });
});
