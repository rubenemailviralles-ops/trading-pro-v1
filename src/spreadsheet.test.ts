import { describe, expect, it } from 'vitest';
import { detectColumns, isDayFirst, parseDate, parseNumber, parseSpreadsheetText, parseTime } from './spreadsheet';

describe('reading a spreadsheet', () => {
  it('keeps commas, line breaks and quote marks inside a cell', () => {
    expect(parseSpreadsheetText('\uFEFFPair,Notes\r\nEUR/USD,"Waited, then\nsaid ""go"""\r\nBTC,ok\r\n'))
      .toEqual([['Pair', 'Notes'], ['EUR/USD', 'Waited, then\nsaid "go"'], ['BTC', 'ok']]);
    expect(parseSpreadsheetText('Pair\tNotes\nEUR\t"two\nlines"\nBTC\t"open quote\nXAU\tc')).toEqual([['Pair', 'Notes'], ['EUR', 'two\nlines'], ['BTC', '"open quote'], ['XAU', 'c']]);
    expect(parseSpreadsheetText('Pair;R\nEUR;1,5')).toEqual([['Pair', 'R'], ['EUR', '1,5']]);
    expect(parseSpreadsheetText(' \n\n')).toEqual([]);
  });

  it('finds the columns by their names', () => {
    expect(detectColumns(['Side', 'Symbol', 'Entry Date', 'Entry Price', 'Exit Time', 'Exit Price', 'SL', 'Result', 'R'])).toMatchObject(
      { direction: 0, pair: 1, date: 2, entryPrice: 3, time: 4, exitPrice: 5, stopLoss: 6, outcome: 7, rMultiple: 8 });
    // What this app exports itself
    expect(detectColumns(['Type', 'Trading System', 'Trade Number', 'Pair', 'Direction', 'Outcome Status', 'R Multiple', 'Entry Price', 'Stop Loss', 'Exit Price', 'Date', 'Time', 'Notes'])).toEqual(
      { pair: 3, direction: 4, outcome: 5, rMultiple: 6, entryPrice: 7, stopLoss: 8, exitPrice: 9, date: 10, time: 11, notes: 12 });
    expect(detectColumns(['Trade Number', 'Pair/Asset', 'Direction', 'Entry Price', 'Stop Loss', 'Exit Price', 'Outcome', 'R-Multiple', 'Date', 'Time', 'Duration (Mins)', 'Notes'])).toEqual(
      { pair: 1, direction: 2, entryPrice: 3, stopLoss: 4, exitPrice: 5, outcome: 6, rMultiple: 7, date: 8, time: 9, duration: 10, notes: 11 });
    expect(detectColumns(['Timestamp', 'Ticker', 'Win/Loss'])).toMatchObject({ date: 0, time: 0, pair: 1, outcome: 2 });
  });

  it('reads all dates of a file the same way round', () => {
    expect(isDayFirst(['05/06/2026', '13/06/2026'])).toBe(true);
    expect(isDayFirst(['05/06/2026', '06/13/2026'])).toBe(false);
    expect(isDayFirst(['05.06.2026'])).toBe(true);
    expect(parseDate('05/06/2026', true)).toBe('2026-06-05');
    expect(parseDate('05/06/2026 14:30')).toBe('2026-05-06');
    expect(parseDate('2026-06-05T14:30:00Z', true)).toBe('2026-06-05');
    expect(parseDate('5/6/26')).toBe('2026-05-06');
    expect(parseDate('12 June 2026')).toBe('2026-06-12');
    expect(['31/02/2026', 'soon', '1.5', ''].map(d => parseDate(d))).toEqual(['', '', '', '']);
  });

  it('reads times and numbers', () => {
    expect(['2:35 PM', '12:05am', '2026-06-12T14:35:00Z', '9:00', '14.35', '25:00', 'x'].map(parseTime)).toEqual(['14:35', '00:05', '14:35', '09:00', '14:35', '', '']);
    expect(['1,234.50', '1.234,50', '1,0845', '65,000', '$65,000.10', '−1', '-0,5', '1,5R', '0,250', '1.234.567', 'none'].map(parseNumber))
      .toEqual([1234.5, 1234.5, 1.0845, 65000, 65000.1, -1, -0.5, 1.5, 0.25, 1234567, '']);
  });
});
