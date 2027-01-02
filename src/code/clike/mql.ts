import type { Candle } from '../../replay/engine';
import { Broker, Lot } from '../broker';
import { Prices, pricesOf } from '../series';
import { bare, CodeError, CodeEvent, CodeInput, CodeLine, CodeResult, InputValue, LineStyle, RunInput, sideOf, unsupported } from '../types';
import { Host, HostFunc, HostName, List, Machine, Ref, textOf, Thing } from './machine';
import { CParser, Type } from './parse';
import { Frame, frameOf, reachOf, Study } from './studies';

/**
 * MQL4 and MQL5, of MetaTrader. An indicator is worked out over all candles at once, as MetaTrader does. An expert
 * advisor gets one tick at the open of each candle, as in the “Open prices only” mode of its strategy tester.
 */

const EMPTY = 2147483647;
const WEB: Record<string, string> = { red: 'F23645', lime: '00E676', green: '22C55E', blue: '2196F3', yellow: 'FDD835', white: 'FFFFFF', black: '363A45', gray: '787B86', silver: 'B2B5BE', maroon: '880E4F', olive: '808000', navy: '311B92', purple: '9C27B0', teal: '00897B', aqua: '00BCD4', magenta: 'E040FB', fuchsia: 'E040FB', orange: 'FF9800', gold: 'F59E0B', dodgerblue: '2196F3', deepskyblue: '00BCD4', royalblue: '4169E1', steelblue: '4682B4', lightblue: '90CAF9', skyblue: '87CEEB', cornflowerblue: '6495ED', mediumblue: '0000CD', darkblue: '311B92', crimson: 'DC143C', tomato: 'FF6347', orangered: 'FF4500', darkorange: 'FF8C00', coral: 'FF7F50', salmon: 'FA8072', pink: 'F48FB1', hotpink: 'FF69B4', deeppink: 'FF1493', firebrick: 'B22222', indianred: 'CD5C5C', brown: '8D6E63', chocolate: 'D2691E', forestgreen: '228B22', seagreen: '2E8B57', mediumseagreen: '3CB371', limegreen: '32CD32', springgreen: '00FF7F', darkgreen: '15803D', lightgreen: '90EE90', lawngreen: '7CFC00', chartreuse: '7FFF00', greenyellow: 'ADFF2F', turquoise: '40E0D0', mediumturquoise: '48D1CC', lightseagreen: '20B2AA', violet: 'EE82EE', orchid: 'DA70D6', mediumorchid: 'BA55D3', blueviolet: '8A2BE2', slateblue: '6A5ACD', indigo: '4B0082', khaki: 'F0E68C', goldenrod: 'DAA520', dimgray: '696969', darkgray: '787B86', lightgray: 'D3D3D3', slategray: '708090', lightslategray: '778899', gainsboro: 'DCDCDC', snow: 'FFFAFA' };
const colorInt = (hex: string) => parseInt(hex.slice(4, 6) + hex.slice(2, 4) + hex.slice(0, 2), 16);
const hexOf = (v: number) => (v >= 0 && v <= 0xffffff ? `#${[v & 255, (v >> 8) & 255, (v >> 16) & 255].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase()}` : '');
/** As in #property indicator_color1, where it is only a word */
const colorWord = (word: string): string => { const w = word.trim().replace(/^clr/i, '').toLowerCase(); if (WEB[w]) return `#${WEB[w]}`; if (/^0x/i.test(word)) return hexOf(parseInt(word, 16)); if (/^\d+,\d+,\d+$/.test(word)) return `#${word.split(',').map(x => Number(x).toString(16).padStart(2, '0')).join('')}`; return /^\d+$/.test(word) ? hexOf(Number(word)) : ''; };

const numbered = (from: number, names: string) => Object.fromEntries(names.split(' ').map((n, k) => [n, from + k]));
const MINUTES: Record<string, number> = { PERIOD_CURRENT: 0, PERIOD_M1: 1, PERIOD_M2: 2, PERIOD_M3: 3, PERIOD_M4: 4, PERIOD_M5: 5, PERIOD_M6: 6, PERIOD_M10: 10, PERIOD_M12: 12, PERIOD_M15: 15, PERIOD_M20: 20, PERIOD_M30: 30, PERIOD_H1: 60, PERIOD_H2: 120, PERIOD_H3: 180, PERIOD_H4: 240, PERIOD_H6: 360, PERIOD_H8: 480, PERIOD_H12: 720, PERIOD_D1: 1440, PERIOD_W1: 10080, PERIOD_MN1: 43200 };
const COMMON: Record<string, number> = {
  ...MINUTES, ...numbered(0, 'MODE_SMA MODE_EMA MODE_SMMA MODE_LWMA'), EMPTY_VALUE: EMPTY, EMPTY: -1, WHOLE_ARRAY: 0, WRONG_VALUE: -1, CLR_NONE: -1, clrNONE: -1, DBL_MAX: Number.MAX_VALUE, DBL_MIN: 2.2250738585072014e-308, DBL_EPSILON: 2.220446049250313e-16, FLT_MAX: 3.402823466e38, INT_MAX: 2147483647, INT_MIN: -2147483648, LONG_MAX: Number.MAX_SAFE_INTEGER, LONG_MIN: Number.MIN_SAFE_INTEGER, UINT_MAX: 4294967295, M_PI: Math.PI, M_E: Math.E, M_SQRT2: Math.SQRT2, INVALID_HANDLE: -1, NaN: NaN, TIME_DATE: 1, TIME_MINUTES: 2, TIME_SECONDS: 4, INIT_SUCCEEDED: 0, INIT_FAILED: 1, INIT_PARAMETERS_INCORRECT: 32767, MODE_MAIN: 0, MODE_SIGNAL: 1, MODE_UPPER: 1, MODE_LOWER: 2, MAIN_LINE: 0, SIGNAL_LINE: 1, BASE_LINE: 0, UPPER_BAND: 1, LOWER_BAND: 2, UPPER_LINE: 0, LOWER_LINE: 1, PLUSDI_LINE: 1, MINUSDI_LINE: 2, GATORJAW_LINE: 0, GATORTEETH_LINE: 1, GATORLIPS_LINE: 2, STAT_PROFIT: 19, MQL_TESTER: 6, MQL_OPTIMIZATION: 13, MQL_VISUAL_MODE: 14, MQL_TRADE_ALLOWED: 4, TERMINAL_TRADE_ALLOWED: 8, MQL_PROGRAM_NAME: 0, MQL_TESTER_: 6,
  ...numbered(0, 'SUNDAY MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY'), ...numbered(0, 'STYLE_SOLID STYLE_DASH STYLE_DOT STYLE_DASHDOT STYLE_DASHDOTDOT'), ...numbered(0, 'INDICATOR_DATA INDICATOR_COLOR_INDEX INDICATOR_CALCULATIONS'), ...numbered(0, 'INDICATOR_DIGITS INDICATOR_HEIGHT INDICATOR_LEVELS INDICATOR_LEVELCOLOR INDICATOR_LEVELSTYLE INDICATOR_LEVELWIDTH'), INDICATOR_MINIMUM: 10, INDICATOR_MAXIMUM: 11, INDICATOR_LEVELVALUE: 12, INDICATOR_SHORTNAME: 20, INDICATOR_LEVELTEXT: 21,
  SYMBOL_BID: 1, SYMBOL_ASK: 4, SYMBOL_LAST: 7, SYMBOL_POINT: 16, SYMBOL_DIGITS: 17, SYMBOL_SPREAD: 18, SYMBOL_TRADE_TICK_VALUE: 26, SYMBOL_TRADE_TICK_SIZE: 27, SYMBOL_TRADE_CONTRACT_SIZE: 28, SYMBOL_TRADE_STOPS_LEVEL: 31, SYMBOL_TRADE_FREEZE_LEVEL: 32, SYMBOL_VOLUME_MIN: 34, SYMBOL_VOLUME_MAX: 35, SYMBOL_VOLUME_STEP: 36, SYMBOL_FILLING_MODE: 50, SYMBOL_TRADE_MODE: 30, SYMBOL_CURRENCY_BASE: 22, SYMBOL_CURRENCY_PROFIT: 23, SYMBOL_TRADE_TICK_VALUE_PROFIT: 53, SYMBOL_TRADE_TICK_VALUE_LOSS: 54, SYMBOL_MARGIN_INITIAL: 37, SYMBOL_TIME: 15, SYMBOL_SPREAD_FLOAT: 41, SYMBOL_FILLING_FOK: 1, SYMBOL_FILLING_IOC: 2, SYMBOL_SELECT: 0, SYMBOL_TRADE_MODE_FULL: 4, SYMBOL_BIDHIGH: 2, SYMBOL_ASKLOW: 6,
  ACCOUNT_BALANCE: 37, ACCOUNT_EQUITY: 40, ACCOUNT_PROFIT: 39, ACCOUNT_MARGIN: 41, ACCOUNT_MARGIN_FREE: 42, ACCOUNT_FREEMARGIN: 42, ACCOUNT_MARGIN_LEVEL: 43, ACCOUNT_LEVERAGE: 35, ACCOUNT_LOGIN: 0, ACCOUNT_TRADE_ALLOWED: 33, ACCOUNT_TRADE_EXPERT: 34, ACCOUNT_MARGIN_MODE: 36, ACCOUNT_CURRENCY: 45, ACCOUNT_MARGIN_MODE_RETAIL_NETTING: 0, ACCOUNT_MARGIN_MODE_RETAIL_HEDGING: 2, ACCOUNT_LIMIT_ORDERS: 47, ACCOUNT_TRADE_MODE: 32,
  ...numbered(0, 'SERIES_BARS_COUNT SERIES_FIRSTDATE SERIES_LASTBAR_DATE'), SERIES_SYNCHRONIZED: 5, SEEK_SET: 0, VOLUME_TICK: 0, VOLUME_REAL: 1, STO_LOWHIGH: 0, STO_CLOSECLOSE: 1, MODE_CLOSE: 3, MODE_OPEN: 0, MODE_LOW: 1, MODE_HIGH: 2, MODE_VOLUME: 4, MODE_TIME: 5, MODE_ASCEND: 1, MODE_DESCEND: 2,
};
const OF4: Record<string, number> = {
  ...numbered(0, 'PRICE_CLOSE PRICE_OPEN PRICE_HIGH PRICE_LOW PRICE_MEDIAN PRICE_TYPICAL PRICE_WEIGHTED'), ...numbered(0, 'OP_BUY OP_SELL OP_BUYLIMIT OP_SELLLIMIT OP_BUYSTOP OP_SELLSTOP'), SELECT_BY_POS: 0, SELECT_BY_TICKET: 1, MODE_TRADES: 0, MODE_HISTORY: 1, ...numbered(0, 'DRAW_LINE DRAW_SECTION DRAW_HISTOGRAM DRAW_ARROW DRAW_ZIGZAG'), DRAW_NONE: 12, MODE_PLUSDI: 1, MODE_MINUSDI: 2, MODE_TENKANSEN: 1, MODE_KIJUNSEN: 2, MODE_SENKOUSPANA: 3, MODE_SENKOUSPANB: 4, MODE_CHIKOUSPAN: 5, MODE_GATORJAW: 1, MODE_GATORTEETH: 2, MODE_GATORLIPS: 3,
  MODE_BID: 9, MODE_ASK: 10, MODE_POINT: 11, MODE_DIGITS: 12, MODE_SPREAD: 13, MODE_STOPLEVEL: 14, MODE_LOTSIZE: 15, MODE_TICKVALUE: 16, MODE_TICKSIZE: 17, MODE_MINLOT: 23, MODE_LOTSTEP: 24, MODE_MAXLOT: 25, MODE_FREEZELEVEL: 33, MODE_MARGINREQUIRED: 32, MODE_TRADEALLOWED: 22, OBJPROP_PRICE1: 1, ERR_NO_ERROR: 0,
};
const OF5: Record<string, number> = {
  ...numbered(1, 'PRICE_CLOSE PRICE_OPEN PRICE_HIGH PRICE_LOW PRICE_MEDIAN PRICE_TYPICAL PRICE_WEIGHTED'), ...numbered(0, 'DRAW_NONE DRAW_LINE DRAW_SECTION DRAW_HISTOGRAM DRAW_HISTOGRAM2 DRAW_ARROW DRAW_ZIGZAG DRAW_FILLING DRAW_BARS DRAW_CANDLES DRAW_COLOR_LINE DRAW_COLOR_SECTION DRAW_COLOR_HISTOGRAM DRAW_COLOR_HISTOGRAM2 DRAW_COLOR_ARROW DRAW_COLOR_ZIGZAG DRAW_COLOR_BARS DRAW_COLOR_CANDLES'), ...numbered(0, 'PLOT_ARROW PLOT_ARROW_SHIFT PLOT_DRAW_BEGIN PLOT_DRAW_TYPE PLOT_SHOW_DATA PLOT_SHIFT PLOT_LINE_STYLE PLOT_LINE_WIDTH PLOT_COLOR_INDEXES PLOT_LINE_COLOR PLOT_EMPTY_VALUE PLOT_LABEL'),
  ...numbered(0, 'TENKANSEN_LINE KIJUNSEN_LINE SENKOUSPANA_LINE SENKOUSPANB_LINE CHIKOUSPAN_LINE'), ...numbered(0, 'ORDER_TYPE_BUY ORDER_TYPE_SELL ORDER_TYPE_BUY_LIMIT ORDER_TYPE_SELL_LIMIT ORDER_TYPE_BUY_STOP ORDER_TYPE_SELL_STOP'), ...numbered(0, 'POSITION_TYPE_BUY POSITION_TYPE_SELL'), ...numbered(0, 'DEAL_TYPE_BUY DEAL_TYPE_SELL'), ...numbered(0, 'DEAL_ENTRY_IN DEAL_ENTRY_OUT'), ...numbered(1, 'TRADE_ACTION_DEAL'), TRADE_ACTION_PENDING: 5, TRADE_ACTION_SLTP: 6, TRADE_ACTION_MODIFY: 7, TRADE_ACTION_REMOVE: 8, TRADE_ACTION_CLOSE_BY: 10, ...numbered(0, 'ORDER_FILLING_FOK ORDER_FILLING_IOC ORDER_FILLING_RETURN'), ...numbered(0, 'ORDER_TIME_GTC ORDER_TIME_DAY ORDER_TIME_SPECIFIED'), TRADE_RETCODE_DONE: 10009, TRADE_RETCODE_PLACED: 10008, TRADE_RETCODE_REQUOTE: 10004, TRADE_RETCODE_REJECT: 10006, TRADE_RETCODE_INVALID_STOPS: 10016, TRADE_RETCODE_DONE_PARTIAL: 10010, LOG_LEVEL_NO: 0, LOG_LEVEL_ERRORS: 1, LOG_LEVEL_ALL: 2,
  POSITION_TICKET: 17, POSITION_TIME: 1, POSITION_TYPE: 2, POSITION_MAGIC: 12, POSITION_IDENTIFIER: 13, POSITION_VOLUME: 3, POSITION_PRICE_OPEN: 4, POSITION_SL: 6, POSITION_TP: 7, POSITION_PRICE_CURRENT: 5, POSITION_SWAP: 9, POSITION_PROFIT: 10, POSITION_SYMBOL: 0, POSITION_COMMENT: 11, POSITION_TIME_MSC: 14, POSITION_COMMISSION: 8, ORDER_TICKET: 22, ORDER_TYPE: 4, ORDER_MAGIC: 17, ORDER_PRICE_OPEN: 8, ORDER_SL: 12, ORDER_TP: 13, ORDER_SYMBOL: 0, ORDER_VOLUME_CURRENT: 7, ORDER_TIME_SETUP: 1, ORDER_COMMENT: 1, DEAL_PROFIT: 13, DEAL_MAGIC: 10, DEAL_ENTRY: 4, DEAL_SYMBOL: 0, DEAL_TYPE: 3, DEAL_TIME: 2, DEAL_VOLUME: 5, DEAL_PRICE: 6, DEAL_SWAP: 12, DEAL_COMMISSION: 11, DEAL_COMMENT: 1, DEAL_POSITION_ID: 15,
};
const NOTHING = new Set('Print PrintFormat Alert Comment PlaySound SendNotification SendMail SendFTP Sleep RefreshRates ChartRedraw ChartSetInteger ChartSetString ChartSetDouble ObjectCreate ObjectSet ObjectSetText ObjectSetInteger ObjectSetString ObjectSetDouble ObjectDelete ObjectsDeleteAll ObjectMove ObjectFind ObjectGet ObjectGetInteger ObjectGetDouble ObjectsTotal ObjectName ObjectGetString ObjectType ObjectGetValueByShift ObjectGetShiftByValue ResetLastError GetLastError _LastError EventSetTimer EventKillTimer EventSetMillisecondTimer ExpertRemove WindowRedraw WindowFind WindowsTotal ChartID ChartIndicatorAdd IndicatorRelease SetIndexDrawBegin SetLevelStyle IndicatorDigits IndicatorBuffers HideTestIndicators MathSrand TesterStatistics ChartGetInteger ChartGetDouble ChartWindowFind IsStopped_ GlobalVariableDel GlobalVariablesDeleteAll GlobalVariablesFlush GetTickCount GetTickCount64 GetMicrosecondCount EventChartCustom ChartIndicatorDelete ChartWindowsTotal MessageBox DebugBreak OrderCheck OrderCalcMargin HistorySelect HistorySelectByPosition SymbolSelect ChartTimePriceToXY ChartXYToTimePrice TerminalClose OrderPrint SetUserError'.split(' '));

interface Buffer { list: List; isCalc: boolean; isColor: boolean }
interface Look { label: string; type: number; color: string; colors: string[]; width: number; shift: number; arrow: number; empty: number | null }
export interface Ticket { id: number; magic: number; comment: string; type: number; lot: Lot | null; price: number; lots: number; sl: number; tp: number; openAt: number; closed?: { price: number; at: number; profit: number } }

export class Account {
  readonly open: Ticket[] = [];
  readonly history: Ticket[] = [];
  private last = 0;
  chosen: Ticket | null = null;
  constructor(readonly broker: Broker, private readonly p: Prices, readonly contract: number) {
    broker.isHedging = true;
    broker.pyramiding = Infinity;
    broker.onFill = lot => { const t = this.open.find(x => String(x.id) === lot.id); if (t) { t.lot = lot; t.type &= 1; t.price = lot.entry; t.openAt = lot.entryAt; } };
    broker.onExit = (lot, trade) => {
      const k = this.open.findIndex(x => x.lot === lot);
      if (k < 0) return;
      const t = this.open[k];
      const closed = { price: trade.exit, at: trade.exitAt, profit: (trade.isLong ? 1 : -1) * (trade.exit - trade.entry) * trade.size * contract };
      const gone = { ...t, lots: trade.size, closed };
      this.history.push(gone);
      if (lot.size > 0) t.lots = lot.size; else this.open.splice(k, 1);
      this.onClosed?.(gone);
    };
  }
  onClosed?: (t: Ticket) => void;
  get price() { return this.p.open[this.p.at]; }
  profit(t: Ticket) { return t.closed ? t.closed.profit : t.lot ? (t.lot.isLong ? 1 : -1) * (this.price - t.lot.entry) * t.lot.size * this.contract : 0; }
  get balance() { return 10_000 + this.broker.netProfit * this.contract; }
  get equity() { return this.balance + this.broker.openProfit(this.price) * this.contract; }
  /** 0 when the stops are on the wrong side, as the broker would refuse it */
  send(type: number, lots: number, price: number, sl: number, tp: number, magic: number, comment: string): number {
    const isLong = type % 2 === 0;
    const isMarket = type < 2;
    const from = isMarket ? this.price : price;
    if (!(lots > 0) || !(from > 0)) return 0;
    if ((sl > 0 && (isLong ? sl >= from : sl <= from)) || (tp > 0 && (isLong ? tp <= from : tp >= from))) return 0;
    const id = ++this.last;
    this.open.push({ id, magic, comment, type, lot: null, price: from, lots, sl, tp, openAt: this.p.at });
    const order = { id: String(id), isLong, size: lots, isEntry: true, sl: sl > 0 ? sl : undefined, tp: tp > 0 ? tp : undefined, givenAt: this.p.at };
    if (isMarket) { const list = isLong ? this.broker.asked.buy : this.broker.asked.sell; const at = Math.max(0, this.p.at - 1); if (list[list.length - 1] !== at) list.push(at); this.broker.openNow(order, from); }
    else if (type < 4) this.broker.order({ ...order, limit: price }); else this.broker.order({ ...order, stop: price });
    return id;
  }
  close(t: Ticket | null | undefined, lots = Infinity) { if (!t) return false; if (!t.lot) return this.remove(t); this.broker.closeNow(t.lot, this.price, Math.min(lots > 0 ? lots : Infinity, t.lot.size)); return true; }
  remove(t: Ticket | null | undefined) { if (!t || t.lot) return false; this.broker.cancel(String(t.id)); this.open.splice(this.open.indexOf(t), 1); return true; }
  modify(t: Ticket | null | undefined, sl: number, tp: number, price = 0) {
    if (!t) return false;
    const { lot } = t;
    if (lot && ((sl > 0 && (lot.isLong ? sl >= this.price : sl <= this.price)) || (tp > 0 && (lot.isLong ? tp <= this.price : tp >= this.price)))) return false;
    [t.sl, t.tp] = [sl, tp];
    if (lot) this.broker.protect(lot, sl > 0 ? sl : null, tp > 0 ? tp : null);
    else { if (price > 0) t.price = price; const order = { id: String(t.id), isLong: t.type % 2 === 0, size: t.lots, isEntry: true, sl: sl > 0 ? sl : undefined, tp: tp > 0 ? tp : undefined }; this.broker.order(t.type < 4 ? { ...order, limit: t.price } : { ...order, stop: t.price }); }
    return true;
  }
  get(id: number) { return this.open.find(t => t.id === id) ?? null; }
}

/** What MetaTrader's own MovingAverages.mqh gives, which many indicators include */
const AVERAGES = `
double SimpleMA(const int position, const int period, const double &price[]) { double result = 0.0; if (period > 0 && period <= position + 1) { for (int i = 0; i < period; i++) result += price[position - i]; result /= period; } return result; }
double ExponentialMA(const int position, const int period, const double prev_value, const double &price[]) { if (period <= 0) return 0.0; double pr = 2.0 / (period + 1.0); return price[position] * pr + prev_value * (1 - pr); }
double SmoothedMA(const int position, const int period, const double prev_value, const double &price[]) { double result = 0.0; if (period > 0 && period <= position + 1) { if (position == period - 1) { for (int i = 0; i < period; i++) result += price[position - i]; result /= period; } else result = (prev_value * (period - 1) + price[position]) / period; } return result; }
double LinearWeightedMA(const int position, const int period, const double &price[]) { double result = 0.0; if (period > 0 && period <= position + 1) { double sum = 0.0; int wsum = 0; for (int i = period; i > 0; i--) { wsum += i; sum += price[position - i + 1] * (period - i + 1); } result = sum / wsum; } return result; }
int SimpleMAOnBuffer(const int rates_total, const int prev_calculated, const int begin, const int period, const double &price[], double &buffer[]) { for (int i = 0; i < rates_total; i++) buffer[i] = i < begin + period - 1 ? 0.0 : SimpleMA(i, period, price); return rates_total; }
int LinearWeightedMAOnBuffer(const int rates_total, const int prev_calculated, const int begin, const int period, const double &price[], double &buffer[]) { for (int i = 0; i < rates_total; i++) buffer[i] = i < begin + period - 1 ? 0.0 : LinearWeightedMA(i, period, price); return rates_total; }
int ExponentialMAOnBuffer(const int rates_total, const int prev_calculated, const int begin, const int period, const double &price[], double &buffer[]) { for (int i = 0; i < rates_total; i++) buffer[i] = i < begin ? 0.0 : i == begin ? price[i] : ExponentialMA(i, period, buffer[i - 1], price); return rates_total; }
int SmoothedMAOnBuffer(const int rates_total, const int prev_calculated, const int begin, const int period, const double &price[], double &buffer[]) { for (int i = 0; i < rates_total; i++) { if (i < begin + period - 1) buffer[i] = 0.0; else if (i == begin + period - 1) buffer[i] = SimpleMA(i, period, price); else buffer[i] = (buffer[i - 1] * (period - 1) + price[i]) / period; } return rates_total; }
`;

export const runMql = (input: RunInput, isFive: boolean): CodeResult => {
  const language = isFive ? 'MQL5' : 'MQL4';
  const isOwn = /#include\s*<MovingAverages\.mqh>/i.test(input.text);
  const parser = new CParser(isOwn ? `${input.text}\n${AVERAGES}` : input.text, false, language);
  const program = parser.program();
  const { properties } = program;
  const has = (n: string) => program.funcs.some(f => f.name === n && f.body.t !== 'none');
  const other = program.uses.filter(u => !/^(?:Trade\\|Trade\/|Indicators|Arrays|stdlib|stderror|WinUser|MovingAverages|Object\.mqh|Math|Expert)/i.test(u));
  if (other.length > 0) throw unsupported(`This uses another file, ${other[0]}. Paste what is in it above the code, and take out the #include line.`);
  const isIndicator = has('OnCalculate') || (has('start') && ([...properties.keys()].some(k => k.startsWith('indicator_')) || /SetIndexBuffer/.test(input.text)));
  if (!isIndicator && !has('OnTick') && !has('start')) throw unsupported(has('OnStart') ? 'This is a script that runs once. The app runs indicators and expert advisors.' : 'I can’t find where this starts. An indicator has OnCalculate( ) or start( ), and an expert advisor has OnTick( ).');

  const { candles, env } = input;
  const p = pricesOf(candles);
  const count = candles.length;
  const point = 10 ** -env.digits;
  const contract = /forex/i.test(env.category) ? 100_000 : /XAU/.test(env.pair) ? 100 : /XAG/.test(env.pair) ? 5000 : 1;
  const symbol = env.pair.replace('/', '');
  const broker = new Broker(p);
  const account = new Account(broker, p, contract);
  const notes = new Set<string>();
  const buffers: Buffer[] = [];
  const looks: Look[] = [];
  const levels: { price: number; title: string; color: string }[] = [];
  const marks = new Map<string, CodeEvent>();
  let title = '';
  let longest = 0;
  const look = (k: number): Look => {
    // MetaTrader has room for 512 lines, and ignores a look for any other
    if (!(k >= 0 && k < 512)) return { label: '', type: 0, color: '', colors: [], width: 1, shift: 0, arrow: 0, empty: null };
    for (let n = looks.length; n <= k; n++) {
      const of = (what: string) => properties.get(`indicator_${what}${n + 1}`) ?? '';
      const words = of('color').split(/\s*,\s*(?!\d)/).map(colorWord).filter(Boolean);
      const type = of('type');
      looks.push({ label: of('label'), type: type ? consts[type] ?? 1 : isFive ? 1 : 0, color: words[0] ?? '', colors: words, width: Number(of('width')) || 1, shift: 0, arrow: 0, empty: null });
    }
    return looks[k];
  };
  const consts: Record<string, number> = Object.assign(Object.create(null), COMMON, isFive ? OF5 : OF4);

  // --- Candles ---------------------------------------------------------------

  const chart: Frame = { bars: p, of: [], starts: [] };
  const frames = new Map<number, Frame>([[env.seconds, chart]]);
  const frame = (period: unknown): { frame: Frame; seconds: number } => {
    const seconds = Number(period) > 0 ? Number(period) * 60 : env.seconds;
    if (seconds < env.seconds) throw unsupported('This asks for shorter candles than those on the chart. Pick a smaller timeframe to run it.');
    let made = frames.get(seconds);
    if (!made) { made = frameOf(candles, seconds); frames.set(seconds, made); longest = Math.max(longest, seconds); }
    return { frame: made, seconds };
  };
  const placeOf = (f: Frame) => (f === chart ? p.at : f.of[p.at]);
  /** The candle that has just opened, in a test of an expert advisor */
  const nowOf = (f: Frame): Candle | null => {
    if (isIndicator) return null;
    const open = p.open[p.at];
    if (f === chart) return { time: p.time[p.at], open, high: open, low: open, close: open, volume: 1 };
    const k = f.of[p.at];
    const from = f.starts[k];
    let [high, low, volume] = [open, open, 1];
    for (let i = from; i < p.at; i++) { high = Math.max(high, p.high[i]); low = Math.min(low, p.low[i]); volume += p.volume[i]; }
    return { time: f.bars.time[k], open: p.open[from], high, low, close: open, volume };
  };
  const appliedTo = (kind: number) => (b: Prices, i: number): number => { const k = isFive ? kind - 1 : kind; return k === 1 ? b.open[i] : k === 2 ? b.high[i] : k === 3 ? b.low[i] : k === 4 ? (b.high[i] + b.low[i]) / 2 : k === 5 ? (b.high[i] + b.low[i] + b.close[i]) / 3 : k === 6 ? (b.high[i] + b.low[i] + 2 * b.close[i]) / 4 : b.close[i]; };
  const sameMarket = (s: unknown) => { const t = String(s ?? ''); if (t && t !== '0' && t.replace(/[^A-Z0-9]/gi, '').toUpperCase() !== symbol.toUpperCase()) throw unsupported(`This asks for the prices of another market (${t}). The app can only give it the one on the chart.`); };
  const bar = (what: 'open' | 'high' | 'low' | 'close' | 'volume' | 'time', period: unknown, shift: number): number => {
    const { frame: f } = frame(period);
    const at = placeOf(f) - Math.trunc(shift);
    if (shift < 0 || at < 0) return 0;
    const now = shift === 0 ? nowOf(f) : null;
    return now ? now[what] : f.bars[what][at] ?? 0;
  };

  // --- Indicators ------------------------------------------------------------

  interface Held { name: string; settings: number[]; frame: Frame; price: (b: Prices, i: number) => number; from: Held | null; study: Study; offsets: number[]; isSign: boolean; line: number }
  const studies = new Map<string, Held>();
  const handles: Held[] = [];
  const study = (name: string, period: unknown, settings: number[], applied = isFive ? 1 : 0, offsets: number[] = [], isSign = false): Held => {
    const { frame: f, seconds } = frame(period);
    const from = isFive && applied >= 10 ? handles[applied - 10] ?? null : null;
    const key = [name, seconds, applied, offsets, ...settings].join('|');
    let made = studies.get(key);
    if (!made) {
      if (settings.some(x => !Number.isFinite(x))) throw new CodeError(`${name.toUpperCase()} got a setting that is not a number.`, 'failed');
      if (name !== 'bands' && name !== 'envelopes' && name !== 'sar' && name !== 'price' && settings[0] !== undefined && !(settings[0] >= 1)) throw new CodeError(`The length of ${name.toUpperCase()} must be at least 1.`, 'failed');
      const price = appliedTo(applied);
      made = { name, settings, frame: f, price, from, study: new Study(name, settings, f.bars, from ? i => from.study.at(i, 0) : i => price(f.bars, i), reachOf(settings)), offsets, isSign, line: 0 };
      studies.set(key, made);
    }
    return made;
  };
  const read = (h: Held, line: number, shift: number): number => {
    const at = placeOf(h.frame) - Math.trunc(shift) - (h.offsets[line] ?? h.offsets[0] ?? 0);
    if (shift < 0 || at < 0) return NaN;
    if (h.name === 'ichimoku' && line === 4) { const later = at + h.settings[1]; return later <= placeOf(h.frame) - (isIndicator ? 0 : 1) ? h.frame.bars.close[later] : NaN; }
    const now = at === placeOf(h.frame) ? nowOf(h.frame) : null;
    if (!now) return h.study.at(at, line);
    return h.study.forming(at, now, h.from ? (b, i) => (i === b.close.length - 1 ? read(h.from!, 0, 0) : h.from!.study.at(at - (b.close.length - 1 - i), 0)) : h.price, line);
  };
  const out = (v: number, isZero = true) => (v !== v ? (isZero ? 0 : EMPTY) : v);
  const n = Number;
  /** name: what its settings are, in the order that MetaTrader gives them after the market and the timeframe */
  const builtin: Record<string, (a: any[]) => Held> = {
    iMA: ([s, t, len, shift, method, price]) => (sameMarket(s), study('ma', t, [n(len), n(method ?? 0)], n(price ?? (isFive ? 1 : 0)), [n(shift ?? 0)])),
    iRSI: ([s, t, len, price]) => (sameMarket(s), study('rsi', t, [n(len)], n(price ?? (isFive ? 1 : 0)))),
    iATR: ([s, t, len]) => (sameMarket(s), study('atr', t, [n(len)])),
    iCCI: ([s, t, len, price]) => (sameMarket(s), study('cci', t, [n(len)], n(price ?? (isFive ? 6 : 5)))),
    iMACD: ([s, t, a, b, c, price]) => (sameMarket(s), study('macd', t, [n(a), n(b), n(c), 0], n(price ?? (isFive ? 1 : 0)))),
    iStochastic: ([s, t, k, d, slow, method, field]) => (sameMarket(s), study('stoch', t, [n(k), n(d), n(slow), n(method ?? 0), n(field ?? 0)])),
    iBands: ([s, t, len, a, b, price]) => (sameMarket(s), isFive ? study('bands', t, [n(len), n(b)], n(price), [n(a)]) : study('bands', t, [n(len), n(a)], n(price ?? 0), [n(b)])),
    iADX: ([s, t, len]) => (sameMarket(s), study('adx', t, [n(len), 1])), iADXWilder: ([s, t, len]) => (sameMarket(s), study('adx', t, [n(len), 2])),
    iMomentum: ([s, t, len, price]) => (sameMarket(s), study('momentum', t, [n(len)], n(price ?? (isFive ? 1 : 0)))),
    iWPR: ([s, t, len]) => (sameMarket(s), study('wpr', t, [n(len)])), iSAR: ([s, t, step, most]) => (sameMarket(s), study('sar', t, [n(step), n(most)])),
    iStdDev: ([s, t, len, shift, method, price]) => (sameMarket(s), study('stddev', t, [n(len), n(method ?? 0)], n(price ?? (isFive ? 1 : 0)), [n(shift ?? 0)])),
    iOBV: ([s, t]) => (sameMarket(s), study('obv', t, [])), iAD: ([s, t]) => (sameMarket(s), study('ad', t, [])), iMFI: ([s, t, len]) => (sameMarket(s), study('mfi', t, [n(len)])), iVolumes: ([s, t]) => (sameMarket(s), study('volume', t, [])),
    iAO: ([s, t]) => (sameMarket(s), study('ao', t, [])), iAC: ([s, t]) => (sameMarket(s), study('ac', t, [])), iDeMarker: ([s, t, len]) => (sameMarket(s), study('demarker', t, [n(len)])),
    iForce: ([s, t, len, method]) => (sameMarket(s), study('force', t, [n(len), n(method ?? 0)])), iIchimoku: ([s, t, a, b, c]) => (sameMarket(s), study('ichimoku', t, [n(a), n(b), n(c)])),
    iFractals: ([s, t]) => (sameMarket(s), study('fractals', t, [], undefined, [-2, -2])), iBullsPower: ([s, t, len]) => (sameMarket(s), study('bulls', t, [n(len)])), iBearsPower: ([s, t, len]) => (sameMarket(s), study('bears', t, [n(len)])),
    iEnvelopes: ([s, t, len, a, b, price, dev]) => (sameMarket(s), isFive ? study('envelopes', t, [n(len), n(b), n(dev)], n(price), [n(a)]) : study('envelopes', t, [n(len), n(a), n(dev)], n(price ?? 0), [n(b)])),
    iDEMA: ([s, t, len, shift, price]) => (sameMarket(s), study('ma', t, [n(len), 6], n(price ?? 1), [n(shift ?? 0)])), iTEMA: ([s, t, len, shift, price]) => (sameMarket(s), study('ma', t, [n(len), 7], n(price ?? 1), [n(shift ?? 0)])),
    iTriX: ([s, t, len, price]) => (sameMarket(s), study('trix', t, [n(len)], n(price ?? 1))), iAMA: ([s, t, len, fast, slow, shift, price]) => (sameMarket(s), study('kama', t, [n(len), n(fast), n(slow)], n(price ?? 1), [n(shift ?? 0)])),
  };
  /** How many settings come before the line and the shift in MQL4 */
  const SETTINGS: Record<string, [number, boolean]> = { iMA: [6, false], iRSI: [4, false], iATR: [3, false], iCCI: [4, false], iMACD: [6, true], iStochastic: [7, true], iBands: [6, true], iADX: [4, true], iMomentum: [4, false], iWPR: [3, false], iSAR: [4, false], iStdDev: [6, false], iOBV: [3, false], iAD: [2, false], iMFI: [3, false], iAO: [2, false], iAC: [2, false], iDeMarker: [3, false], iForce: [5, false], iIchimoku: [5, true], iFractals: [2, true], iBullsPower: [4, false], iBearsPower: [4, false], iEnvelopes: [7, true] };
  const alligator = (a: any[], line: number, shift: number): number => { const k = Math.max(0, line); return read(study('ma', a[1], [n(a[2 + k * 2]), n(a[8])], n(a[9]), [n(a[3 + k * 2])]), 0, shift); };

  // Indicators of a list that the code filled itself
  const ofList = new Map<List, Map<string, { version: number; lines: number[][] }>>();
  const onArray = (list: List, name: string, settings: number[], line: number, shift: number): number => {
    const kept = ofList.get(list) ?? new Map<string, { version: number; lines: number[][] }>();
    ofList.set(list, kept);
    const key = `${name}|${settings.join()}`;
    let made = kept.get(key);
    const { length } = list.data;
    if (!made || made.version !== list.version) {
      const values = (list.isSeries ? list.data : [...list.data].reverse()).map(v => (v === EMPTY ? NaN : v));
      const bars: Prices = { open: values, high: values, low: values, close: values, volume: values.map(() => 1), time: values, at: 0 };
      const s = new Study(name, settings, bars, i => values[i]);
      s.at(length - 1);
      made = { version: list.version, lines: s.lines };
      kept.set(key, made);
    }
    return out(made.lines[line]?.[length - 1 - Math.trunc(shift)] ?? NaN);
  };

  // --- What the code can call ------------------------------------------------

  const names = new Map<string, HostName>();
  const constant = (name: string, v: any, type = 'int') => names.set(name, { type, get: () => v });
  Object.entries(consts).forEach(([name, v]) => constant(name, v, /VALUE$|^DBL|^FLT|^M_|^NaN/.test(name) ? 'double' : 'int'));
  Object.entries(WEB).forEach(([w, hex]) => { const v = colorInt(hex); [w, `clr${w}`].forEach(x => colors.set(x, v)); });
  const live = (name: string, type: string, get: () => any) => names.set(name, { type, get });
  live('Bid', 'double', () => bar('close', 0, 0)); live('Ask', 'double', () => bar('close', 0, 0));
  ['Point', '_Point'].forEach(x => constant(x, point, 'double')); ['Digits', '_Digits'].forEach(x => constant(x, env.digits)); ['_Symbol'].forEach(x => constant(x, symbol, 'string')); constant('_Period', env.seconds / 60); constant('_LastError', 0);
  live('Bars', 'int', () => p.at + 1);
  const seriesOf = (what: 'open' | 'high' | 'low' | 'close' | 'volume' | 'time') => { const t = new Thing(what); t.at = i => { const v = bar(what, 0, n(i)); return v; }; return t; };
  ([['Open', 'open'], ['High', 'high'], ['Low', 'low'], ['Close', 'close'], ['Volume', 'volume'], ['Time', 'time']] as const).forEach(([name, what]) => { const t = seriesOf(what); if (!isFive) names.set(name, { type: what === 'time' || what === 'volume' ? 'datetime' : 'double', dims: 1, get: () => t }); });

  const funcs = new Map<string, HostFunc>();
  const def = (list: string, type: string, run: (...a: any[]) => any, refs?: number[]) => list.split(' ').forEach(x => funcs.set(x, { type, run, refs }));
  ([['abs', Math.abs], ['fabs', Math.abs], ['ceil', Math.ceil], ['floor', Math.floor], ['sqrt', Math.sqrt], ['exp', Math.exp], ['log', Math.log], ['log10', Math.log10], ['sin', Math.sin], ['cos', Math.cos], ['tan', Math.tan], ['arctan', Math.atan], ['arcsin', Math.asin], ['arccos', Math.acos], ['atan', Math.atan], ['asin', Math.asin], ['acos', Math.acos], ['pow', Math.pow], ['max', Math.max], ['min', Math.min], ['fmax', Math.max], ['fmin', Math.min], ['mod', (a: number, b: number) => a % b], ['fmod', (a: number, b: number) => a % b], ['tanh', Math.tanh], ['round', (x: number) => Math.sign(x) * Math.round(Math.abs(x))], ['rand', () => 16384]] as [string, (...a: number[]) => number][]).forEach(([name, run]) => {
    const type = ['abs', 'max', 'min', 'ceil', 'floor', 'round'].includes(name) ? 'double' : 'double';
    def(`${name} Math${name[0].toUpperCase()}${name.slice(1)}`, type, (...a) => run(...a.map(n)));
  });
  def('MathIsValidNumber', 'bool', x => Number.isFinite(x));
  def('NormalizeDouble', 'double', (v, d) => { const k = 10 ** Math.max(0, n(d)); return Math.round(n(v) * k + Math.sign(n(v)) * 1e-9) / k; });
  def('ArrayResize', 'int', (a: List, size) => { a.resize(n(size)); return a.data.length; });
  def('ArraySize', 'int', (a: any) => (a instanceof List ? a.data.length : p.at + 1)); def('ArrayRange', 'int', (a: List, k) => (n(k) === 0 ? a.data.length : a.data[0] instanceof List ? a.data[0].data.length : 0));
  def('ArraySetAsSeries', 'bool', (a: any, is) => { if (a instanceof List) { a.isSeries = Boolean(is); a.version++; } return true; }); def('ArrayGetAsSeries ArrayIsSeries', 'bool', (a: any) => (a instanceof List ? a.isSeries : true));
  def('ArrayInitialize', 'int', (a: List, v) => { const fill = (l: List) => { l.version++; l.data.forEach((x, k) => { if (x instanceof List) fill(x); else l.data[k] = v; }); }; fill(a); return a.data.length; });
  def('ArrayFill', 'void', (a: List, from, count_, v) => { for (let k = 0; k < n(count_); k++) { const at = a.place(n(from) + k); if (at >= 0 && at < a.data.length) a.data[at] = v; } a.version++; }); def('ArrayFree', 'void', (a: List) => a.resize(0));
  def('ArrayCopy', 'int', (to: List, from: any, a = 0, b = 0, count_ = 0) => { const size = from instanceof List ? from.data.length : p.at + 1; const k = Math.min(n(count_) > 0 ? n(count_) : size, size - n(b)); if (to.data.length < n(a) + k) to.resize(n(a) + k); for (let i = 0; i < k; i++) to.data[to.place(n(a) + i)] = from instanceof List ? from.data[from.place(n(b) + i)] : from.at(n(b) + i); to.version++; return k; });
  const extreme = (isMax: boolean) => (a: any, x = 0, y = 0) => { const size = a instanceof List ? a.data.length : p.at + 1; let [from, count_] = isFive ? [n(x), n(y) || size] : [n(y), n(x) || size]; count_ = count_ < 0 ? size : count_; let best = from; const get = (i: number) => (a instanceof List ? a.data[a.place(i)] : a.at(i)); for (let i = from; i < Math.min(size, from + count_); i++) if (isMax ? get(i) > get(best) : get(i) < get(best)) best = i; return best; };
  def('ArrayMaximum', 'int', extreme(true)); def('ArrayMinimum', 'int', extreme(false));
  def('ArraySort', 'bool', (a: List, _count, _start, dir) => { a.data.sort((x, y) => n(x) - n(y)); if (n(dir) === 2 || a.isSeries) a.data.reverse(); a.version++; return true; }); def('ArrayReverse', 'bool', (a: List) => { a.data.reverse(); a.version++; return true; });

  const said = (v: any) => textOf(v);
  def('DoubleToString DoubleToStr', 'string', (v, d = 8) => n(v).toFixed(Math.min(16, Math.max(0, n(d))))); def('IntegerToString', 'string', (v, w = 0, c = 32) => said(v).padStart(n(w), String.fromCharCode(n(c)))); def('StringToDouble StrToDouble', 'double', s => parseFloat(s) || 0); def('StringToInteger StrToInteger', 'int', s => parseInt(s, 10) || 0);
  def('StringLen', 'int', s => said(s).length); def('StringSubstr', 'string', (s, a, k = -1) => (n(k) <= 0 ? said(s).slice(n(a)) : said(s).slice(n(a), n(a) + n(k)))); def('StringFind', 'int', (s, t, a = 0) => said(s).indexOf(said(t), n(a))); def('StringConcatenate', 'string', (...a) => a.map(said).join('')); def('CharToString CharToStr ShortToString', 'string', c => String.fromCharCode(n(c))); def('StringGetChar StringGetCharacter', 'int', (s, k) => said(s).charCodeAt(n(k)) || 0);
  def('StringTrimLeft StringTrimRight', 'string', s => said(s).trim()); def('EnumToString', 'string', v => Object.keys(consts).find(k => consts[k] === v && /^PERIOD/.test(k)) ?? said(v)); def('ColorToString', 'string', v => hexOf(n(v)));
  def('StringToUpper StringToLower', 'bool', () => true); def('StringReplace', 'int', (r: Ref, a, b) => { r.set(said(r.get()).split(said(a)).join(said(b))); return 1; }, [0]); def('StringSplit', 'int', (s, c, to: List) => { const parts = said(s).split(String.fromCharCode(n(c))); to.resize(parts.length); parts.forEach((x, k) => { to.data[k] = x; }); return parts.length; });
  def('StringFormat', 'string', (format, ...a) => { let k = 0; return said(format).replace(/%[-+ 0]*\d*(?:\.(\d+))?(?:I64|l)?([dufgseGixX%])/g, (_, d, c) => (c === '%' ? '%' : c === 's' ? said(a[k++]) : /[dui]/.test(c) ? String(Math.trunc(n(a[k++]))) : n(a[k++]).toFixed(Number(d ?? 6)))); });

  const nowTime = () => p.time[p.at];
  const date = (t?: unknown) => new Date((t === undefined ? nowTime() : n(t)) * 1000);
  def('TimeCurrent TimeLocal TimeGMT TimeTradeServer', 'datetime', () => nowTime());
  def('TimeHour', 'int', t => date(t).getUTCHours()); def('TimeMinute', 'int', t => date(t).getUTCMinutes()); def('TimeDay', 'int', t => date(t).getUTCDate()); def('TimeDayOfWeek', 'int', t => date(t).getUTCDay()); def('TimeMonth', 'int', t => date(t).getUTCMonth() + 1); def('TimeYear', 'int', t => date(t).getUTCFullYear()); def('TimeSeconds', 'int', t => date(t).getUTCSeconds()); def('TimeDayOfYear DayOfYear', 'int', t => Math.floor((n(t ?? nowTime()) - Date.UTC(date(t).getUTCFullYear(), 0, 1) / 1000) / 86400) + 1);
  def('Hour', 'int', () => date().getUTCHours()); def('Minute', 'int', () => date().getUTCMinutes()); def('Day', 'int', () => date().getUTCDate()); def('DayOfWeek', 'int', () => date().getUTCDay()); def('Month', 'int', () => date().getUTCMonth() + 1); def('Year', 'int', () => date().getUTCFullYear()); def('Seconds', 'int', () => 0); def('TimeGMTOffset TimeDaylightSavings', 'int', () => 0);
  def('TimeToString TimeToStr', 'string', (t, mode = 3) => { const s = date(t).toISOString(); return [n(mode) & 1 ? s.slice(0, 10).replace(/-/g, '.') : '', n(mode) & 4 ? s.slice(11, 19) : n(mode) & 2 ? s.slice(11, 16) : ''].filter(Boolean).join(' '); });
  def('StringToTime StrToTime', 'datetime', s => { const m = /^(?:(\d{4})[.\-/](\d+)[.\-/](\d+))?\s*(?:(\d+):(\d+))?/.exec(said(s).trim()); const d = date(); return m ? Date.UTC(Number(m[1] ?? d.getUTCFullYear()), m[2] ? Number(m[2]) - 1 : d.getUTCMonth(), Number(m[3] ?? d.getUTCDate()), Number(m[4] ?? 0), Number(m[5] ?? 0)) / 1000 : 0; });
  def('TimeToStruct TimeCurrent', 'bool', (t, s: any) => { if (!(s instanceof Thing)) { if (t instanceof Thing) s = t; else return nowTime(); t = nowTime(); } const d = date(t); Object.entries({ year: d.getUTCFullYear(), mon: d.getUTCMonth() + 1, day: d.getUTCDate(), hour: d.getUTCHours(), min: d.getUTCMinutes(), sec: 0, day_of_week: d.getUTCDay(), day_of_year: 0 }).forEach(([k, v]) => s.set.get(k)?.(v)); return n(t); });
  def('StructToTime', 'datetime', (s: Thing) => { const g = (k: string) => n(s.get.get(k)!()); return Date.UTC(g('year'), g('mon') - 1, g('day'), g('hour'), g('min'), g('sec')) / 1000; });

  def('Symbol ChartSymbol', 'string', () => symbol); def('Period ChartPeriod', 'int', () => env.seconds / 60); def('PeriodSeconds', 'int', t => frame(t).seconds); def('Point', 'double', () => point); def('Digits', 'int', () => env.digits);
  def('IsTesting IsOptimization IsTradeAllowed IsConnected IsExpertEnabled', 'bool', () => true); def('IsStopped IsVisualMode IsDemo IsTradeContextBusy', 'bool', () => false); def('UninitializeReason', 'int', () => 0); def('MQLInfoInteger TerminalInfoInteger MQL5InfoInteger', 'int', k => (n(k) === 13 || n(k) === 14 ? 0 : 1)); def('MQLInfoString AccountCompany AccountName AccountServer TerminalName TerminalCompany WindowExpertName', 'string', () => 'Strategy'); def('IndicatorCounted', 'int', () => 0);
  def('iBars Bars', 'int', (_, t) => placeOf(frame(t).frame) + 1);
  ([['iOpen', 'open'], ['iHigh', 'high'], ['iLow', 'low'], ['iClose', 'close'], ['iVolume iTickVolume iRealVolume', 'volume'], ['iTime', 'time']] as const).forEach(([x, what]) => def(x, what === 'time' || what === 'volume' ? 'datetime' : 'double', (s, t, shift) => { sameMarket(s); return bar(what, t, n(shift)); }));
  const place = (isMax: boolean) => (s: any, t: any, type = isMax ? 2 : 1, count_ = 0, from = 0) => { sameMarket(s); const { frame: f } = frame(t); const what = (['open', 'low', 'high', 'close', 'volume', 'time'] as const)[n(type)] ?? 'close'; const all = placeOf(f) + 1; const last = n(count_) > 0 ? Math.min(all, n(from) + n(count_)) : all; let best = n(from); for (let k = n(from); k < last; k++) if (isMax ? bar(what, t, k) > bar(what, t, best) : bar(what, t, k) < bar(what, t, best)) best = k; return best; };
  def('iHighest', 'int', place(true)); def('iLowest', 'int', place(false)); def('iBarShift', 'int', (_, t, time) => { const { frame: f } = frame(t); let k = placeOf(f); while (k > 0 && f.bars.time[k] > n(time)) k--; return placeOf(f) - k; });

  Object.entries(builtin).forEach(([name, make]) => {
    if (isFive) def(name, 'int', (...a) => { handles.push(make(a)); return handles.length + 9; });
    else { const [k, hasLine] = SETTINGS[name] ?? [0, false]; if (k) def(name, 'double', (...a) => { const at = name === 'iOBV' ? 3 : k; const line = hasLine ? n(a[at]) : 0; return out(read(make(a.slice(0, at)), name === 'iIchimoku' ? line - 1 : name === 'iFractals' ? line - 1 : name === 'iEnvelopes' ? line - 1 : line, n(a[hasLine ? at + 1 : at]))); }); }
  });
  if (isFive) def('iAlligator', 'int', () => { throw unsupported('iAlligator can’t be run yet. Use three smoothed averages (iMA) instead.'); });
  else { def('iAlligator', 'double', (...a) => out(alligator(a, n(a[10]) - 1, n(a[11])))); }
  def('iCustom', 'double', (...a) => { throw unsupported(`This uses another indicator, “${said(a[2])}”, through iCustom. The app can’t read that file, so put what it works out in this code.`); });
  def('iMAOnArray', 'double', (a, _t, len, shift, method, at) => onArray(a, 'ma', [n(len), n(method)], 0, n(at) + n(shift))); def('iRSIOnArray', 'double', (a, _t, len, at) => onArray(a, 'rsi', [n(len)], 0, n(at))); def('iStdDevOnArray', 'double', (a, _t, len, _s, _m, at) => onArray(a, 'stddev', [n(len)], 0, n(at))); def('iBandsOnArray', 'double', (a, _t, len, dev, _s, line, at) => onArray(a, 'bands', [n(len), n(dev)], n(line), n(at))); def('iCCIOnArray', 'double', (a, _t, len, at) => onArray(a, 'cci', [n(len)], 0, n(at))); def('iMomentumOnArray', 'double', (a, _t, len, at) => onArray(a, 'momentum', [n(len)], 0, n(at)));

  const copy = (to: List, get: (shift: number) => number, from: any, count_: any, total: number, f: Frame): number => {
    // By place, or by the time of the first and last candle
    let [first, k] = [n(from), n(count_)];
    if (first > 1e8) { const shiftOf = (t: number) => { let q = placeOf(f); while (q > 0 && f.bars.time[q] > t) q--; return placeOf(f) - q; }; const a = shiftOf(first); if (k > 1e8) { const b = shiftOf(k); [first, k] = [Math.min(a, b), Math.abs(a - b) + 1]; } else first = a; }
    k = Math.min(k, total - first);
    if (!(k > 0)) return -1;
    if (to.data.length !== k) to.resize(k);
    for (let i = 0; i < k; i++) to.data[i] = get(first + k - 1 - i);
    to.version++;
    return k;
  };
  def('CopyBuffer', 'int', (h, line, from, count_, to: List) => { const held = handles[n(h) - 10]; if (!held) return -1; return copy(to, shift => out(read(held, n(line), shift), !isIndicator), from, count_, placeOf(held.frame) + 1, held.frame); });
  def('BarsCalculated', 'int', h => { const held = handles[n(h) - 10]; return held ? placeOf(held.frame) + 1 : -1; });
  ([['CopyOpen', 'open'], ['CopyHigh', 'high'], ['CopyLow', 'low'], ['CopyClose', 'close'], ['CopyTime', 'time'], ['CopyTickVolume CopyRealVolume', 'volume']] as const).forEach(([x, what]) => def(x, 'int', (s, t, from, count_, to: List) => { sameMarket(s); const { frame: f } = frame(t); return copy(to, shift => bar(what, t, shift), from, count_, placeOf(f) + 1, f); }));
  const rate = (t: any, shift: number) => bag({ time: bar('time', t, shift), open: bar('open', t, shift), high: bar('high', t, shift), low: bar('low', t, shift), close: bar('close', t, shift), tick_volume: bar('volume', t, shift), real_volume: bar('volume', t, shift), spread: 0 }, 'MqlRates');
  def('CopyRates', 'int', (s, t, from, count_, to: List) => { sameMarket(s); const { frame: f } = frame(t); return copy(to, shift => rate(t, shift) as any, from, count_, placeOf(f) + 1, f); }); def('CopySpread', 'int', (_s, _t, _f, c, to: List) => { to.resize(n(c)); return n(c); });
  def('SeriesInfoInteger', 'int', (_s, t, what) => (n(what) === 2 ? bar('time', t, 0) : n(what) === 0 ? placeOf(frame(t).frame) + 1 : 1));

  def('SetIndexBuffer', 'bool', (k, list: List, type = 0) => {
    if (!(list instanceof List)) throw new CodeError('SetIndexBuffer needs a list.', 'wrong');
    list.isSeries = list.isSeries || !isFive;
    list.data = new Array(count).fill(n(type) === 2 ? 0 : EMPTY); list.version++;
    buffers[n(k)] = { list, isCalc: n(type) === 2, isColor: n(type) === 1 };
    return true;
  });
  def('SetIndexStyle', 'void', (k, type, _style, width, color) => { const x = look(n(k)); x.type = n(type); if (n(width) > 0) x.width = n(width); if (color !== undefined && n(color) >= 0) x.color = hexOf(n(color)); });
  def('SetIndexLabel', 'void', (k, v) => { look(n(k)).label = said(v); }); def('SetIndexArrow', 'void', (k, v) => { look(n(k)).arrow = n(v); }); def('SetIndexShift', 'void', (k, v) => { look(n(k)).shift = n(v); }); def('SetIndexEmptyValue', 'void', (k, v) => { look(n(k)).empty = n(v); });
  def('PlotIndexSetInteger', 'bool', (k, what, a, b) => { const x = look(n(k)); const v = n(a); if (n(what) === consts.PLOT_ARROW) x.arrow = v; if (n(what) === consts.PLOT_DRAW_TYPE) x.type = v; if (n(what) === consts.PLOT_SHIFT) x.shift = v; if (n(what) === consts.PLOT_LINE_WIDTH) x.width = v; if (n(what) === consts.PLOT_LINE_COLOR) { if (b === undefined) { x.color = hexOf(v); x.colors[0] = x.color; } else x.colors[v] = hexOf(n(b)); } return true; });
  def('PlotIndexSetDouble', 'bool', (k, _what, v) => { look(n(k)).empty = n(v); return true; }); def('PlotIndexSetString', 'bool', (k, _what, v) => { look(n(k)).label = said(v); return true; });
  def('IndicatorShortName', 'void', v => { title = said(v); }); def('IndicatorSetString', 'bool', (what, v) => { if (n(what) === 20) title = said(v); return true; });
  def('IndicatorSetInteger', 'bool', () => true); def('IndicatorSetDouble', 'bool', (what, k, v) => { if (n(what) === 12) levels[n(v === undefined ? 0 : k)] = { price: n(v ?? k), title: '', color: '#787B86' }; return true; }); def('SetLevelValue', 'void', (k, v) => { levels[n(k)] = { price: n(v), title: '', color: '#787B86' }; });

  const globals_ = new Map<string, number>();
  def('GlobalVariableSet', 'datetime', (k, v) => { globals_.set(said(k), n(v)); return nowTime(); }); def('GlobalVariableGet', 'double', k => globals_.get(said(k)) ?? 0); def('GlobalVariableCheck', 'bool', k => globals_.has(said(k)));

  const minLot = 0.01;
  const info = (k: number): number => ({ 1: bar('close', 0, 0), 4: bar('close', 0, 0), 7: bar('close', 0, 0), 2: bar('high', 1440, 0), 6: bar('low', 1440, 0), 16: point, 17: env.digits, 27: point, 26: point * contract, 53: point * contract, 54: point * contract, 28: contract, 34: minLot, 35: 1e6, 36: minLot, 30: 4, 50: 3, 15: nowTime() } as Record<number, number>)[k] ?? 0;
  const asked = (get: (k: number) => any) => (s: any, k: any, r?: Ref) => { sameMarket(s); const v = get(n(k)); if (r) { r.set(v); return true; } return v; };
  def('SymbolInfoDouble', 'double', asked(info), [2]); def('SymbolInfoInteger', 'int', asked(info), [2]); def('SymbolInfoString', 'string', (_s, k) => (n(k) === 22 ? env.pair.split('/')[0] : env.pair.split('/')[1] ?? 'USD')); def('SymbolInfoTick', 'bool', (s, t: Thing) => { sameMarket(s); ['bid', 'ask', 'last'].forEach(x => t.set.get(x)!(bar('close', 0, 0))); t.set.get('time')!(nowTime()); return true; });
  def('MarketInfo', 'double', (s, k) => { sameMarket(s); return ({ 1: bar('low', 1440, 0), 2: bar('high', 1440, 0), 9: bar('close', 0, 0), 10: bar('close', 0, 0), 11: point, 12: env.digits, 15: contract, 16: point * contract, 17: point, 22: 1, 23: minLot, 24: minLot, 25: 1e6 } as Record<number, number>)[n(k)] ?? 0; });
  const money = (k: number) => ({ 37: account.balance, 40: account.equity, 39: account.equity - account.balance, 42: account.equity, 35: 100, 33: 1, 34: 1, 36: 2, 43: 1e4 } as Record<number, number>)[k] ?? 0;
  def('AccountInfoDouble', 'double', k => money(n(k))); def('AccountInfoInteger', 'int', k => money(n(k))); def('AccountInfoString AccountCurrency', 'string', () => 'USD'); def('AccountBalance', 'double', () => account.balance); def('AccountEquity AccountFreeMargin', 'double', () => account.equity); def('AccountFreeMarginCheck', 'double', () => account.equity); def('AccountProfit', 'double', () => account.equity - account.balance); def('AccountMargin AccountCredit', 'double', () => 0); def('AccountLeverage', 'int', () => 100); def('AccountNumber', 'int', () => 0);

  // Orders of MQL4
  const one = () => { if (!account.chosen) throw new CodeError('This reads an order before one is picked with OrderSelect.', 'failed'); return account.chosen; };
  def('OrderSend', isFive ? 'bool' : 'int', isFive ? (q: Thing, r: Thing) => request(q, r) : (s, type, lots, price, _slip, sl = 0, tp = 0, comment = '', magic = 0) => { sameMarket(s); return account.send(n(type), n(lots), n(price), n(sl), n(tp), n(magic), said(comment)) || -1; }); def('OrderSendAsync', 'bool', (q: Thing, r: Thing) => request(q, r));
  def('OrdersTotal', 'int', () => (isFive ? account.open.filter(t => !t.lot) : account.open).length); def('OrdersHistoryTotal HistoryDealsTotal HistoryOrdersTotal', 'int', () => account.history.length);
  def('OrderSelect', 'bool', (k, by = 0, pool = 0) => { if (isFive) { account.chosen = account.get(n(k)); return Boolean(account.chosen); } const list = n(pool) === 1 ? account.history : account.open; const t = n(by) === 1 ? account.get(n(k)) ?? account.history.find(x => x.id === n(k)) : list[n(k)]; account.chosen = t ?? null; return Boolean(t); });
  def('OrderTicket', 'int', () => one().id); def('OrderType', 'int', () => one().type); def('OrderLots', 'double', () => one().lots); def('OrderOpenPrice', 'double', () => one().price); def('OrderStopLoss', 'double', () => one().sl); def('OrderTakeProfit', 'double', () => one().tp); def('OrderMagicNumber', 'int', () => one().magic); def('OrderSymbol', 'string', () => symbol); def('OrderComment', 'string', () => one().comment); def('OrderProfit', 'double', () => account.profit(one())); def('OrderOpenTime', 'datetime', () => p.time[one().openAt]); def('OrderCloseTime', 'datetime', () => { const c = one().closed; return c ? p.time[c.at] : 0; }); def('OrderClosePrice', 'double', () => one().closed?.price ?? account.price); def('OrderSwap OrderCommission', 'double', () => 0); def('OrderExpiration', 'datetime', () => 0);
  def('OrderClose', 'bool', (id, lots) => account.close(account.get(n(id)), n(lots))); def('OrderDelete', 'bool', id => account.remove(account.get(n(id)))); def('OrderModify', 'bool', (id, price, sl, tp) => account.modify(account.get(n(id)), n(sl), n(tp), n(price))); def('OrderCloseBy', 'bool', () => false);

  // Positions of MQL5
  const open = () => account.open.filter(t => t.lot);
  const choose = (t: Ticket | undefined | null) => { if (t) account.chosen = t; return t ?? null; };
  const ofPosition = (k: number): any => { const t = one(); return ({ 17: t.id, 13: t.id, 1: p.time[t.openAt], 14: p.time[t.openAt] * 1000, 2: t.type, 12: t.magic, 3: t.lot?.size ?? t.lots, 4: t.price, 6: t.sl, 7: t.tp, 5: account.price, 10: account.profit(t) } as Record<number, number>)[k] ?? 0; };
  def('PositionsTotal', 'int', () => open().length); def('PositionGetTicket', 'int', k => choose(open()[n(k)])?.id ?? 0); def('PositionGetSymbol', 'string', k => (choose(open()[n(k)]) ? symbol : '')); def('PositionSelect', 'bool', s => { sameMarket(s); return Boolean(choose(open()[0])); }); def('PositionSelectByTicket', 'bool', k => Boolean(choose(open().find(t => t.id === n(k)))));
  def('PositionGetInteger', 'int', (k, r?: Ref) => { const v = ofPosition(n(k)); r?.set(v); return r ? true : v; }, [1]); def('PositionGetDouble', 'double', (k, r?: Ref) => { const v = ofPosition(n(k)); r?.set(v); return r ? true : v; }, [1]); def('PositionGetString', 'string', k => (n(k) === 0 ? symbol : one().comment));
  def('OrderGetTicket', 'int', k => choose(account.open.filter(t => !t.lot)[n(k)])?.id ?? 0); def('OrderGetInteger', 'int', k => { const t = one(); return ({ 22: t.id, 4: t.type, 17: t.magic, 1: p.time[t.openAt] } as Record<number, number>)[n(k)] ?? 0; }); def('OrderGetDouble', 'double', k => { const t = one(); return ({ 8: t.price, 12: t.sl, 13: t.tp, 7: t.lots } as Record<number, number>)[n(k)] ?? 0; }); def('OrderGetString', 'string', k => (n(k) === 0 ? symbol : one().comment));
  def('HistoryDealGetTicket', 'int', k => n(k) + 1); def('HistoryDealGetDouble', 'double', (id, k) => { const t = account.history[n(id) - 1]; return t ? ({ 13: t.closed!.profit, 5: t.lots, 6: t.closed!.price } as Record<number, number>)[n(k)] ?? 0 : 0; }); def('HistoryDealGetInteger', 'int', (id, k) => { const t = account.history[n(id) - 1]; return t ? ({ 10: t.magic, 4: 1, 3: 1 - (t.type & 1), 2: p.time[t.closed!.at], 15: t.id } as Record<number, number>)[n(k)] ?? 0 : 0; }); def('HistoryDealGetString', 'string', () => symbol);

  const request = (q: Thing, r: Thing): boolean => {
    const g = (k: string) => q.get.get(k)?.() ?? 0;
    const [action, type] = [n(g('action')), n(g('type'))];
    let isDone = false;
    if (action === 1) { const against = open().find(t => t.id === n(g('position'))); isDone = against ? account.close(against, n(g('volume'))) : account.send(type, n(g('volume')), account.price, n(g('sl')), n(g('tp')), n(g('magic')), said(g('comment'))) > 0; }
    else if (action === 5) isDone = account.send(type, n(g('volume')), n(g('price')), n(g('sl')), n(g('tp')), n(g('magic')), said(g('comment'))) > 0;
    else if (action === 6) isDone = account.modify(n(g('position')) ? account.get(n(g('position'))) : open()[0], n(g('sl')), n(g('tp')));
    else if (action === 8) isDone = account.remove(account.get(n(g('order'))));
    r.set.get('retcode')?.(isDone ? 10009 : 10016);
    return isDone;
  };

  /** A plain record, such as MqlTick */
  const bag = (first: Record<string, any>, kind: string): Thing => { const values: Record<string, any> = Object.assign(Object.create(null), first); const t = new Thing(kind); Object.keys(first).forEach(k => { t.get.set(k, () => values[k]); t.set.set(k, v => { values[k] = v; }); }); return t; };
  const zeros = (list: string) => Object.fromEntries(list.split(' ').map(k => [k, 0]));
  const trader = (): Thing => {
    let magic = 0;
    let isDone = false;
    const act = (v: boolean | number) => { isDone = Boolean(v); return isDone; };
    const t = new Thing('CTrade');
    const on = (list: string, run: (...a: any[]) => any) => list.split(' ').forEach(x => t.calls.set(x, run));
    const find = (x: any) => (typeof x === 'string' ? open().find(o => !magic || o.magic === magic) ?? open()[0] : account.get(n(x)));
    on('Buy', (lots, s = '', _price = 0, sl = 0, tp = 0, c = '') => (sameMarket(s), act(account.send(0, n(lots), account.price, n(sl), n(tp), magic, said(c))))); on('Sell', (lots, s = '', _price = 0, sl = 0, tp = 0, c = '') => (sameMarket(s), act(account.send(1, n(lots), account.price, n(sl), n(tp), magic, said(c)))));
    on('PositionOpen', (s, type, lots, _price, sl = 0, tp = 0, c = '') => (sameMarket(s), act(account.send(n(type), n(lots), account.price, n(sl), n(tp), magic, said(c)))));
    ([['BuyLimit', 2], ['SellLimit', 3], ['BuyStop', 4], ['SellStop', 5]] as const).forEach(([x, type]) => on(x, (lots, price, s = '', sl = 0, tp = 0, _time = 0, _until = 0, c = '') => (sameMarket(s), act(account.send(type, n(lots), n(price), n(sl), n(tp), magic, said(c))))));
    on('PositionClose', x => act(account.close(find(x)))); on('PositionClosePartial', (x, lots) => act(account.close(find(x), n(lots)))); on('PositionModify', (x, sl, tp) => act(account.modify(find(x), n(sl), n(tp)))); on('OrderDelete', x => act(account.remove(account.get(n(x))))); on('OrderModify', (x, price, sl, tp) => act(account.modify(account.get(n(x)), n(sl), n(tp), n(price))));
    on('SetExpertMagicNumber', v => { magic = n(v); }); on('SetDeviationInPoints SetTypeFilling SetTypeFillingBySymbol SetAsyncMode SetMarginMode LogLevel PrintResult PrintRequest', () => true); on('ResultRetcode', () => (isDone ? 10009 : 10016)); on('ResultRetcodeDescription ResultComment', () => (isDone ? 'done' : 'refused')); on('ResultOrder ResultDeal', () => account.open[account.open.length - 1]?.id ?? 0); on('ResultPrice', () => account.price);
    return t;
  };
  const positionInfo = (): Thing => new Thing('CPositionInfo', {}, { SelectByIndex: k => Boolean(choose(open()[n(k)])), Select: () => Boolean(choose(open()[0])), SelectByTicket: k => Boolean(choose(account.get(n(k)))), SelectByMagic: (_s, m) => Boolean(choose(open().find(t => t.magic === n(m)))), Ticket: () => one().id, Identifier: () => one().id, Magic: () => one().magic, Symbol: () => symbol, PositionType: () => one().type, Type: () => one().type, Volume: () => one().lot?.size ?? 0, PriceOpen: () => one().price, PriceCurrent: () => account.price, StopLoss: () => one().sl, TakeProfit: () => one().tp, Profit: () => account.profit(one()), Time: () => p.time[one().openAt], Comment: () => one().comment, Swap: () => 0, Commission: () => 0 });
  const symbolInfo = (): Thing => { const d = (k: number) => () => info(k); return new Thing('CSymbolInfo', {}, { Name: () => symbol, Refresh: () => true, RefreshRates: () => true, Bid: d(1), Ask: d(4), Last: d(7), Point: d(16), Digits: d(17), Spread: () => 0, StopsLevel: () => 0, FreezeLevel: () => 0, LotsMin: d(34), LotsMax: d(35), LotsStep: d(36), TickValue: d(26), TickSize: d(27), ContractSize: d(28), NormalizePrice: v => n(n(v).toFixed(env.digits)), Select: () => true }); };
  const make = (type: Type): any => {
    switch (type.name) {
      case 'CTrade': return trader();
      case 'CPositionInfo': return positionInfo();
      case 'CSymbolInfo': return symbolInfo();
      case 'CAccountInfo': return new Thing('CAccountInfo', {}, { Balance: () => account.balance, Equity: () => account.equity, FreeMargin: () => account.equity, Profit: () => account.equity - account.balance, Leverage: () => 100, MaxLotCheck: () => 1e6, FreeMarginCheck: () => account.equity });
      case 'COrderInfo': return new Thing('COrderInfo', {}, { SelectByIndex: k => Boolean(choose(account.open.filter(t => !t.lot)[n(k)])), Ticket: () => one().id, Magic: () => one().magic, Symbol: () => symbol, OrderType: () => one().type, Type: () => one().type, PriceOpen: () => one().price });
      case 'MqlTick': return bag(zeros('time bid ask last volume time_msc flags volume_real'), type.name);
      case 'MqlRates': return bag(zeros('time open high low close tick_volume spread real_volume'), type.name);
      case 'MqlDateTime': return bag(zeros('year mon day hour min sec day_of_week day_of_year'), type.name);
      case 'MqlTradeRequest': return bag({ ...zeros('action magic order volume price stoplimit sl tp deviation type type_filling type_time expiration position position_by'), symbol: '', comment: '' }, type.name);
      case 'MqlTradeResult': return bag({ ...zeros('retcode deal order volume price bid ask request_id retcode_external'), comment: '' }, type.name);
      case 'MqlTradeCheckResult': return bag({ ...zeros('retcode balance equity profit margin margin_free margin_level'), comment: '' }, type.name);
      default: if (/^C[A-Z]/.test(type.name)) throw unsupported(`I don’t know the class “${type.name}”.`); return undefined;
    }
  };
  def('ZeroMemory', 'void', (x: any) => { if (x instanceof Thing) x.set.forEach((set, k) => set(['symbol', 'comment'].includes(k) ? '' : 0)); });
  def('CheckPointer', 'int', x => (x ? 1 : 0)); def('GetPointer', 'any', x => x);

  // Signals that are drawn as objects
  def('ObjectCreate', 'bool', (...a) => {
    const at = a.findIndex(x => typeof x === 'string');
    const kind = objects.get(n(a[at + 1]));
    const time = n(a[at + 3]);
    if (kind) { let k = p.at; while (k > 0 && p.time[k] > time) k--; const name = kind > 0 ? 'Buy arrow' : 'Sell arrow'; const e = marks.get(name) ?? { id: '', title: name, side: kind > 0 ? 'buy' as const : 'sell' as const, at: [] }; if (!e.at.includes(k)) e.at.push(k); marks.set(name, e); } else notes.add('Things that the code draws as objects, such as labels and boxes, are left out.');
    return true;
  });
  const host: Host = {
    language, isSharp: false, beyond: isFive ? undefined : 0,
    name: x => names.get(x) ?? (colors.has(x.toLowerCase()) ? { type: 'color', get: () => colors.get(x.toLowerCase()) } : OBJECT.test(x) ? { type: 'int', get: () => objectNumber(x) } : undefined),
    func: x => funcs.get(x) ?? (NOTHING.has(x) ? { type: 'int', run: () => 0 } : undefined),
    fixed: () => undefined, fixedFunc: () => undefined, make,
  };

  // --- Running it -------------------------------------------------------------

  const machine = new Machine(program, host);
  const inputs: CodeInput[] = [];
  p.at = isIndicator ? count - 1 : 0;
  machine.start((field, value) => {
    if (!field.isInput || ['string'].includes(field.type.name) && /^[-=_*\s]*$/.test(textOf(value))) return value;
    const { name, type } = field;
    const options = program.enums.find(x => x.name === type.name)?.items.map(x => x.comment || x.name) ?? OPTIONS[type.name]?.map(x => x.replace(/^[A-Z]+_/, ''));
    const values = program.enums.find(x => x.name === type.name) ? [...machine.enumOf(type.name)!.values()] : OPTIONS[type.name]?.map(x => consts[x]);
    const kind: CodeInput['kind'] = options ? 'choice' : type.name === 'bool' ? 'bool' : type.name === 'string' ? 'text' : type.name === 'color' ? 'color' : type.name === 'double' || type.name === 'float' ? 'float' : 'int';
    const shown = (v: any): InputValue => (kind === 'choice' ? options![Math.max(0, values!.indexOf(v))] : kind === 'color' ? hexOf(n(v)) : v);
    const given = input.inputs[name];
    const made = given === undefined ? value : kind === 'choice' ? values![Math.max(0, options!.indexOf(String(given)))] : kind === 'color' ? colorInt(String(given).replace('#', '')) : kind === 'int' ? Math.trunc(n(given)) : given;
    inputs.push({ id: name, title: field.comment || name.replace(/^(?:Inp|Ext|_)+(?=[A-Z])/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim() || name, kind, value: shown(made), options });
    return made;
  });
  const isStart = (name: string) => program.funcs.find(f => f.name === name && f.body.t !== 'none');
  for (let k = 0; k < Number(properties.get('indicator_buffers') ?? 0); k++) look(Math.min(k, 63));
  const began = machine.call(isStart('OnInit') ? 'OnInit' : 'init', []);
  if (typeof began === 'number' && began !== 0 && isStart('OnInit')) throw new CodeError('The code stops itself when it starts (OnInit does not give INIT_SUCCEEDED). Check its settings.', 'failed');

  if (isIndicator) {
    const list = (values: number[], type = 'double') => { const l = new List([...values], 0, type); l.isSeries = !isFive; return l; };
    const calc = isStart('OnCalculate');
    if (calc) machine.call('OnCalculate', calc.params.length <= 4 ? [count, 0, 0, list(p.close)] : [count, 0, list(p.time, 'datetime'), list(p.open), list(p.high), list(p.low), list(p.close), list(p.volume, 'long'), list(p.volume, 'long'), list(p.volume.map(() => 0), 'int')]);
    else machine.call('start', []);
  } else {
    const tick = isStart('OnTick') ? 'OnTick' : 'start';
    notes.add('It gets one look at the open of each candle, as in MetaTrader’s “Open prices only” test.');
    for (let i = 0; i < count; i++) { p.at = i; machine.budget.step(); machine.call(tick, []); broker.during(); }
    broker.finish();
  }

  const events: CodeEvent[] = [];
  const lines: CodeLine[] = [];
  const isOnPrice = !isIndicator || properties.has('indicator_chart_window') || !properties.has('indicator_separate_window');
  const plots = isIndicator ? plotted(buffers, looks, isFive, look, Number(properties.get(isFive ? 'indicator_plots' : 'indicator_buffers') ?? 0)) : [];
  plots.forEach(({ look: l, list, color, second }, k) => {
    const physical = (x: List) => (x.isSeries === isFive && isFive ? x.data : x.data);
    const values = physical(list).map(v => (v === EMPTY || v === l.empty || Math.abs(v) > 1e300 || v === undefined ? NaN : v));
    const isArrow = l.type === (isFive ? OF5.DRAW_ARROW : OF4.DRAW_ARROW) || l.type === OF5.DRAW_COLOR_ARROW && isFive;
    const name = l.label || `Line ${k + 1}`;
    if (isArrow) {
      const at = values.flatMap((v, i) => (Number.isFinite(v) && v !== 0 ? [i] : []));
      const below = at.filter(i => values[i] <= p.low[i]).length;
      const side = sideOf(name) ?? ([233, 241, 225, 217, 228, 246].includes(l.arrow) ? 'buy' : [234, 242, 226, 218, 230, 248].includes(l.arrow) ? 'sell' : at.length === 0 || !isOnPrice ? null : below > at.length * 0.9 ? 'buy' : at.filter(i => values[i] >= p.high[i]).length > at.length * 0.9 ? 'sell' : null);
      events.push({ id: '', title: l.label || (side === 'buy' ? 'Buy arrow' : side === 'sell' ? 'Sell arrow' : name), side, at });
      return;
    }
    const isHidden = l.type === (isFive ? OF5.DRAW_NONE : OF4.DRAW_NONE);
    const isBars = isFive ? [3, 4, 12, 13].includes(l.type) : l.type === 2;
    lines.push({ id: `l${lines.length}`, title: name, color: l.color || ['#2196F3', '#F59E0B', '#A855F7', '#14B8A6'][k % 4], style: (isBars ? (isOnPrice ? 'line' : 'histogram') : 'line') as LineStyle, width: Math.min(4, l.width), onPrice: isOnPrice, isHidden, shift: l.shift, values, colors: color ? color.data.map(c => l.colors[n(c)] ?? null) : undefined });
    if (second) lines.push({ id: `l${lines.length}`, title: `${name} 2`, color: l.colors[1] ?? l.color ?? '#F59E0B', style: 'line', width: 1, onPrice: isOnPrice, isHidden, shift: l.shift, values: second.data.map(v => (v === EMPTY || v === l.empty ? NaN : v)) });
  });
  marks.forEach(m => events.push({ ...m, at: [...m.at].sort((a, b) => a - b) }));
  if (!isIndicator) {
    (['buy', 'sell'] as const).forEach(side => { if (broker.asked[side].length > 0) events.push({ id: '', title: side === 'buy' ? 'Buy' : 'Sell', side, at: broker.asked[side] }); });
  }
  for (let k = 1; k <= 8; k++) { const v = properties.get(`indicator_level${k}`); if (v && Number.isFinite(Number(v))) levels.push({ price: Number(v), title: '', color: '#787B86' }); }
  return {
    title: title || (properties.get('description') ?? '').slice(0, 60), isStrategy: !isIndicator, onPrice: isOnPrice, inputs, lines, levels: levels.filter(Boolean), fills: [],
    events: events.map((e, k) => ({ ...e, id: `e${k}` })), trades: broker.trades, drawn: {}, notes: [...notes], longest: longest || undefined,
  };
};

/** Which list goes with which line */
const plotted = (buffers: Buffer[], looks: Look[], isFive: boolean, look: (k: number) => Look, count: number): { look: Look; list: List; color?: List; second?: List }[] => {
  const shown = buffers.filter(b => b && !b.isCalc);
  if (!isFive) return buffers.flatMap((b, k) => (b ? [{ look: look(k), list: b.list }] : [])).slice(0, count || buffers.length);
  const made: { look: Look; list: List; color?: List; second?: List }[] = [];
  let k = 0;
  for (let plot = 0; k < shown.length && (count === 0 || plot < count); plot++) {
    const l = look(plot);
    const isPair = [OF5.DRAW_HISTOGRAM2, OF5.DRAW_FILLING, OF5.DRAW_ZIGZAG, OF5.DRAW_COLOR_HISTOGRAM2, OF5.DRAW_COLOR_ZIGZAG].includes(l.type);
    const isFour = [OF5.DRAW_BARS, OF5.DRAW_CANDLES, OF5.DRAW_COLOR_BARS, OF5.DRAW_COLOR_CANDLES].includes(l.type);
    const list = shown[k + (isFour ? 3 : 0)]?.list;
    const second = isPair ? shown[k + 1]?.list : undefined;
    k += isFour ? 4 : isPair ? 2 : 1;
    const color = shown[k]?.isColor ? shown[k++].list : undefined;
    if (list) made.push({ look: l, list, color, second });
  }
  return made;
};
const colors = new Map<string, number>();
const OPTIONS: Record<string, string[]> = { ENUM_MA_METHOD: ['MODE_SMA', 'MODE_EMA', 'MODE_SMMA', 'MODE_LWMA'], ENUM_APPLIED_PRICE: ['PRICE_CLOSE', 'PRICE_OPEN', 'PRICE_HIGH', 'PRICE_LOW', 'PRICE_MEDIAN', 'PRICE_TYPICAL', 'PRICE_WEIGHTED'], ENUM_TIMEFRAMES: Object.keys(MINUTES), ENUM_STO_PRICE: ['STO_LOWHIGH', 'STO_CLOSECLOSE'] };
const OBJECT = /^(?:OBJ|OBJPROP|CHART|CORNER|ANCHOR|ALIGN|BORDER|SYMBOL_ARROW|FILE|CP|MB|ID|ERR|REASON|TERMINAL|MQL|FW|TESTER|STAT|COLOR|KEYEVENTF|OBJECT|POINTER|SIGNAL|CHARTEVENT|DOUBLE_VALUE|TRADE_RETCODE|SYMBOL|ACCOUNT)_[A-Z0-9_]+$/;
const objects = new Map<number, number>();
const objectNumber = (name: string): number => { let v = 1000; for (const c of name) v = (v * 31 + c.charCodeAt(0)) % 1_000_003; if (/^OBJ_ARROW_(?:BUY|UP|THUMB_UP)$/.test(name)) objects.set(v, 1); if (/^OBJ_ARROW_(?:SELL|DOWN|THUMB_DOWN)$/.test(name)) objects.set(v, -1); return v; };
bare(WEB, MINUTES, OPTIONS);
