import { IMPORTERS } from './index';
import { Importer } from './importer';
import names from './names.json';

// Every broker and trading platform that a trader can look up, and how its trades come in.

export interface CatalogueBroker {
  name: string;
  /** Connects on its own. */
  importer?: Importer;
  isMetaTrader: boolean;
  /** How to get a file with the trades out of it. */
  steps: string[];
  /** Writes the month first in dates. */
  isAmerican: boolean;
  /** What the search looks in. */
  words: string;
}

const MT5 = 'In MetaTrader 5 on a computer, open the History tab, right-click and choose Report, then HTML.';
const MT4 = 'In MetaTrader 4 on a computer, open Account History, right-click, choose All History, then Save as Report.';
const ANY = ['Log in on the website or in the desktop app. Phone apps often have no export.', 'Open your order history, trade history or transactions, and choose the period.', 'Export or download it as CSV or Excel. A list of every buy and sell works, and so does a list of closed trades.'];

const STEPS: Record<string, string[]> = {
  mt: [MT5, MT4],
  mt5: [MT5],
  mt4: [MT4],
  futures: ['Export the trades from the platform you trade on, such as Tradovate, NinjaTrader or TopstepX. Search for that name here to see how.'],
  ibkr: ['In the Client Portal, open Performance & Reports, then Statements.', 'Choose Activity Statement and the period, then download it as CSV.'],
  topstepx: ['On TopstepX, open the Trades tab of your account.', 'Choose the period and export it as CSV.'],
  ctrader: ['In cTrader on a computer, open the History tab.', 'Right-click the list, choose to export it, and pick Excel.'],
  ninjatrader: ['In the Control Center, choose New, then Trade Performance, and generate the report.', 'Choose Trades, right-click the list and export it as CSV or Excel.'],
  tradovate: ['Open the reports of your account and choose Performance or Orders.', 'Choose the period and download it as CSV.'],
  thinkorswim: ['In thinkorswim on a computer, open Monitor, then Account Statement.', 'Choose the days, open the menu of the statement and choose Export to file.'],
  tradingview: ['In the Paper Trading panel, open the menu with your account name and choose to export data.', 'Choose Order history.'],
  schwab: ['On schwab.com, open Accounts, then the transaction history.', 'Choose the account and the dates, then Export as CSV.'],
  fidelity: ['On fidelity.com, open Activity & Orders, then History.', 'Choose the period and download it as CSV.'],
  robinhood: ['On robinhood.com, open Account, then Reports and statements.', 'Generate an account activity report, and download the CSV when it is ready.'],
  webull: ['In Webull on a computer, open your order history.', 'Choose filled orders and the period, then export it.'],
  etrade: ['On etrade.com, open Accounts, then Transactions.', 'Choose the period and download it as CSV.'],
  zerodha: ['In Console, open Reports, then Tradebook.', 'Choose the segment and the dates, then download it as CSV.'],
  degiro: ['On the website, open Inbox, then Transactions.', 'Choose the dates and export it as CSV or Excel.'],
  etoro: ['On the website, open Settings, then Account, then Account statement.', 'Choose the period, create it, and download it as Excel.'],
  coinbase: ['On coinbase.com, open your statements.', 'Generate a custom statement of your transactions as CSV.'],
  trading212: ['Open the menu, then History, and choose the export button.', 'Choose the period and download the CSV.'],
};

export const CATALOGUE: CatalogueBroker[] = names.map(({ name, way, also = '', us = false }: { name: string; way: string; also?: string; us?: boolean }) => ({
  name, importer: IMPORTERS.find(b => b.id === way), isMetaTrader: way.startsWith('mt'), steps: STEPS[way] ?? ANY, isAmerican: us,
  words: wordsOf(`${name} ${also}${way === 'mt' ? ' MetaTrader MT4 MT5' : ''}`),
}));

function wordsOf(text: string): string {
  return ` ${text.toLowerCase().normalize('NFD').replace(/[^a-z0-9 ]/g, '')} `;
}

const POPULAR = ['MetaTrader 5', 'MetaTrader 4', 'Interactive Brokers', 'Charles Schwab', 'Robinhood', 'Webull', 'Tradovate', 'NinjaTrader', 'TradingView', 'Binance', 'Bybit', 'FTMO'];

/** The brokers that fit what was typed, the best match first. The best known ones when nothing was. */
export function findBrokers(query: string): CatalogueBroker[] {
  const words = wordsOf(query).trim();
  if (!words) return POPULAR.map(name => CATALOGUE.find(b => b.name === name)!);
  const joined = words.replace(/ /g, '');
  const rank = (b: CatalogueBroker) => {
    const name = wordsOf(b.name).trim();
    return name === words ? 0 : name.startsWith(words) ? 1 : b.words.includes(` ${words}`) ? (b.isMetaTrader && !name.startsWith('metatrader') ? 3 : 2) : b.words.replace(/ /g, '').includes(joined) ? 4 : 5;
  };
  return CATALOGUE.map(b => ({ b, r: rank(b) })).filter(({ r }) => r < 5).sort((x, y) => x.r - y.r).map(({ b }) => b);
}
