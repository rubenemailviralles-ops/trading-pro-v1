import { LiveTrade, LiveTradeStatus } from './types';
import { nextTradeNumber } from './analytics';

/** A finished trade as the broker reports it. Times are the broker's own clock, held as if they were UTC. */
export interface BrokerTrade {
  key: string;
  symbol: string;
  direction: 'long' | 'short';
  volume?: number;
  entryPrice: number;
  exitPrice: number;
  stopLoss?: number;
  /** The stop was set with the entry, so it says what was risked. */
  stopIsOriginal?: boolean;
  takeProfit?: number;
  openedAt: number;
  closedAt: number;
  /** The file gave a time zone, so the times are UTC already. */
  timesAreUtc: boolean;
  /** Money result. MetaTrader's costs are taken off; other files are used as they are. */
  profit?: number;
  /** What the broker charged, already taken off the profit. */
  fees?: number;
}

export interface BrokerFile {
  /** 'MetaTrader', 'CSV', or the name of the broker it came from. */
  format: string;
  trades: BrokerTrade[];
  currency?: string;
  /** The connection it came from, when it was not a file. */
  source?: string;
  /** Rows that look like trades but could not be read. */
  unreadable: number;
  /** Dates such as 03/04/2026 that could be read either way round. */
  dateOrderUnclear: boolean;
}

export type DateOrder = 'dmy' | 'mdy';
/** 'metatrader' is New York time plus 7 hours: UTC+2, or UTC+3 while New York is on summer time. */
export type BrokerClock = 'metatrader' | 'device' | '0' | '1' | '2' | '3';

/** A problem the trader can act on, worded for them. */
export class ImportError extends Error {}

export const formatMoney = (amount: number, currency?: string): string =>
  `${amount > 0 ? '+' : amount < 0 ? '-' : ''}${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`;

// --- Reading the file --------------------------------------------------------

/** MetaTrader 5 saves UTF-16, MetaTrader 4 an older Windows encoding, most others UTF-8. */
export function decodeFile(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if (bytes[0] === 0x50 && bytes[1] === 0x4b) {
    throw new ImportError('This is an Excel file. In MetaTrader, save the report as HTML instead. In a spreadsheet app, save it as CSV.');
  }
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0)) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

export function parseBrokerFile(text: string, dateOrder?: DateOrder): BrokerFile {
  const isHtml = /<(html|table|!doctype)/i.test(text.slice(0, 5000));
  const file = isHtml ? parseReport(text) : parseCsv(text, dateOrder);
  if (file.trades.length === 0) {
    throw new ImportError(isHtml
      ? 'No closed trades were found in this report. Check that the period you chose has closed trades and that MetaTrader is set to English, then save the report again.'
      : 'No closed trades could be read from this file.');
  }
  return file;
}

type Field = 'id' | 'symbol' | 'type' | 'volume' | 'openTime' | 'closeTime' | 'openPrice' | 'closePrice'
  | 'stopLoss' | 'takeProfit' | 'profit' | 'netProfit' | 'cost';
type Columns = Partial<Record<Field, number[]>>;

const FIELD_NAMES: [Field, RegExp][] = [
  ['id', /^(ticket|position|positionid|tradeid|id|orderid|order)$/],
  ['symbol', /^(symbol|item|instrument|pair|market|ticker|asset|contract)$/],
  ['type', /^(type|side|direction|action|buysell|longshort|marketpos|positionside)$/],
  ['volume', /^(volume|size|lots|lotsize|quantity|qty|amount)$/],
  ['openTime', /^(open|opened|opening|entry)(at|on)?(date|time|datetime|timestamp)+(utc|gmt)?$|^opened(at)?$/],
  ['closeTime', /^(close|closed|closing|exit)(at|on)?(date|time|datetime|timestamp)+(utc|gmt)?$|^closed(at)?$/],
  ['openPrice', /^(avg|average)?(open|opening|entry)(price|rate)?$|^(buy|in)price$/],
  ['closePrice', /^(avg|average)?(close|closing|exit)(price|rate)?$|^(sell|out)price$/],
  ['stopLoss', /^(sl|stop|stoploss|stopprice|initialstop|initialstoploss)$/],
  ['takeProfit', /^(tp|takeprofit|target|targetprice)$/],
  ['netProfit', /^net(profit|pl|pnl|profitloss)?[a-z]{0,3}$/],
  ['profit', /^(gross)?(profit|pl|pnl|profitloss|realizedpnl|realizedpl)[a-z]{0,3}$/],
  ['cost', /^(commission|swap|taxes|fee|fees)$/],
];

/** Finds each column by its name, or returns null if this is not a list of finished trades. */
function findColumns(headers: string[]): Columns | null {
  const columns: Columns = {};
  headers.forEach((header, index) => {
    if (header.includes('%')) return;
    const name = header.toLowerCase().replace(/[^a-z]/g, '');
    let field = FIELD_NAMES.find(([, pattern]) => pattern.test(name))?.[0];
    // MetaTrader calls both columns "Time" and both "Price": the opening comes first
    if (/^(time|date)$/.test(name)) field = columns.openTime ? 'closeTime' : 'openTime';
    if (name === 'price') field = columns.openPrice ? 'closePrice' : 'openPrice';
    if (field) (columns[field] ??= []).push(index);
  });
  const needed: Field[] = ['symbol', 'type', 'openTime', 'closeTime', 'openPrice', 'closePrice'];
  return needed.every(field => columns[field]) ? columns : null;
}

const isHeader = (cells: string[]): boolean => {
  const names = cells.map(cell => cell.toLowerCase().replace(/[^a-z]/g, ''));
  return names.some(n => /^(symbol|item)$/.test(n)) && names.includes('type');
};

function toNumber(text: string | undefined, decimalComma = false): number | undefined {
  if (!text) return undefined;
  const isNegative = /^\s*\(.*\)\s*$/.test(text) || /^[^\d]*[-\u2212]/.test(text);
  let digits = text.replace(/[^\d.,]/g, '');
  digits = decimalComma ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
  if (!/\d/.test(digits)) return undefined;
  const value = Number(digits);
  return Number.isFinite(value) ? (isNegative ? -value : value) : undefined;
}

function toTime(text: string, dateOrder: DateOrder): { at: number; isUtc: boolean } | undefined {
  const date = text.match(/(\d{4})[-./](\d{1,2})[-./](\d{1,2})/);
  const other = date ? null : text.match(/(\d{1,2})[-./](\d{1,2})[-./](\d{4}|\d{2})(?!\d)/);
  let year: number, month: number, day: number;
  if (date) {
    [year, month, day] = date.slice(1).map(Number);
  } else if (other) {
    const [first, second, last] = other.slice(1).map(Number);
    year = last < 100 ? 2000 + last : last;
    [day, month] = dateOrder === 'dmy' ? [first, second] : [second, first];
  } else {
    return undefined;
  }
  if (month < 1 || month > 12 || day < 1 || day > 31) return undefined;

  const time = text.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\.\d+)?\s*([ap]m)?/i);
  let hour = Number(time?.[1] ?? 0);
  if (time?.[4]) hour = (hour % 12) + (time[4].toLowerCase() === 'pm' ? 12 : 0);
  let at = Date.UTC(year, month - 1, day, hour, Number(time?.[2] ?? 0), Number(time?.[3] ?? 0));

  const zone = text.match(/:\d{2}(?:\.\d+)?\s*(?:(Z|UTC|GMT)|([+-])(\d{2}):?(\d{2}))\s*$/i);
  if (zone?.[2]) at -= (zone[2] === '-' ? -1 : 1) * (Number(zone[3]) * 60 + Number(zone[4])) * 60_000;
  return { at, isUtc: Boolean(zone) };
}

const toDirection = (type: string): 'long' | 'short' | undefined => {
  const name = type.trim().toLowerCase();
  if (/^(buy|long|b|l)$/.test(name)) return 'long';
  if (/^(sell|short|s)$/.test(name)) return 'short';
  return undefined; // deposits, cancelled orders and notes
};

interface RowOptions {
  account: string;
  dateOrder: DateOrder;
  decimalComma: boolean;
  /** MetaTrader lists costs apart from profit, as negative numbers. */
  addCosts: boolean;
}

/** null: not a trade. undefined: a trade that could not be read. */
function readRow(cells: string[], columns: Columns, options: RowOptions): BrokerTrade | null | undefined {
  const text = (field: Field) => (columns[field] ?? []).map(i => cells[i] ?? '').join(' ').trim();
  const number = (field: Field) => toNumber(cells[columns[field]?.[0] ?? -1], options.decimalComma);
  const direction = toDirection(text('type'));
  if (!direction) return null;

  const symbol = text('symbol');
  const opened = toTime(text('openTime'), options.dateOrder);
  const closed = toTime(text('closeTime'), options.dateOrder);
  const entryPrice = number('openPrice');
  const exitPrice = number('closePrice');
  if (!symbol || !opened || !closed || !entryPrice || !exitPrice || closed.at < opened.at) return undefined;

  let profit = number('netProfit');
  if (profit === undefined) {
    profit = number('profit');
    if (profit !== undefined && options.addCosts) {
      profit = (columns.cost ?? []).reduce((sum, i) => sum + (toNumber(cells[i], options.decimalComma) ?? 0), profit);
    }
  }
  const volume = number('volume');
  const id = text('id') || [symbol, direction, entryPrice, volume].join('/');
  return {
    key: [options.account, id, opened.at, closed.at].join(':'),
    symbol,
    direction,
    volume: volume === undefined ? undefined : Math.abs(volume),
    entryPrice,
    exitPrice,
    stopLoss: number('stopLoss') || undefined, // MetaTrader writes 0 for "none"
    takeProfit: number('takeProfit') || undefined,
    openedAt: opened.at,
    closedAt: closed.at,
    timesAreUtc: opened.isUtc && closed.isUtc,
    profit: profit === undefined ? undefined : Number(profit.toFixed(2)),
  };
}

/** MetaTrader 4 and 5 account reports saved as a web page. */
function parseReport(html: string): BrokerFile {
  const page = new DOMParser().parseFromString(html, 'text/html');
  const pageText = (page.body.textContent ?? '').replace(/\s+/g, ' ');
  const account = pageText.match(/Account:\s*(\d+)/)?.[1] ?? '';
  const currency = pageText.match(/Currency:\s*([A-Z]{3})\b/)?.[1]
    ?? pageText.match(/Account:\s*\d+\s*\(([A-Z]{3})\b/)?.[1];
  const options: RowOptions = { account: `mt${account}`, dateOrder: 'dmy', decimalComma: false, addCosts: true };
  const file: BrokerFile = { format: 'MetaTrader', trades: [], currency, unreadable: 0, dateOrderUnclear: false };

  let columns: Columns | null = null;
  page.querySelectorAll('tr').forEach(row => {
    // MetaTrader 5 hides a comment cell inside each row that the heading row does not have
    const cells = [...row.children]
      .filter(cell => !cell.classList.contains('hidden') && !/display:\s*none/i.test(cell.getAttribute('style') ?? ''))
      .flatMap(cell => [
        (cell.textContent ?? '').replace(/\s+/g, ' ').trim(),
        ...Array<string>(Math.min(30, Math.max(1, Number(cell.getAttribute('colspan')) || 1)) - 1).fill(''),
      ]);
    // Orders, deals and open positions have headings too, and are not finished trades
    if (isHeader(cells)) {
      columns = findColumns(cells);
      return;
    }
    if (!columns) return;
    const trade = readRow(cells, columns, options);
    if (trade) file.trades.push(trade);
    else if (trade === undefined) file.unreadable++;
  });
  return file;
}

function splitCsv(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let isQuoted = false;
  const endRow = () => {
    row.push(cell.trim());
    if (row.some(Boolean)) rows.push(row);
    row = [];
    cell = '';
  };
  for (let i = 0; i < text.length; i++) {
    const char = text[i];
    if (isQuoted) {
      if (char !== '"') cell += char;
      else if (text[i + 1] === '"') cell += text[++i];
      else isQuoted = false;
    } else if (char === '"') isQuoted = true;
    else if (char === delimiter) {
      row.push(cell.trim());
      cell = '';
    } else if (char === '\n') endRow();
    else if (char !== '\r') cell += char;
  }
  endRow();
  return rows;
}

function parseCsv(text: string, chosenOrder?: DateOrder): BrokerFile {
  const sample = text.slice(0, 5000);
  const count = (char: string) => sample.split(char).length;
  const delimiter = ['\t', ';', ','].reduce((best, char) => (count(char) > count(best) ? char : best));
  const rows = splitCsv(text, delimiter);

  // Some brokers put account details above the headings
  const headerIndex = rows.slice(0, 30).findIndex(row => findColumns(row));
  if (headerIndex === -1) {
    throw new ImportError('This file does not list finished trades. It needs one row for each trade, with columns for symbol, side, open time, open price, close time and close price.');
  }
  const columns = findColumns(rows[headerIndex])!;
  const body = rows.slice(headerIndex + 1);

  const dates = body.flatMap(row => [...columns.openTime!, ...columns.closeTime!].map(i => row[i] ?? ''))
    .map(value => value.match(/^\s*(\d{1,2})[-./](\d{1,2})[-./]\d{2,4}/))
    .filter(match => match !== null);
  const isDayFirst = dates.some(match => Number(match[1]) > 12);
  const isMonthFirst = dates.some(match => Number(match[2]) > 12);
  const dateOrder = isDayFirst ? 'dmy' : isMonthFirst ? 'mdy' : chosenOrder ?? 'dmy';

  const options: RowOptions = { account: 'csv', dateOrder, decimalComma: delimiter === ';', addCosts: false };
  const read = body.map(row => readRow(row, columns, options));
  return {
    format: 'CSV',
    trades: read.filter((trade): trade is BrokerTrade => Boolean(trade)),
    unreadable: read.filter(trade => trade === undefined).length,
    dateOrderUnclear: dates.length > 0 && !isDayFirst && !isMonthFirst,
  };
}

// --- Turning broker trades into journal trades -------------------------------

/** How far New York is from UTC at a moment, in milliseconds. */
const newYorkOffset = (at: number): number => {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: 'America/New_York', hourCycle: 'h23',
    year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric',
  }).formatToParts(at);
  const get = (type: string) => Number(parts.find(p => p.type === type)?.value);
  return Date.UTC(get('year'), get('month') - 1, get('day'), get('hour'), get('minute'), get('second')) - at;
};

export function toUtc(brokerTime: number, clock: BrokerClock): number {
  if (clock === 'metatrader') {
    const newYork = brokerTime - 7 * 3_600_000;
    return newYork - newYorkOffset(newYork + 5 * 3_600_000);
  }
  if (clock === 'device') {
    const t = new Date(brokerTime);
    return new Date(t.getUTCFullYear(), t.getUTCMonth(), t.getUTCDate(), t.getUTCHours(), t.getUTCMinutes(), t.getUTCSeconds()).getTime();
  }
  return brokerTime - Number(clock) * 3_600_000;
}

const CURRENCIES = 'USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD|SEK|NOK|DKK|PLN|HUF|CZK|TRY|ZAR|MXN|SGD|HKD|CNH|ILS|THB';
const PAIR = new RegExp(`^(${CURRENCIES}|XAU|XAG|XPT|XPD|BTC|ETH|LTC|XRP|SOL|ADA|BNB|DOGE)/?(USDT|USDC|${CURRENCIES})(?![A-Z0-9]{3})`);

const CRYPTO_PAIR = /^([A-Z0-9]{2,})\/?(USDT|USDC)$/;

/** "EURUSD.raw" and "EURUSDm" become "EUR/USD", which is how the journal writes pairs. */
export const tidySymbol = (symbol: string): string => {
  const name = symbol.trim().toUpperCase();
  const pair = name.match(PAIR) ?? name.match(CRYPTO_PAIR);
  return pair ? `${pair[1]}/${pair[2]}` : name;
};

export interface ImportSettings {
  clock: BrokerClock;
  /** Money lost when the stop is hit. When set, R comes from the money result. */
  riskAmount?: number;
}

const statusFrom = (result: number): LiveTradeStatus => (result > 0 ? 'won' : result < 0 ? 'lost' : 'breakeven');

/** The outcome and R of a finished trade. R is undefined when the risk is not known. */
function score(trade: BrokerTrade, stopLoss: number | undefined, riskAmount?: number) {
  const side = trade.direction === 'long' ? 1 : -1;
  const move = (trade.exitPrice - trade.entryPrice) * side;
  let rMultiple: number | undefined;
  const usesMoney = riskAmount && trade.profit !== undefined && !(trade.stopIsOriginal && stopLoss !== undefined);
  if (usesMoney) rMultiple = trade.profit / riskAmount;
  else if (stopLoss !== undefined) rMultiple = move / ((trade.entryPrice - stopLoss) * side);
  if (rMultiple !== undefined) rMultiple = Number(rMultiple.toFixed(2)) || 0;
  return { rMultiple, status: statusFrom(rMultiple ?? trade.profit ?? move) };
}

/** Brokers keep only the last stop. One moved past the entry no longer says what was risked. */
const riskStop = (direction: 'long' | 'short', entry: number, stop?: number): number | undefined =>
  stop !== undefined && (direction === 'long' ? stop < entry : stop > entry) ? stop : undefined;

export interface ImportRow {
  /**
   * new: not in the journal. closes: finishes a trade logged as open.
   * logged: matches a closed trade typed in by hand.
   */
  kind: 'new' | 'closes' | 'logged';
  trade: LiveTrade;
  profit?: number;
}

export interface ImportPlan {
  /** Newest first. */
  rows: ImportRow[];
  /** Trades that came in with an earlier import. */
  alreadyImported: number;
}

/** Works out what importing would do, without changing anything. */
export function planImport(file: BrokerFile, journal: LiveTrade[], settings: ImportSettings): ImportPlan {
  const importedKeys = new Set(journal.map(t => t.broker?.key).filter(Boolean));
  // Placed from this app, and closed at the broker while the app was not following it
  const placedHere = new Map(journal.filter(t => t.broker?.live && t.status === 'active').map(t => [t.broker!.key, t]));
  const unmatched = new Set(journal.filter(t => !t.broker));
  const seen = new Set<string>();
  const rows: ImportRow[] = [];
  let alreadyImported = 0;

  [...file.trades].sort((a, b) => a.openedAt - b.openedAt).forEach(source => {
    if (importedKeys.has(source.key) && !placedHere.has(source.key)) {
      alreadyImported++;
      return;
    }
    if (seen.has(source.key)) return;
    seen.add(source.key);

    const [opened, closed] = [source.openedAt, source.closedAt]
      .map(time => (source.timesAreUtc ? time : toUtc(time, settings.clock)));
    const pair = tidySymbol(source.symbol);
    const details = {
      exitPrice: source.exitPrice,
      duration: Math.round((closed - opened) / 60_000),
      broker: { key: source.key, name: file.format, volume: source.volume, profit: source.profit, fees: source.fees, currency: file.currency, ...(file.source && { source: file.source }) },
    };

    // The closest entry price wins when several logged trades could be this one
    const match = placedHere.get(source.key) ?? [...unmatched]
      .filter(t => tidySymbol(t.pair) === pair && t.direction === source.direction
        && Math.abs(t.entryPrice - source.entryPrice) <= source.entryPrice * 0.0005
        && Math.abs(Date.parse(`${t.date}T${t.time || '12:00'}:00Z`) - opened) <= 86_400_000)
      .sort((a, b) => Math.abs(a.entryPrice - source.entryPrice) - Math.abs(b.entryPrice - source.entryPrice))[0];
    if (match) unmatched.delete(match);

    if (match?.status === 'active') {
      // The stop typed in at entry is the original one, so it is better than the broker's
      const stopLoss = riskStop(match.direction, source.entryPrice, match.stopLoss);
      rows.push({
        kind: 'closes',
        profit: source.profit,
        trade: { ...match, ...details, broker: { ...match.broker, ...details.broker }, ...score(source, stopLoss, stopLoss === undefined ? settings.riskAmount : undefined) },
      });
      return;
    }

    const stopLoss = riskStop(source.direction, source.entryPrice, source.stopLoss);
    const openedText = new Date(opened).toISOString();
    rows.push({
      kind: match ? 'logged' : 'new',
      profit: source.profit,
      trade: {
        id: `live-${source.key}`,
        systemId: '',
        tradeNumber: 0,
        pair,
        direction: source.direction,
        entryPrice: source.entryPrice,
        stopLoss,
        takeProfit: source.takeProfit,
        notes: '',
        date: openedText.slice(0, 10),
        time: openedText.slice(11, 16),
        ...details,
        ...score(source, stopLoss, settings.riskAmount),
      },
    });
  });
  return { rows: rows.reverse(), alreadyImported };
}

/** The journal after importing the chosen rows. Trades logged by hand keep their notes, tags and system. */
export function applyImport(journal: LiveTrade[], chosen: ImportRow[], systemId: string): LiveTrade[] {
  const closed = new Map(chosen.filter(row => row.kind === 'closes').map(row => [row.trade.id, row.trade]));
  let tradeNumber = nextTradeNumber(journal, systemId) - 1;
  const added = chosen.filter(row => row.kind !== 'closes').reverse()
    .map(row => ({ ...row.trade, systemId, tradeNumber: ++tradeNumber }));
  return [...added.reverse(), ...journal.map(t => closed.get(t.id) ?? t)];
}
