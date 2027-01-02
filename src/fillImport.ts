import type { BrokerFile, BrokerTrade } from './brokerImport';
import { nameOption, readOption, valueOfPoint } from './brokers/contracts';
import { Execution, joinExecutions } from './brokers/roundTrips';

// Reads files that list single buys and sells, which is what most brokers export, and joins them into trades.

export type FillField = 'symbol' | 'side' | 'size' | 'price' | 'time' | 'date' | 'fee' | 'profit' | 'status' | 'effect' | 'expiry' | 'strike' | 'optionType' | 'description' | 'currency' | 'feeCurrency' | 'multiplier';
export type FillColumns = Partial<Record<FillField, number>> & { fees?: number[] };

/** What brokers call each column, the surest names first. Only letters count. */
const NAMES: Record<Exclude<FillField, 'fee'>, RegExp[]> = {
  symbol: [/^(symbol|ticker|tradingsymbol|tickersymbol|symbolticker|stocksymbol|symbolisin)$/, /^(contract|contractname|instrument|instrumentname|pair|tradingpair|currencypair|market|markets|futures|scrip|stockcode)$/, /^(security|stock|asset|product|coin|code|underlying|underlyingsymbol)$/],
  side: [/^(bs|buysell|buyorsell|side|orderside|tradeside|tradeaction|transcode)$/, /^(action|direction|tradetype|transactiontype|transaction|activitytype|activity|operation)$/, /^(type|ordertype)$/],
  size: [/^(filledqty|filledquantity|fillqty|fillquantity|execqty|executedqty|executedquantity|filledsize|qtyfilled|quantityfilled|tradedqty|executed|filled)$/, /^(quantity|qty|size|shares|noofshares|ofshares|numberofshares|contracts|units|lots|volume|vol|tradequantity|quantitytransacted)$/, /^(amount|baseamount)$/],
  price: [/^(avgfillprice|averagefillprice|fillprice|filledprice|avgfilledprice|averagefilledprice|execprice|executionprice|executedprice|avgexecutionprice|tradeprice|dealprice|executedavgprice)$/, /^(avgprice|averageprice|avgtradingprice|avgtradedprice|averagetradedprice)$/, /^(tprice|price|priceshare|pricepershare|pricelocal|unitprice|tradedprice|rate|priceattransaction|spotpriceattransaction|priceusd)$/],
  time: [/^(filltime|filledtime|exectime|executiontime|executedtime|executiondatetime|executedat|executed|executedon|orderexecutiontime|dealtime|tradetime|tradedatetime|lastfilltime|filledat|transactiontime|timeexecuted)(utc|et|est|local)?[a-z]{0,1}$/, /^(datetime|dateandtime|timestamp|time|createdat|created|datetimeutc|timeutc|utctime|dateutc|closingtime|closedat|updatetime|orderfilledtime)$/],
  date: [/^(tradedate|executiondate|execdate|filldate|dealdate|transactiondate|activitydate|rundate|dateexecuted|dateoftrade)$/, /^(date|dateutc|day)$/],
  profit: [/^(realizedpl|realizedpnl|realisedpnl|realisedpl|realizedprofit|realizedprofitloss|closedpnl|fifopnlrealized|profitloss|gainloss|pnl|pl|profit|result)(usd|usdt)?$/],
  status: [/^(status|orderstatus|state)$/],
  effect: [/^(poseffect|positioneffect|openclose|opencloseindicator|openclosed|oc|tradeeffect)$/],
  expiry: [/^(exp|expiry|expiration|expirationdate|expirydate)$/],
  strike: [/^(strike|strikeprice)$/],
  optionType: [/^(putcall|callput|optiontype|callorput|right|cp)$/],
  description: [/^(description|securitydescription|symboldescription|name|securityname)$/],
  currency: [/^(currency|currencyprimary|settlementcurrency|tradecurrency|accountcurrency)$/],
  feeCurrency: [/^(feecoin|feecurrency|commissionasset|feeasset|commissioncurrency|ibcommissioncurrency|feetoken)$/],
  multiplier: [/^(multiplier|contractmultiplier)$/],
};
const FEE = /^(commission|commissions|comm|commfee|ibcommission|brokerage|brokeragefee|fee|fees|feescomm|commissionsfees|commissionsfeestotal|feesandorspread|regfee|regfees|regulatoryfees|miscfees|secfee|taf|taffee|finrafee|nfafee|nscc|exchangefee|exchfees|clearingfee|clearingfees|orffee|orf|cat|tradingfee|transactionfee|transactionfees|platformfee|currencyconversionfee|stampduty|stampdutyreservetax|otherfees|othercosts|gst|stt)(usd|usdt|gbp|eur)?$/;

const lettersOf = (header: string) => header.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/[^a-z]/g, '') || header.toLowerCase().replace(/[^a-z]/g, '');

/** Finds each column by its name, or returns null if this is not a list of buys and sells. */
export function findFillColumns(headers: string[]): { columns: FillColumns; score: number } | null {
  const names = headers.map(lettersOf);
  const columns: FillColumns = {};
  let score = 0;
  (Object.keys(NAMES) as Exclude<FillField, 'fee'>[]).forEach(field => {
    for (const [rank, pattern] of NAMES[field].entries()) {
      const index = names.findIndex((name, i) => pattern.test(name) && !Object.values(columns).includes(i));
      if (index === -1) continue;
      columns[field] = index;
      score += NAMES[field].length - rank;
      break;
    }
  });
  columns.fees = names.flatMap((name, i) => (FEE.test(name) ? [i] : []));
  // An account statement says "Type" for call or put once it has a strike
  if (columns.strike !== undefined && columns.optionType === undefined) {
    const type = names.indexOf('type');
    if (type !== -1 && type !== columns.side) columns.optionType = type;
  }
  const isComplete = columns.symbol !== undefined && columns.size !== undefined && columns.price !== undefined && (columns.time !== undefined || columns.date !== undefined);
  // Orders that list when they were placed come before the list of what was filled in some files
  return isComplete ? { columns, score: score - (names.some(n => /^(timeplaced|placedtime)$/.test(n)) && columns.time === undefined ? 5 : 0) } : null;
}

const toSide = (text: string): 'buy' | 'sell' | undefined => {
  const name = text.trim().toLowerCase().replace(/_/g, ' ');
  if (/^(b|bot|bto|btc|bc|by)$|\b(buy|bought|purchase)\b/.test(name)) return 'buy';
  if (/^(s|sld|sto|stc|ss|sl)$|\b(sell|sold|sale|short)\b/.test(name)) return 'sell';
  if (/^long$/.test(name)) return 'buy';
  return undefined;
};
const toEffect = (side: string, effect: string): 'open' | 'close' | undefined => {
  const name = `${side} ${effect}`.toLowerCase().replace(/_/g, ' ');
  if (/\b(bto|sto|ss|to open|opening|open|o)\b|sell short|sold short|^short\b/.test(name)) return /\b(closing|close|c)\b/.test(name) ? undefined : 'open';
  if (/\b(btc|stc|bc|to close|to cover|cover|closing|close|closed|c)\b/.test(name)) return 'close';
  return undefined;
};
const EXPIRED = /^(oexp|oasgn|oexcs|exp)$|\b(expired|expiration|assigned|assignment|exercised)\b/i;
const NOT_FILLED = /cancel|reject|expired|pending|working|inactive|failed|void/i;

export interface FillReader {
  toNumber: (text: string | undefined) => number | undefined;
  toTime: (text: string) => { at: number; isUtc: boolean; isDay: boolean } | undefined;
}

/** "AAPL" with a strike and a date beside it, or a name that holds all of it. */
function symbolOf(cells: string[], columns: FillColumns, { toTime, toNumber }: FillReader): string {
  const text = (field: FillField) => (columns[field] === undefined ? '' : cells[columns[field]!] ?? '').trim();
  const symbol = text('symbol');
  const strike = toNumber(text('strike'));
  const type = text('optionType').toUpperCase();
  if (strike && /^(C|P|CALL|PUT)$/.test(type)) {
    const expiry = toTime(text('expiry'));
    if (expiry) {
      const day = new Date(expiry.at).toLocaleDateString('en-GB', { day: '2-digit', month: 'short', year: '2-digit', timeZone: 'UTC' }).toUpperCase().replace('SEPT', 'SEP').replace(/ /g, '');
      return nameOption({ root: symbol.split(' ')[0].toUpperCase(), expiry: day, strike, type: type[0] as 'C' | 'P' });
    }
  }
  const option = readOption(symbol) ?? readOption(text('description').replace(/^option (expiration|assignment|assigned|exercise|exercised) (for|of) /i, ''));
  // Kraken writes XXBTZUSD for BTC/USD
  return option ? nameOption(option) : symbol.toUpperCase().replace(/^[A-Z_]+:(?=[A-Z0-9])/, '').replace(/^X([A-Z]{3})Z([A-Z]{3})$/, '$1$2').replace(/^XBT/, 'BTC').replace(/^([A-Z]{3})\.([A-Z]{3})$/, '$1/$2');
}

/** Letters after a number, such as the coin in "0.01BNB". */
const unitOf = (text: string) => text.trim().match(/\d\s*([A-Z]{2,})$/)?.[1];

export function readFills(rows: string[][], columns: FillColumns, format: string, reader: FillReader, isShares = false): BrokerFile {
  const { toNumber, toTime } = reader;
  const file: BrokerFile = { format, trades: [], unreadable: 0, dateOrderUnclear: false };
  const feeColumns = columns.fees ?? [];
  // Some write costs as negative numbers and some as positive ones
  const feeSign = new Map(feeColumns.map(i => [i, rows.reduce((sum, row) => sum + (toNumber(row[i]) ?? 0), 0) < 0 ? -1 : 1]));
  const isSigned = columns.side === undefined && rows.some(row => (toNumber(row[columns.size!]) ?? 0) < 0);
  const hasDays = new Set<number>();
  let lastTime = '';
  let areUtc = true;

  const executions = rows.flatMap((row): Execution[] => {
    const text = (field: FillField) => (columns[field] === undefined ? '' : row[columns[field]!] ?? '').trim();
    const sideText = text('side');
    const amount = toNumber(text('size'));
    const isExpiry = EXPIRED.test(sideText) || /^(EXPIRED|ASSIGNED|EXERCISED)\b/i.test(text('description'));
    const side = toSide(sideText) ?? (isSigned && amount ? (amount < 0 ? 'sell' : 'buy') : undefined);
    if (!side && !isExpiry) return []; // deposits, dividends and notes
    if (NOT_FILLED.test(text('status')) && !/partial/i.test(text('status'))) return [];
    const listed = toNumber(text('price'));
    // tastytrade lists the money of one contract as its price, and the price itself only in the description
    const quoted = toNumber(text('description').match(/ @ ([\d.,]+)/)?.[1]);
    const price = listed && quoted && columns.multiplier !== undefined ? quoted : listed && Math.abs(listed);
    const symbol = symbolOf(row, columns, reader);
    if (!symbol) return [];
    if (!isExpiry && (!amount || price === undefined)) {
      // An order that never filled has nothing in these
      if (columns.status === undefined && (text('size') || text('price'))) file.unreadable++;
      return [];
    }
    let when = text('time') || '';
    if (!toTime(when) && text('date')) when = `${text('date')} ${when}`;
    if (!when.trim() && columns.effect !== undefined) when = lastTime; // the other legs of a spread
    const time = toTime(when);
    if (!time) {
      file.unreadable++;
      return [];
    }
    lastTime = when;
    const at = time.isDay ? time.at + 12 * 3_600_000 : time.at;
    if (time.isDay) hasDays.add(at);
    else if (!time.isUtc) areUtc = false;
    const isOption = readOption(symbol) !== null;
    if (isExpiry && !isOption) return [];
    const feeUnit = text('feeCurrency').toUpperCase();
    const fee = feeColumns.reduce((sum, i) => {
      const unit = (unitOf(row[i] ?? '') ?? feeUnit).toUpperCase();
      // A fee in another coin cannot be taken off the result
      return unit && !symbol.replace(/[^A-Z0-9]/g, '').endsWith(unit) && !/^USD$/.test(unit) ? sum : sum + (toNumber(row[i]) ?? 0) * feeSign.get(i)!;
    }, 0);
    return [{
      symbol, side: side ?? 'sell', size: Math.abs(amount ?? 0), price: price ?? 0, at, fee, isExpiry: isExpiry || undefined, isShortSale: /short|^(ss|sto)$/i.test(sideText) || undefined,
      effect: isExpiry ? undefined : toEffect(sideText, text('effect')), netProfit: toNumber(text('profit')), currency: text('currency').toUpperCase().match(/^[A-Z]{3,4}$/)?.[0],
      pointValue: toNumber(text('multiplier')) || (valueOfPoint(symbol) ?? (isShares && /^[A-Z&-]+$/.test(symbol) ? 1 : undefined)),
    }];
  });
  return finishFills(file, executions, areUtc);
}

/** Joins what was read into trades, and keeps those apart that look the same. */
export function finishFills(file: BrokerFile, executions: Execution[], timesAreUtc: boolean): BrokerFile {
  // Files with only days keep their order within a day, and some list the newest first
  const isNewestFirst = executions.length > 1 && executions[0].at > executions.at(-1)!.at;
  const inOrder = (isNewestFirst ? [...executions].reverse() : [...executions]).sort((a, b) => a.at - b.at);
  // A market where only some lines say open or close is worked out from what was held
  const unmarked = new Set(inOrder.filter(e => !e.effect && !e.isExpiry).map(e => e.symbol));
  const marked = new Set(inOrder.filter(e => e.effect).map(e => e.symbol));
  const { finished, startedEarlier, stillOpen } = joinExecutions(
    inOrder.map(e => (unmarked.has(e.symbol) && marked.has(e.symbol) ? { ...e, effect: undefined } : e))
      // Prices say more than a column that may or may not hold the costs
      .map(e => (e.pointValue !== undefined ? { ...e, netProfit: undefined } : e)), { dust: 0.002 });
  const currencies = new Set(finished.map(t => t.currency));
  const seen = new Map<string, number>();
  const trades = finished.map((t): BrokerTrade => {
    const base = ['fills', t.symbol, t.direction, t.entryPrice, t.size, t.openedAt, t.closedAt].join(':');
    const again = seen.get(base) ?? 0;
    seen.set(base, again + 1);
    return {
      key: again ? `${base}#${again}` : base, symbol: t.symbol, direction: t.direction, volume: t.size, entryPrice: t.entryPrice, exitPrice: t.exitPrice, openedAt: t.openedAt, closedAt: t.closedAt,
      timesAreUtc, profit: t.profit === undefined ? undefined : Number(t.profit.toFixed(2)), fees: t.fees ? Number(t.fees.toFixed(2)) : undefined, ...(currencies.size > 1 && { currency: t.currency }),
    };
  });
  return { ...file, trades, currency: currencies.size === 1 ? [...currencies][0] : undefined, fills: { stillOpen, startedEarlier, plainSales: finished.filter(t => t.isPlainSale).length } };
}
