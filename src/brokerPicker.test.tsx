// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BrokerImportModal } from './components/BrokerImportModal';
import { CATALOGUE, findBrokers } from './brokers/catalogue';
import { IMPORTERS } from './brokers';
import type { BrokerSync } from './brokerSync';
import type { BrokerTrading } from './useBrokerTrading';
import { LiveTrade, TradingSystem } from './types';

vi.mock('./components/BrokerTradePanel', () => ({ BrokerTradePanel: () => null }));

const systems = [{ id: 's1', name: 'Breakout' }] as TradingSystem[];
const connect = vi.fn(async () => undefined);
const sync = { sources: [], keys: {}, isBusy: false, connect } as unknown as BrokerSync;
let journal: LiveTrade[] = [];

const Screen: React.FC<{ hasConnections: boolean }> = ({ hasConnections }) => {
  const [trades, setTrades] = useState<LiveTrade[]>([]);
  journal = trades;
  return <BrokerImportModal systems={systems} liveTrades={trades} onChange={setTrades} onClose={() => undefined} sync={sync} trading={{} as BrokerTrading} hasConnections={hasConnections} />;
};
const show = (hasConnections = true) => render(<Screen hasConnections={hasConnections} />);
const search = (text: string) => fireEvent.change(screen.getByLabelText('Find your broker'), { target: { value: text } });
const choose = (text: string) => fireEvent.change(screen.getByLabelText('Broker history file'), { target: { files: [{ name: 'trades.csv', arrayBuffer: async () => new TextEncoder().encode(text).buffer }] } });
const pick = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => localStorage.clear());
afterEach(() => { cleanup(); vi.clearAllMocks(); });

describe('finding a broker', () => {
  it('knows over 200, and each one that connects on its own is among them', () => {
    expect(CATALOGUE.length).toBeGreaterThan(200);
    expect(IMPORTERS.filter(b => !CATALOGUE.some(c => c.importer === b)).map(b => b.id)).toEqual([]);
    expect(['ibkr', 'mt5', 'td ameritrade', 'e-trade', 'ic markets', 'icmarkets', 'kite'].map(q => findBrokers(q)[0]?.name)).toEqual(['Interactive Brokers', 'MetaTrader 5', 'Charles Schwab', 'E*TRADE', 'IC Markets', 'IC Markets', 'Zerodha']);
    expect(findBrokers('qwxyz')).toEqual([]);
  });

  it('connects one, and does not offer to before every field is filled in', async () => {
    show();
    search('topstep');
    fireEvent.click(screen.getByRole('button', { name: /^TopstepX/ }));
    const button = screen.getByRole('button', { name: 'Connect and import' }) as HTMLButtonElement;
    pick('API key', 'abc');
    expect(button.disabled).toBe(true);
    pick('TopstepX username', 'me');
    expect(button.disabled).toBe(false);
    fireEvent.click(button);
    await waitFor(() => expect(connect).toHaveBeenCalledWith('topstepx', expect.objectContaining({ apiKey: 'abc', accountId: 'me' }), expect.objectContaining({ systemId: 's1' })));
    await screen.findByLabelText('Find your broker');
  });

  it('says what to do when a broker turns websites away, or connections are off', () => {
    const { unmount } = show();
    search('ibkr');
    fireEvent.click(screen.getByRole('button', { name: /^Interactive Brokers/ }));
    screen.getByText(/Use the Android app to connect it/);
    unmount();
    show(false);
    search('bybit');
    fireEvent.click(screen.getByRole('button', { name: /^Bybit/ }));
    screen.getByText(/Turn on Broker connections/);
    expect(screen.queryByRole('button', { name: 'Connect and import' })).toBeNull();
  });
});

describe('files', () => {
  it('imports single buys and sells, and says what was left out', async () => {
    show(false);
    choose('Date,Symbol,Side,Quantity,Price\n2026-01-14,AAPL,Buy,10,190\n2026-01-15,AAPL,Sell,10,192\n2026-01-15,MSFT,Buy,1,400');
    await screen.findByText('Left out because they were still open when the file ends: 1.');
    fireEvent.click(screen.getByRole('button', { name: 'Import 1 trade' }));
    expect(journal).toHaveLength(1);
    expect(journal[0]).toMatchObject({ pair: 'AAPL', status: 'won', date: '2026-01-14' });
  });

  it('asks once what the columns of an unknown file hold, and remembers it', async () => {
    const file = 'Kuupäev;Väärtpaber;Tehing;Kogus;Hind\n14.01.2026;AAPL;buy;10;190,5\n15.01.2026;AAPL;sell;10;192,5';
    const { unmount } = show(false);
    choose(file);
    const form = within((await screen.findByText('Match the columns')).closest('form')!);
    const set = (label: string, value: string) => fireEvent.change(form.getByLabelText(label), { target: { value } });
    set('Date and time', '0'); set('Market', '1'); set('Quantity', '3'); set('Price', '4');
    expect((form.getByRole('button', { name: 'Read the file' }) as HTMLButtonElement).disabled).toBe(true);
    set('Buy or sell (optional)', '2');
    fireEvent.click(form.getByRole('button', { name: 'Read the file' }));
    await screen.findByText('Import 1 trade');
    unmount();
    show(false);
    choose(file);
    await screen.findByText('Import 1 trade');
  });
});
