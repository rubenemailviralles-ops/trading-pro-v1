// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { type ReactElement, useState } from 'react';
import { afterEach, expect, it } from 'vitest';
import { TradeLogTable } from './components/TradeLogTable';
import { BacktestTrade } from './types';

afterEach(cleanup);

const row: BacktestTrade = { id: 'a', tradeNumber: 1, pair: 'BTC/USD', direction: 'long', entryPrice: 100, stopLoss: 90, exitPrice: '', outcome: '', rMultiple: '', notes: '' };
let latest: BacktestTrade[] = [];
const Table = ({ first }: { first: BacktestTrade }) => {
  const [trades, setTrades] = useState([first]);
  latest = trades;
  const Log = TradeLogTable as unknown as (props: object) => ReactElement;
  return <Log trades={trades} onUpdateTrades={setTrades} />;
};
const openRow = () => fireEvent.click(document.querySelector('.trade-row')!);
const type = (from: string, to: string) => fireEvent.change(document.querySelector(`input[type="number"][value="${from}"]`)!, { target: { value: to } });

it('keeps a closed trade a win when its stop is changed to where it was moved', () => {
  render(<Table first={{ ...row, exitPrice: 110, outcome: 'win', rMultiple: 1 }} />);
  openRow();
  type('90', '110.5');
  expect(latest[0]).toMatchObject({ direction: 'long', outcome: 'win', stopLoss: 110.5, rMultiple: 1 });
});

it('still reads the direction from the first stop of an open row', () => {
  render(<Table first={row} />);
  type('90', '110');
  expect(latest[0].direction).toBe('short');
});
