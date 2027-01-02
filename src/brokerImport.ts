import { LiveTrade, LiveTradeStatus } from './types';
import { nextTradeNumber } from './analytics';
import { flexExecutions } from './brokers/flex';
import { FillColumns, findFillColumns, finishFills, readFills } from './fillImport';
import { readSpreadsheet } from './excelFile';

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
  /** The currency of the profit, where it is not the same for every trade. */
  currency?: string;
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
  /** Trades that were joined from single buys and sells. */
  fills?: { stillOpen: number; startedEarlier: number; /** Trades that began with a plain sale. */ plainSales: number };
  /** The clock this broker most likely writes its times in. */
  clock?: BrokerClock;
}

/** What is in a file: text, or the cells of a spreadsheet. */
export type FileContent = string | string[][];

/** Which column holds what, as the trader chose it for a file that the app does not know. */
export interface ChosenColumns {
  /** Each row is one buy or sell, or a finished trade. */
  kind: 'fills' | 'trades';
  columns: Partial<Record<'symbol' | 'side' | 'size' | 'price' | 'time' | 'fee' | 'profit' | 'exitPrice' | 'closeTime' | 'stopLoss', number>>;
}
/** The columns could not be told apart, so the trader has to. */
export class UnknownColumns extends Error {
  constructor(readonly rows: string[][]) { super('Unknown columns'); }
}

export type DateOrder = 'dmy' | 'mdy';
/** 'metatrader' is New York time plus 7 hours: UTC+2, or UTC+3 while New York is on summer time. */
export type BrokerClock = 'metatrader' | 'newyork' | 'device' | '0' | '1' | '2' | '3';

/** A problem the trader can act on, worded for them. */
export class ImportError extends Error {}

export const formatMoney = (amount: number, currency?: string): string =>
  `${amount > 0 ? '+' : amount < 0 ? '-' : ''}${Math.abs(amount).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}${currency ? ` ${currency}` : ''}`;

// --- Reading the file --------------------------------------------------------

/** MetaTrader 5 saves UTF-16, MetaTrader 4 an older Windows encoding, most others UTF-8. */
export function decodeFile(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  if ((bytes[0] === 0xff && bytes[1] === 0xfe) || (bytes.length > 3 && bytes[1] === 0 && bytes[3] === 0)) {
    return new TextDecoder('utf-16le').decode(bytes);
  }
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    return new TextDecoder('windows-1252').decode(bytes);
  }
}

/** Opens an export of a broker: a web page, CSV, XML or Excel file. */
export async function openFile(buffer: ArrayBuffer): Promise<FileContent> {
  const [a, b, c, d] = new Uint8Array(buffer);
  if (a === 0x25 && b === 0x50 && c === 0x44 && d === 0x46) throw new ImportError('This is a PDF, which cannot be read exactly. Export the same list as CSV or Excel.');
  if (a === 0xd0 && b === 0xcf) throw new ImportError('This is an old Excel file (.xls). Open it in a spreadsheet app and save it as .xlsx or CSV.');
  if (a !== 0x50 || b !== 0x4b) return decodeFile(buffer);
  try {
    return await readSpreadsheet(buffer);
  } catch (e) {
    console.error('Could not read the spreadsheet', e);
    throw new ImportError('This Excel file could not be opened. Save it as CSV and choose that file.');
  }
}

export function parseBrokerFile(content: FileContent, dateOrder?: DateOrder, chosen?: ChosenColumns): BrokerFile {
  if (typeof content !== 'string') return atLeastOne(parseRows(content, dateOrder, chosen));
  const start = content.slice(0, 5000);
  if (/<FlexQueryResponse/i.test(start)) return atLeastOne(parseFlex(content));
  const isHtml = /<(html|table|!doctype)/i.test(start);
  if (!isHtml) return atLeastOne(parseCsv(content, dateOrder, chosen));
  const report = parseReport(content);
  if (report.trades.length > 0 || /MetaTrader|MetaQuotes/i.test(start)) {
    return atLeastOne(report, 'No closed trades were found in this report. Check that the period you chose has closed trades and that MetaTrader is set to English, then save the report again.');
  }
  // Other programs save tables as web pages too
  const page = new DOMParser().parseFromString(content, 'text/html');
  return atLeastOne(parseRows([...page.querySelectorAll('tr')].map(row => [...row.children].map(cell => (cell.textContent ?? '').replace(/\s+/g, ' ').trim())), dateOrder, chosen));
}

const atLeastOne = (file: BrokerFile, message?: string): BrokerFile => {
  if (file.trades.length > 0) return file;
  if (file.fills && file.fills.stillOpen > 0) throw new ImportError('This file only has trades that are still open. Export a period in which you also closed them.');
  throw new ImportError(message ?? 'No closed trades could be read from this file.');
};

function parseFlex(text: string): BrokerFile {
  const { executions } = flexExecutions(new DOMParser().parseFromString(text, 'text/xml'));
  return finishFills({ format: 'Interactive Brokers', trades: [], unreadable: 0, dateOrderUnclear: false }, executions, true);
}

type Field = 'id' | 'symbol' | 'type' | 'volume' | 'openTime' | 'closeTime' | 'openPrice' | 'closePrice'
  | 'stopLoss' | 'takeProfit' | 'profit' | 'netProfit' | 'cost' | 'closingSide';
type Columns = Partial<Record<Field, number[]>>;

const FIELD_NAMES: [Field, RegExp][] = [
  ['id', /^(ticket|position|positionid|tradeid|tradenumber|id|orderid|order|dealid|reference)$/],
  ['symbol', /^(symbol|item|instrument|instrumentname|pair|tradingpair|market|ticker|asset|contract|contracts|contractname|futures|security|stock)$/],
  ['closingSide', /^closing(direction|side)$/],
  ['type', /^(type|side|direction|action|buysell|longshort|marketpos|marketposition|positionside|openingdirection|openingside|positiontype|bs)$/],
  ['volume', /^(volume|size|lots|lotsize|quantity|qty|amount|units|contractsize|closingquantity|closingvolume|closedamount|closedsize|closedqty|shares)$/],
  ['openTime', /^(open|opened|opening|entry|entered|created?)(at|on)?(date|time|datetime|timestamp)+(utc|gmt)?$|^(opened|entered)(at|on)?$|^(date|time)(opened|acquired)$|^(date|time)?open$/],
  ['closeTime', /^(close|closed|closing|exit|exited)(at|on)?(date|time|datetime|timestamp)+(utc|gmt)?$|^(closed|exited)(at|on)?$|^(date|time)(closed|sold)$|^tradetime$/],
  ['openPrice', /^(avg|average)?(open|opening|entry|entered)(avg|average)?(price|rate|level)?$|^(buy|in)price$/],
  ['closePrice', /^(avg|average)?(close|closing|exit|exited|closed)(avg|average)?(price|rate|level)?$|^(sell|out)price$/],
  ['stopLoss', /^(sl|stop|stoploss|stopprice|initialstop|initialstoploss)$/],
  ['takeProfit', /^(tp|takeprofit|target|targetprice)$/],
  ['netProfit', /^net(profit|pl|pnl|profitloss)?[a-z]{0,3}$/],
  ['profit', /^(gross|closed|realized|realised|total)?(profit|pl|pnl|profitloss|profitandloss|gainloss)[a-z]{0,4}$|^(cash)?result$/],
  ['cost', /^(commission|commissions|swap|taxes|fee|fees)$/],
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
  // Some only tell when a trade was closed
  columns.openTime ??= columns.closeTime;
  const needed: Field[] = ['symbol', 'closeTime', 'openPrice', 'closePrice'];
  return needed.every(field => columns[field]) && (columns.type || columns.closingSide || columns.volume || columns.profit) ? columns : null;
}

const isHeader = (cells: string[]): boolean => {
  const names = cells.map(cell => cell.toLowerCase().replace(/[^a-z]/g, ''));
  return names.some(n => /^(symbol|item)$/.test(n)) && names.includes('type');
};

function toNumber(text: string | undefined, decimalComma = false): number | undefined {
  if (!text) return undefined;
  const isNegative = /^[^\d]*\(/.test(text) || /^[^\d]*[-\u2212]/.test(text);
  let digits = text.replace(/[^\d.,]/g, '');
  digits = decimalComma ? digits.replace(/\./g, '').replace(',', '.') : digits.replace(/,/g, '');
  if (!/\d/.test(digits)) return undefined;
  const value = Number(digits);
  return Number.isFinite(value) ? (isNegative ? -value : value) : undefined;
}

const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
/** Hours that the zones in the exports of American brokers are behind UTC. */
const ZONES: Record<string, number> = { EDT: 4, EST: 5, CDT: 5, CST: 6, MDT: 6, MST: 7, PDT: 7, PST: 8 };

function toTime(text: string, dateOrder: DateOrder): { at: number; isUtc: boolean; isDay: boolean } | undefined {
  // Seconds or milliseconds since 1970, 20260117;093015, and 17 Jan 2026 or Jan 17, 2026
  if (/^\s*1\d{9}(\d{3})?\s*$/.test(text)) return { at: text.trim().length === 10 ? Number(text) * 1000 : Number(text), isUtc: true, isDay: false };
  text = text.replace(/^\s*(20\d{2})(\d{2})(\d{2})(?=\D|$)/, '$1-$2-$3').replace(/^(\d{4}-\d{2}-\d{2})[;, T]+(\d{2})(\d{2})(\d{2})$/, '$1 $2:$3:$4')
    .replace(/(\d{1,2})[\s-]([a-z]{3})[a-z]*[\s,-]+(\d{4}|\d{2})(?!\d|:)/i, (all, day, month, year) => (MONTHS.includes(month.toLowerCase()) ? `${year.length === 2 ? `20${year}` : year}-${MONTHS.indexOf(month.toLowerCase()) + 1}-${day}` : all))
    .replace(/([a-z]{3})[a-z]*\.?\s(\d{1,2}),?\s(\d{4})/i, (all, month, day, year) => (MONTHS.includes(month.toLowerCase()) ? `${year}-${MONTHS.indexOf(month.toLowerCase()) + 1}-${day}` : all));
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
  const american = text.match(/:\d{2}.*\b([ECMP][DS]T)\b/)?.[1];
  if (american) at += ZONES[american] * 3_600_000;
  const isNewYork = /:\d{2}.*\bET\b/.test(text);
  if (isNewYork) at = toUtc(at, 'newyork');
  if (zone?.[2]) at -= (zone[2] === '-' ? -1 : 1) * (Number(zone[3]) * 60 + Number(zone[4])) * 60_000;
  return { at, isUtc: Boolean(zone || american || isNewYork), isDay: !time };
}

const toDirection = (type: string): 'long' | 'short' | undefined => {
  const name = type.trim().toLowerCase();
  // A pending order such as "buy limit" never became a trade
  if (/\b(limit|stop)\b/.test(name)) return undefined;
  if (/^(b|l)$|^(buy|long|bought)\b/.test(name)) return 'long';
  if (/^(s)$|^(sell|short|sold)\b/.test(name)) return 'short';
  return undefined; // deposits, cancelled orders and notes
};

interface RowOptions {
  account: string;
  dateOrder: DateOrder;
  decimalComma: boolean;
  /** MetaTrader lists costs apart from profit, as negative numbers. */
  addCosts: boolean;
}

/** Without a column for it, the sign of the size or of the result tells whether a trade was long or short. */
function readDirection(columns: Columns, { type, closing, size, result, move }: { type: string; closing: string; size: string; result: number; move: number }): 'long' | 'short' | undefined {
  if (columns.type) return toDirection(type);
  if (columns.closingSide) return { long: 'short', short: 'long' }[toDirection(closing) ?? ''] as 'long' | 'short' | undefined; // a long is closed by selling
  if (/^\s*[+-]/.test(size)) return size.includes('-') ? 'short' : 'long';
  return result * move === 0 ? undefined : result * move > 0 ? 'long' : 'short';
}

/** null: not a trade. undefined: a trade that could not be read. */
function readRow(cells: string[], columns: Columns, options: RowOptions): BrokerTrade | null | undefined {
  const text = (field: Field) => (columns[field] ?? []).map(i => cells[i] ?? '').join(' ').trim();
  const number = (field: Field) => toNumber(cells[columns[field]?.[0] ?? -1], options.decimalComma);
  const symbol = text('symbol');
  const opened = toTime(text('openTime'), options.dateOrder);
  const closed = toTime(text('closeTime'), options.dateOrder);
  const entryPrice = number('openPrice');
  const exitPrice = number('closePrice');
  const direction = readDirection(columns, { type: text('type'), closing: text('closingSide'), size: text('volume'), result: number('netProfit') ?? number('profit') ?? 0, move: (exitPrice ?? 0) - (entryPrice ?? 0) });
  if (!direction) return null;
  if (!symbol || !opened || !closed || !entryPrice || !exitPrice || closed.at < opened.at) return undefined;
  if (closed.isDay) closed.at += 12 * 3_600_000; // noon, so that it stays on its day in every time zone
  if (opened.isDay) opened.at = Math.min(opened.at + 12 * 3_600_000, closed.at);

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
    timesAreUtc: (opened.isUtc && closed.isUtc) || (opened.isDay && closed.isDay),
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

function parseCsv(text: string, chosenOrder?: DateOrder, chosen?: ChosenColumns): BrokerFile {
  const sample = text.slice(0, 5000);
  const count = (char: string) => sample.split(char).length;
  const delimiter = ['\t', ';', ','].reduce((best, char) => (count(char) > count(best) ? char : best));
  return parseRows(splitCsv(text, delimiter), chosenOrder, chosen, delimiter === ';');
}

const lower = (row: string[]) => row.map(cell => cell.toLowerCase().replace(/[^a-z]/g, ''));

/** Tradovate lists a finished trade as what was bought and what was sold. Whichever came first says the direction. */
function fromBoughtAndSold(rows: string[][]): string[][] | null {
  const at = rows.slice(0, 30).findIndex(row => ['buyprice', 'sellprice', 'boughttimestamp', 'soldtimestamp'].every(name => lower(row).includes(name)));
  if (at === -1) return null;
  const column = (name: string) => lower(rows[at]).indexOf(name);
  const [buyPrice, sellPrice, bought, sold, symbol, size, profit] = ['buyprice', 'sellprice', 'boughttimestamp', 'soldtimestamp', 'symbol', 'qty', 'pnl'].map(column);
  return [['Symbol', 'Type', 'Size', 'Entry time', 'Exit time', 'Entry price', 'Exit price', 'Profit'], ...rows.slice(at + 1).map(row => {
    const isLong = (toTime(row[bought] ?? '', 'mdy')?.at ?? 0) <= (toTime(row[sold] ?? '', 'mdy')?.at ?? 0);
    const sides = isLong ? [row[bought], row[sold], row[buyPrice], row[sellPrice]] : [row[sold], row[bought], row[sellPrice], row[buyPrice]];
    return [row[symbol], isLong ? 'long' : 'short', row[size], ...sides, row[profit]].map(cell => cell ?? '');
  })];
}

/** An activity statement of Interactive Brokers names the section in front of every row. */
function fromStatement(rows: string[][]): string[][] | null {
  const trades = rows.filter(row => row[0] === 'Trades');
  const header = trades.find(row => row[1] === 'Header' && row.includes('Symbol'));
  if (!header) return null;
  const [kind, size, price, proceeds] = ['DataDiscriminator', 'Quantity', 'T. Price', 'Proceeds'].map(name => header.indexOf(name));
  const orders = trades.filter(row => row[1] === 'Data' && (kind === -1 || row[kind] === 'Order'));
  // What one contract stands for is not listed, but follows from what it brought in
  return [[...header.map(name => (name === 'Code' ? 'Open/Close' : name)), 'Multiplier'], ...orders.map(row => {
    const [amount, paid, money] = [size, price, proceeds].map(i => Math.abs(toNumber(row[i]) ?? 0));
    return [...header.map((_, i) => row[i] ?? ''), amount && paid && money ? String(Number((money / (amount * paid)).toPrecision(3))) : ''];
  })];
}

/** eToro writes the market and the direction in one cell, as in "Buy Apple". */
function fromEtoro(rows: string[][]): string[][] | null {
  const at = rows.findIndex(row => ['positionid', 'action', 'openrate', 'closerate'].every(name => lower(row).includes(name)));
  if (at === -1) return null;
  const names = lower(rows[at]);
  const column = (...patterns: RegExp[]) => patterns.map(pattern => names.findIndex(name => pattern.test(name))).find(i => i !== -1) ?? -1;
  const used = [/^positionid$/, /^units/, /^opendate/, /^closedate/, /^openrate$/, /^closerate$/, /^stoplossrate$/, /^takeprofitrate$/].map(name => column(name)).concat(column(/^profitusd$/, /^profit/));
  const [action, side] = [column(/^action$/), column(/^longshort$/)];
  const end = rows.findIndex((row, i) => i > at && row.filter(Boolean).length >= 4 && !/^\d+$/.test(row[used[0]] ?? '')); // the next sheet
  return [['Position ID', 'Units', 'Open time', 'Close time', 'Open price', 'Close price', 'Stop loss', 'Take profit', 'Profit', 'Symbol', 'Type'], ...rows.slice(at + 1, end === -1 ? undefined : end).map(row => {
    const [, direction = '', market = ''] = (row[action] ?? '').match(/^(?:(buy|sell|long|short)\s+)?(.*)$/i) ?? [];
    return [...used.map(i => row[i] ?? ''), market, row[side] || direction];
  })];
}

const MARK = 'Chosen';
/** Puts the trader's own choice of columns under names that are always understood. */
function renameChosen(rows: string[][], { kind, columns }: ChosenColumns): string[][] {
  const names: [keyof ChosenColumns['columns'], string][] = kind === 'fills'
    ? [['symbol', 'Symbol'], ['side', 'Side'], ['size', 'Quantity'], ['price', 'Price'], ['time', 'DateTime'], ['fee', 'Fee'], ['profit', 'Profit']]
    : [['symbol', 'Symbol'], ['side', 'Type'], ['size', 'Size'], ['price', 'Entry price'], ['time', 'Entry time'], ['exitPrice', 'Exit price'], ['closeTime', 'Exit time'], ['stopLoss', 'Stop loss'], ['profit', 'Profit']];
  const used = names.filter(([field]) => columns[field] !== undefined);
  return [[...used.map(([, name]) => name), MARK], ...rows.map(row => [...used.map(([field]) => row[columns[field]!] ?? ''), ''])];
}

function parseRows(all: string[][], chosenOrder?: DateOrder, chosen?: ChosenColumns, decimalComma = false): BrokerFile {
  const american = chosen ? null : fromBoughtAndSold(all) ?? fromStatement(all);
  const rows = chosen ? renameChosen(all, chosen) : american ?? fromEtoro(all) ?? all;
  const isStatement = american?.[0][0] === 'Trades';
  const tradesAt = rows.findIndex(row => findColumns(row));
  const columns = tradesAt === -1 || chosen?.kind === 'fills' ? null : findColumns(rows[tradesAt])!;
  // A statement can hold several lists, and the one that names its columns best has the fills
  const fills = columns ? undefined : rows.map((row, at) => ({ at, found: row.filter(Boolean).length >= 4 ? findFillColumns(row) : null })).filter(r => r.found && (r.found.columns.side !== undefined || rows.length > r.at + 1))
    .sort((a, b) => b.found!.score - a.found!.score)[0];
  if (!columns && !fills) {
    if (!all.some((row, i) => i > 0 && row.filter(Boolean).length >= 3)) throw new ImportError('This file does not hold a list of trades. Export your orders, fills or closed trades as CSV or Excel.');
    throw new UnknownColumns(all);
  }
  const headerAt = columns ? tradesAt : fills!.at;
  const headers = rows[headerAt];
  const body = rows.slice(headerAt + 1);

  const timeColumns = columns ? [...columns.openTime!, ...columns.closeTime!] : [fills!.found!.columns.time, fills!.found!.columns.date].filter(i => i !== undefined);
  const dates = body.flatMap(row => timeColumns.map(i => row[i] ?? ''))
    .map(value => value.match(/^\s*(\d{1,2})[-./](\d{1,2})[-./]\d{2,4}/))
    .filter(match => match !== null);
  const isDayFirst = dates.some(match => Number(match[1]) > 12);
  const isMonthFirst = dates.some(match => Number(match[2]) > 12);
  const isAmerican = american !== null || /\b[ECMP][DS]T\b/.test(body.slice(0, 20).flat().join(' '));
  const dateOrder = isDayFirst ? 'dmy' : isMonthFirst ? 'mdy' : chosenOrder ?? (isAmerican ? 'mdy' : 'dmy');
  const dateOrderUnclear = dates.length > 0 && !isDayFirst && !isMonthFirst;

  // "Opening time (UTC+2)" and "Date(UTC)"
  const zone = timeColumns.map(i => headers[i].match(/(?:utc|gmt)(?:\s*([+-]\d{1,2})(?::?(\d{2}))?)?/i)).find(Boolean);
  const offset = zone ? (Number(zone[1] ?? 0) + Math.sign(Number(zone[1] ?? 0)) * Number(zone[2] ?? 0) / 60) * 3_600_000 : 0;
  if (!columns) {
    const file = readFills(body, fills!.found!.columns, isStatement ? 'Interactive Brokers' : 'CSV', {
      toNumber: text => toNumber(text, decimalComma),
      toTime: text => {
        const time = toTime(text, dateOrder);
        return time && (time.isUtc || !zone ? time : { ...time, at: time.isDay ? time.at : time.at - offset, isUtc: true });
      },
    }, lower(headers).some(name => /^(isin|exchange|series|cusip)$/.test(name)));
    return { ...file, dateOrderUnclear, ...(isStatement && { clock: 'newyork' }) };
  }
  // A MetaTrader 5 report saved as Excel lists costs apart from the profit
  const isMetaTrader = Boolean(columns.cost) && lower(headers).includes('swap') && lower(headers).includes('position');
  const options: RowOptions = { account: 'csv', dateOrder, decimalComma, addCosts: isMetaTrader };
  // A later list in the same file, such as orders, has headings of its own
  const end = body.findIndex(row => isMetaTrader && isHeader(row));
  const read = (end === -1 ? body : body.slice(0, end)).map(row => readRow(row, columns, options));
  return {
    format: isMetaTrader ? 'MetaTrader' : 'CSV',
    trades: read.filter((trade): trade is BrokerTrade => Boolean(trade))
      .map(t => (t.timesAreUtc || !zone ? t : { ...t, openedAt: t.openedAt - offset, closedAt: t.closedAt - offset, timesAreUtc: true })),
    unreadable: read.filter(trade => trade === undefined).length,
    dateOrderUnclear,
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
  if (clock === 'newyork') return brokerTime - newYorkOffset(brokerTime + 5 * 3_600_000);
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
      broker: { key: source.key, name: file.format, volume: source.volume, profit: source.profit, fees: source.fees, currency: source.currency ?? file.currency, ...(file.source && { source: file.source }) },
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
