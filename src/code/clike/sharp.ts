import { Broker } from '../broker';
import { keepsToPrice } from '../pine/engine';
import { Prices, pricesOf } from '../series';
import { bare, CodeError, CodeEvent, CodeInput, CodeLine, CodeResult, InputValue, LineStyle, RunInput, sideOf, unsupported } from '../types';
import { formatted, Host, HostFunc, HostName, List, Machine, Obj, textOf, Thing } from './machine';
import { Account, Ticket } from './mql';
import { Class, CParser, Field, Type } from './parse';
import { frameOf, KINDS, reachOf, Study } from './studies';

/** C# as NinjaTrader (NinjaScript) and cTrader (cBots and indicators) use it. */

const n = Number;
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
const WEB: Record<string, string> = { red: '#F23645', lime: '#00E676', green: '#22C55E', blue: '#2196F3', yellow: '#FDD835', white: '#FFFFFF', black: '#787B86', gray: '#787B86', orange: '#FF9800', gold: '#F59E0B', goldenrod: '#DAA520', dodgerblue: '#2196F3', deepskyblue: '#00BCD4', royalblue: '#4169E1', cornflowerblue: '#6495ED', crimson: '#DC143C', magenta: '#E040FB', purple: '#9C27B0', cyan: '#00BCD4', aqua: '#00BCD4', darkcyan: '#00897B', teal: '#00897B', limegreen: '#32CD32', forestgreen: '#228B22', seagreen: '#2E8B57', firebrick: '#B22222', tomato: '#FF6347', orangered: '#FF4500', darkorange: '#FF8C00', pink: '#F48FB1', hotpink: '#FF69B4', violet: '#EE82EE', turquoise: '#40E0D0', steelblue: '#4682B4', silver: '#B2B5BE', slateblue: '#6A5ACD', dimgray: '#696969', darkgray: '#787B86', lightgreen: '#90EE90', springgreen: '#00FF7F', navy: '#311B92', brown: '#8D6E63', maroon: '#880E4F' };
const colorOf = (v: unknown): string => { const w = textOf(v).trim(); return WEB[w.toLowerCase()] ?? (/^#[0-9a-f]{6}$/i.test(w) ? w : /^#[0-9a-f]{8}$/i.test(w) ? `#${w.slice(3)}` : ''); };
const PALETTE = ['#2196F3', '#F59E0B', '#A855F7', '#14B8A6'];
const words = (name: string) => name.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ').trim();

/** What both platforms get from C# itself */
const common = () => {
  const funcs = new Map<string, HostFunc>();
  const names = new Map<string, HostName>();
  const fn = (key: string, type: string, run: (...a: any[]) => any, refs?: number[]) => funcs.set(key, { type, run, refs });
  const up = (x: string) => x[0].toUpperCase() + x.slice(1);
  ['abs', 'max', 'min', 'pow', 'sqrt', 'log10', 'exp', 'sin', 'cos', 'tan', 'atan', 'asin', 'acos', 'atan2', 'tanh', 'sign'].forEach(x => fn(`Math.${up(x)}`, 'double', (...a) => (Math as any)[x](...a.map(v => n(v instanceof Thing ? v.value?.() : v)))));
  fn('Math.Floor', 'double', v => Math.floor(n(v))); fn('Math.Ceiling', 'double', v => Math.ceil(n(v))); fn('Math.Truncate', 'double', v => Math.trunc(n(v))); fn('Math.Log', 'double', (v, b) => (b ? Math.log(n(v)) / Math.log(n(b)) : Math.log(n(v)))); fn('Math.Round', 'double', (v, d = 0) => { const k = 10 ** (typeof d === 'number' ? d : 0); return Math.round(n(v) * k) / k; });
  names.set('Math.PI', { type: 'double', get: () => Math.PI }); names.set('Math.E', { type: 'double', get: () => Math.E });
  ['double', 'Double', 'float'].forEach(x => { names.set(`${x}.NaN`, { type: 'double', get: () => NaN }); names.set(`${x}.MaxValue`, { type: 'double', get: () => Number.MAX_VALUE }); names.set(`${x}.MinValue`, { type: 'double', get: () => -Number.MAX_VALUE }); names.set(`${x}.PositiveInfinity`, { type: 'double', get: () => Infinity }); names.set(`${x}.NegativeInfinity`, { type: 'double', get: () => -Infinity }); names.set(`${x}.Epsilon`, { type: 'double', get: () => Number.MIN_VALUE }); fn(`${x}.IsNaN`, 'bool', v => { const y = v instanceof Thing ? v.value?.() : v; return y !== y; }); fn(`${x}.IsInfinity`, 'bool', v => Math.abs(n(v)) === Infinity); fn(`${x}.Parse`, 'double', v => parseFloat(v)); });
  ['int', 'Int32', 'long'].forEach(x => { names.set(`${x}.MaxValue`, { type: 'int', get: () => 2147483647 }); names.set(`${x}.MinValue`, { type: 'int', get: () => -2147483648 }); fn(`${x}.Parse`, 'int', v => parseInt(v, 10)); });
  fn('Convert.ToInt32', 'int', v => Math.round(n(v))); fn('Convert.ToDouble', 'double', v => n(v)); fn('Convert.ToInt64', 'int', v => Math.round(n(v)));
  ['string', 'String'].forEach(x => { fn(`${x}.Format`, 'string', (f, ...a) => String(f).replace(/\{(\d+)(?:,-?\d+)?(?::([^}]*))?\}/g, (_, k, as) => formatted(a[n(k)], as))); fn(`${x}.IsNullOrEmpty`, 'bool', s => !s); fn(`${x}.IsNullOrWhiteSpace`, 'bool', s => !String(s ?? '').trim()); fn(`${x}.Concat`, 'string', (...a) => a.map(v => textOf(v, true)).join('')); fn(`${x}.Join`, 'string', (s, l: List) => l.data.map(v => textOf(v, true)).join(s)); names.set(`${x}.Empty`, { type: 'string', get: () => '' }); });
  return { funcs, names, fn };
};
const dateOf = (seconds: number): Thing => {
  const d = new Date(seconds * 1000);
  const t = new Thing('DateTime', { Hour: () => d.getUTCHours(), Minute: () => d.getUTCMinutes(), Second: () => d.getUTCSeconds(), Day: () => d.getUTCDate(), Month: () => d.getUTCMonth() + 1, Year: () => d.getUTCFullYear(), DayOfWeek: () => `DayOfWeek.${DAYS[d.getUTCDay()]}`, Date: () => dateOf(Math.floor(seconds / 86400) * 86400), TimeOfDay: () => spanOf(seconds % 86400), DayOfYear: () => Math.floor((seconds - Date.UTC(d.getUTCFullYear(), 0, 1) / 1000) / 86400) + 1, Ticks: () => seconds * 1e7 }, { AddDays: x => dateOf(seconds + n(x) * 86400), AddHours: x => dateOf(seconds + n(x) * 3600), AddMinutes: x => dateOf(seconds + n(x) * 60), ToString: () => d.toISOString().slice(0, 16).replace('T', ' '), ToShortDateString: () => d.toISOString().slice(0, 10), ToShortTimeString: () => d.toISOString().slice(11, 16), ToUniversalTime: () => t, ToLocalTime: () => t });
  t.value = () => seconds;
  return t;
};
const spanOf = (seconds: number): Thing => { const t = new Thing('TimeSpan', { Hours: () => Math.trunc(seconds / 3600) % 24, Minutes: () => Math.trunc(seconds / 60) % 60, TotalHours: () => seconds / 3600, TotalMinutes: () => seconds / 60, TotalSeconds: () => seconds, TotalDays: () => seconds / 86400, Days: () => Math.trunc(seconds / 86400) }); t.value = () => seconds; return t; };
/** A list with names, as Dictionary<string, double> */
const dictionary = (): Thing => { const m = new Map<any, any>(); const t = new Thing('Dictionary', { Count: () => m.size, Keys: () => new List([...m.keys()]), Values: () => new List([...m.values()]) }, { Add: (k, v) => { m.set(k, v); }, ContainsKey: k => m.has(k), Remove: k => m.delete(k), Clear: () => m.clear() }); t.at = k => { if (!m.has(k)) throw new CodeError(`The dictionary has no “${textOf(k)}”.`, 'failed'); return m.get(k); }; t.put = (k, v) => { m.set(k, v); }; return t; };
const sink = (kind: string): Thing => { const t = new Thing(kind); t.at = () => sink(kind); t.put = () => undefined; return t; };

interface Made { machine: Machine; self: Obj; cls: Class; inputs: CodeInput[] }
/** A choice of the platform: each of its values is a text such as MAType.EMA */
const settings = (made: Made, fields: Field[], first: (f: Field) => any, options: (type: string) => string[] | undefined, title: (f: Field) => string, given: RunInput['inputs'], limits: (f: Field) => [number | undefined, number | undefined]) => fields.forEach(f => {
  const { name, type } = f;
  const own = made.machine.enumOf(type.name);
  const values = own ? [...own.values()] : options(type.name);
  const kind: CodeInput['kind'] = values ? 'choice' : type.name === 'bool' ? 'bool' : ['int', 'uint', 'long'].includes(type.name) ? 'int' : ['double', 'float', 'decimal'].includes(type.name) ? 'float' : type.name === 'string' ? 'text' : 'color';
  if (kind === 'color') return;
  const shown = (v: any): InputValue => (kind === 'choice' ? String(v).replace(/^\w+\./, '') : v as InputValue);
  const start = first(f) ?? (kind === 'choice' ? values![0] : kind === 'bool' ? false : kind === 'text' ? '' : 0);
  const asked = given[name];
  const value = asked === undefined ? start : kind === 'choice' ? values!.find(v => shown(v) === asked) ?? start : kind === 'int' ? Math.trunc(n(asked)) : kind === 'float' ? n(asked) : asked;
  made.self.fields[name] = value;
  const [min, max] = limits(f);
  made.inputs.push({ id: name, title: title(f) || words(name), kind, value: shown(value), options: values?.map(shown), min, max });
});

const findScript = (program: ReturnType<CParser['program']>, bases: RegExp): Class => {
  const all = program.classes;
  const found = all.find(c => c.base && bases.test(c.base)) ?? all.find(c => c.funcs.some(f => /^(?:OnBarUpdate|Calculate|OnBar|OnTick|OnStart)$/.test(f.name)));
  if (!found) throw new CodeError(all.length ? 'I can’t find the indicator or strategy in this code. Its class should build on Indicator, Strategy or Robot.' : 'There is no class in this code. Paste the whole file, from the first line to the last.', 'wrong');
  return found;
};

export const runSharp = (input: RunInput, platform: 'ninjascript' | 'ctrader'): CodeResult => (platform === 'ninjascript' ? runNinja(input) : runCtrader(input));

// --- NinjaTrader ---------------------------------------------------------------

/** name: the study behind it, its settings in the order of NinjaTrader, and the lines with a name */
const NINJA: Record<string, [string, (a: number[]) => number[], Record<string, number>]> = {
  SMA: ['ma', a => [a[0], 0], {}], EMA: ['ma', a => [a[0], 1], {}], WMA: ['ma', a => [a[0], 3], {}], HMA: ['ma', a => [a[0], 4], {}], DEMA: ['ma', a => [a[0], 6], {}], TEMA: ['ma', a => [a[0], 7], {}], VWMA: ['ma', a => [a[0], 8], {}], LinReg: ['ma', a => [a[0], 9], {}], SMMA: ['ma', a => [a[0], 2], {}],
  RSI: ['rsi', a => [a[0], a[1] ?? 3], { Avg: 1 }], ATR: ['atr', a => [a[0], 5], {}], CCI: ['cci', a => a, {}], MACD: ['macd', a => [...a, 1], { Avg: 1, Diff: 2 }], Stochastics: ['stoch', a => [a[1], a[0], a[2], 0], { K: 0, D: 1 }], StochasticsFast: ['stoch', a => [a[1], a[0], 1, 0], { K: 0, D: 1 }], Bollinger: ['bands', a => [a[1], a[0]], { Upper: 1, Middle: 0, Lower: 2 }], ADX: ['adx', a => [a[0], 5], {}], DM: ['adx', a => [a[0], 5], { ADXPlot: 0, DiPlus: 1, DiMinus: 2 }],
  MAX: ['highest', a => a, {}], MIN: ['lowest', a => a, {}], SUM: ['sum', a => a, {}], StdDev: ['stddev', a => a, {}], ROC: ['roc', a => a, {}], Momentum: ['change', a => a, {}], WilliamsR: ['wpr', a => a, {}], ParabolicSAR: ['sar', a => [a[2], a[1]], {}], LinRegSlope: ['slope', a => a, {}], KAMA: ['kama', a => [a[1], a[0], a[2]], {}], OBV: ['obv', () => [], {}], MFI: ['mfi', a => a, {}], VOL: ['volume', () => [], {}], TRIX: ['trix', a => a, { Signal: 1 }], Aroon: ['aroon', a => a, { Up: 0, Down: 1 }], DonchianChannel: ['donchian', a => a, { Upper: 0, Lower: 1, Mean: 2 }], KeltnerChannel: ['keltner', a => [a[1], a[0]], { Upper: 1, Midline: 0, Lower: 2 }], CMO: ['cmo', a => a, {}], ADL: ['ad', () => [], {}],
};

const runNinja = (input: RunInput): CodeResult => {
  // What NinjaTrader adds to each file by itself
  const program = new CParser(input.text.replace(/#region NinjaScript generated code[\s\S]*$/, ''), true, 'NinjaScript').program();
  const cls = findScript(program, /^(?:Indicator|Strategy|NinjaScriptBase|IndicatorBase|StrategyBase)$/);
  const { env, candles } = input;
  const p = pricesOf(candles);
  const count = candles.length;
  const tick = 10 ** -env.digits;
  const broker = new Broker(p);
  broker.pyramiding = 0;
  const isStrategy = cls.base === 'Strategy' || (!cls.base?.startsWith('Indicator') && /\bEnter(?:Long|Short)\b/.test(input.text));
  const notes = new Set<string>();
  const { funcs, names, fn } = common();
  const sources = new Map<Thing, (bar: number) => number>();
  let state = 'State.SetDefaults';
  let title = '';
  let isOverlay = false;
  const serial = (kind: string, read: (bar: number) => number, write?: (bar: number, v: any) => void): Thing => {
    const t = new Thing(kind, { Count: () => p.at + 1 }, { GetValueAt: k => read(n(k)), IsValidDataPoint: (k = 0) => Number.isFinite(read(p.at - n(k))) });
    const at = (k: any) => { const back = n(k); if (back < 0) throw unsupported('This looks at a later candle, with a negative number between [ ]. That can’t be known while trading, so the app does not run it.'); if (back > p.at) throw new CodeError(`This looks ${back} candles back on candle ${p.at + 1}. Start the code with: if (CurrentBar < ${back}) return;`, 'failed'); return read(p.at - back); };
    t.at = at;
    t.value = () => at(0);
    if (write) { t.put = (k, v) => write(p.at - n(k), v); t.calls.set('Set', (a, b) => (b === undefined ? write(p.at, a) : write(p.at - n(a), b))); t.calls.set('Reset', () => write(p.at, NaN)); }
    sources.set(t, read);
    return t;
  };
  const own = (kind: string, isPlot = false): Thing & { data: any[] } => { const data: any[] = new Array(count).fill(undefined); return Object.assign(serial(kind, bar => data[bar] ?? (isPlot ? NaN : 0), (bar, v) => { data[bar] = v; }), { data }); };
  const prices = { Open: 'open', High: 'high', Low: 'low', Close: 'close', Volume: 'volume' } as const;
  const inputSeries = serial('Input', b => p.close[b]);
  Object.entries(prices).forEach(([name, what]) => { const t = serial(name, b => p[what][b]); names.set(name, { type: 'any', get: () => t }); });
  const derived: Record<string, (b: number) => number> = { Typical: b => (p.high[b] + p.low[b] + p.close[b]) / 3, Median: b => (p.high[b] + p.low[b]) / 2, Weighted: b => (p.high[b] + p.low[b] + 2 * p.close[b]) / 4 };
  Object.entries(derived).forEach(([name, read]) => { const t = serial(name, read); names.set(name, { type: 'any', get: () => t }); });
  names.set('Input', { type: 'any', get: () => inputSeries });
  const times = new Thing('Time'); times.at = k => dateOf(p.time[p.at - n(k)]); names.set('Time', { type: 'any', get: () => times });

  // Plots
  const plots: { series: Thing & { data: any[] }; title: string; color: string; style: string; width: number; colors: (string | null)[] }[] = [];
  const levels: CodeResult['levels'] = [];
  const addPlot = (...a: any[]) => {
    const text = a.find(v => typeof v === 'string' && !/^(?:PlotStyle|Brushes|Color|DashStyleHelper)\./.test(v) && !colorOf(v));
    const pen = a.find(v => v instanceof Thing && v.kind === 'Stroke');
    const color = pen ? pen.get.get('color')!() : colorOf(a.find(v => typeof v === 'string' && colorOf(v)));
    plots.push({ series: own('Series', true), title: text ?? `Plot ${plots.length + 1}`, color: color || PALETTE[plots.length % 4], width: pen ? pen.get.get('width')!() : 1, style: String(a.find(v => typeof v === 'string' && v.startsWith('PlotStyle.')) ?? ''), colors: [] });
  };
  const stroke = (...a: any[]) => new Thing('Stroke', { color: () => colorOf(a.find(v => typeof v === 'string' && colorOf(v))), width: () => n(a.find(v => typeof v === 'number') ?? 1), Brush: () => a[0] });
  fn('AddPlot', 'void', addPlot); fn('AddLine', 'void', (...a) => { const price = a.find(v => typeof v === 'number'); const pen = a.find(v => v instanceof Thing); levels.push({ price, title: String(a[a.length - 1] ?? ''), color: (pen ? pen.get.get('color')!() : colorOf(a[0])) || '#787B86' }); });
  fn('Add', 'void', (x: any) => { if (x instanceof Thing && x.kind === 'Plot') addPlot(...(x as any).given); else if (x instanceof Thing && x.kind === 'Line') funcs.get('AddLine')!.run(...(x as any).given); else throw unsupported('Extra data series can’t be added yet. The app runs the code on the chart’s own candles.'); });
  const values = new Thing('Values'); values.at = k => { const x = plots[n(k)]; if (!x) throw new CodeError(`There is no plot ${n(k)}. Add it with AddPlot.`, 'failed'); return x.series; }; names.set('Values', { type: 'any', get: () => values }); const pens_ = new Thing('Plots'); pens_.at = k => { const x = plots[n(k)]; const pen = new Thing('Plot'); pen.set.set('Brush', v => { if (x) x.color = colorOf(v) || x.color; }); ['Width', 'PlotStyle', 'DashStyleHelper', 'Min', 'Max', 'Pen'].forEach(y => pen.set.set(y, () => undefined)); return pen; }; names.set('Plots', { type: 'any', get: () => pens_ }); names.set('Value', { type: 'any', get: () => values.at!(0) });
  const brushes = new Thing('PlotBrushes'); brushes.at = k => { const t = new Thing('Brushes'); t.at = () => null; t.put = (b, v) => { if (plots[n(k)]) plots[n(k)].colors[p.at - n(b)] = colorOf(v) || null; }; return t; }; names.set('PlotBrushes', { type: 'any', get: () => brushes }); names.set('PlotColors', { type: 'any', get: () => brushes });

  // Settings of the platform
  const kept = new Map<string, any>();
  'Description Calculate IsChartOnly DisplayInDataBox DrawOnPricePanel DrawHorizontalGridLines DrawVerticalGridLines PaintPriceMarkers ScaleJustification IsSuspendedWhileInactive BarsRequiredToPlot BarsRequiredToTrade EntryHandling IsExitOnSessionCloseStrategy ExitOnSessionCloseSeconds IsFillLimitOnTouch MaximumBarsLookBack OrderFillResolution Slippage StartBehavior TimeInForce TraceOrders RealtimeErrorHandling StopTargetHandling DefaultQuantity IsInstantiatedOnEachOptimizationIteration IncludeCommission IsAutoScale ArePlotsConfigurable AreLinesConfigurable IsUnmanaged CalculateOnBarClose PriceTypeSupported BarsRequired ExitOnClose ExitOnCloseSeconds BarBrush CandleOutlineBrush BackBrush BackBrushAll BarColor BackColor BackColorAll CandleOutlineColor PlotsConfigurable LinesConfigurable AllowRemovalOfDrawObjects ZOrder ShowTransparentPlotsInDataBox DaysToLoad ConnectionLossHandling DisconnectDelaySeconds NumberRestartAttempts RestartsWithinMinutes TestPeriod Account_ PrintTo'.split(' ').forEach(x => names.set(x, { type: 'any', get: () => kept.get(x) ?? (/^BarsRequired/.test(x) ? 20 : x === 'DefaultQuantity' ? 1 : null), set: v => { kept.set(x, v); } }));
  names.set('Name', { type: 'string', get: () => title, set: v => { title = String(v ?? ''); } }); ['IsOverlay', 'Overlay'].forEach(x => names.set(x, { type: 'bool', get: () => isOverlay, set: v => { isOverlay = Boolean(v); } }));
  names.set('EntriesPerDirection', { type: 'int', get: () => broker.pyramiding + 1, set: v => { broker.pyramiding = Math.max(0, n(v) - 1); } }); names.set('State', { type: 'any', get: () => state }); names.set('CurrentBar', { type: 'int', get: () => p.at }); names.set('BarsInProgress', { type: 'int', get: () => 0 }); names.set('TickSize', { type: 'double', get: () => tick });
  names.set('IsFirstTickOfBar', { type: 'bool', get: () => true }); names.set('FirstTickOfBar', { type: 'bool', get: () => true }); names.set('Historical', { type: 'bool', get: () => true });
  ['CurrentBars', 'BarsArray', 'Closes', 'Opens', 'Highs', 'Lows', 'Times', 'Volumes'].forEach(x => { const t = new Thing(x); t.at = k => { if (n(k) !== 0) throw unsupported('Extra data series can’t be used yet. The app runs the code on the chart’s own candles.'); return x === 'CurrentBars' ? p.at : x === 'BarsArray' ? barsThing : names.get(x.slice(0, -1))!.get(); }; names.set(x, { type: 'any', get: () => t }); });
  const isNewDay = () => p.at === 0 || Math.floor(p.time[p.at] / 86400) !== Math.floor(p.time[p.at - 1] / 86400);
  let sessionBars = 0;
  const barsThing = new Thing('Bars', { Count: () => p.at + 1, IsFirstBarOfSession: isNewDay, FirstBarOfSession: isNewDay, BarsSinceNewTradingDay: () => sessionBars, BarsSinceSession: () => sessionBars, IsLastBarOfSession: () => p.at + 1 < count && Math.floor(p.time[p.at] / 86400) !== Math.floor((p.time[p.at] + env.seconds) / 86400) }, { GetClose: k => p.close[Math.min(p.at, n(k))], GetOpen: k => p.open[Math.min(p.at, n(k))], GetHigh: k => p.high[Math.min(p.at, n(k))], GetLow: k => p.low[Math.min(p.at, n(k))], GetTime: k => dateOf(p.time[Math.min(p.at, n(k))]) }); names.set('Bars', { type: 'any', get: () => barsThing });
  const master = new Thing('MasterInstrument', { TickSize: () => tick, PointValue: () => 1, Name: () => env.pair }, { RoundToTickSize: v => Math.round(n(v) / tick) * tick, FormatPrice: v => n(v).toFixed(env.digits) }); const instrument = new Thing('Instrument', { MasterInstrument: () => master, FullName: () => env.pair }); names.set('Instrument', { type: 'any', get: () => instrument });
  names.set('BarsPeriod', { type: 'any', get: () => new Thing('BarsPeriod', { Value: () => env.seconds / 60, BarsPeriodType: () => 'BarsPeriodType.Minute' }) }); names.set('ChartControl', { type: 'any', get: () => null }); names.set('ChartBars', { type: 'any', get: () => null });
  fn('AddDataSeries', 'void', () => { throw unsupported('Extra data series (AddDataSeries) can’t be used yet. The app runs the code on the chart’s own candles.'); });

  // Indicators
  const studies = new Map<string, Thing>();
  const ids = new Map<Thing, number>();
  const shownOf = new Map<Thing, () => { title: string; color: string; width: number; read: (b: number) => number }[]>();
  const onChart: Thing[] = [];
  fn('AddChartIndicator', 'void', x => { if (x instanceof Thing && shownOf.has(x)) onChart.push(x); });
  const makeStudy = (name: string, args: any[]): Thing => {
    const [kind, order, parts] = NINJA[name];
    const from = args[0] instanceof Thing && sources.has(args[0]) ? args[0] : null;
    const settings_ = order((from ? args.slice(1) : args).map(v => n(v instanceof Thing ? v.value?.() : v)));
    const key = `${name}|${from ? ids.get(from) ?? (ids.set(from, ids.size + 1), ids.size) : 0}|${settings_.join()}`;
    let made = studies.get(key);
    if (!made) {
      if (!['sar', 'obv', 'volume', 'ad'].includes(kind) && !(settings_[0] >= 1)) throw new CodeError(`The length of ${name} must be at least 1.`, 'failed');
      const study = new Study(kind, settings_, p, from ? sources.get(from)! : name === 'MAX' ? b => p.close[b] : b => p.close[b], reachOf(settings_));
      const lines = new Map<number, Thing>();
      const line = (k: number) => { let t = lines.get(k); if (!t) { t = serial(name, b => study.at(b, k)); lines.set(k, t); } return t; };
      made = line(0);
      const all = new Thing('Values'); all.at = k => line(n(k));
      const looks = [0, 1, 2].map(() => ({ color: '', width: 1 }));
      const pens = new Thing('Plots'); pens.at = k => { const look = looks[n(k)] ?? looks[0]; const pen = new Thing('Plot'); pen.set.set('Brush', v => { look.color = colorOf(v); }); pen.set.set('Width', v => { look.width = n(v); }); ['PlotStyle', 'DashStyleHelper', 'Pen', 'Name', 'Min', 'Max'].forEach(x => pen.set.set(x, () => undefined)); return pen; };
      made.get.set('Plots', () => pens); made.get.set('Panel', () => 0); made.set.set('Panel', () => undefined);
      shownOf.set(made, () => [['', 0] as [string, number], ...Object.entries(parts)].filter(([, k], i, all_) => all_.findIndex(x => x[1] === k) === i).map(([part, k]) => ({ title: `${name}${settings_.length ? ` ${settings_[0]}` : ''}${part ? ` ${part}` : ''}`, color: looks[k]?.color ?? '', width: looks[k]?.width ?? 1, read: (b: number) => study.at(b, k) })));
      made.get.set('Values', () => all); made.get.set('Value', () => line(0)); made.get.set('Default', () => line(0)); made.calls.set('Update', () => undefined);
      Object.entries(parts).forEach(([part, k]) => made!.get.set(part, () => line(k)));
      studies.set(key, made);
    }
    return made;
  };
  Object.keys(NINJA).forEach(name => fn(name, 'any', (...a) => makeStudy(name, a)));
  const days = frameOf(candles, 86400);
  const daily = (read: (k: number, b: number) => number) => serial('Day', b => read(days.of[b], b));
  const prior = new Thing('PriorDayOHLC', Object.fromEntries((['Open', 'High', 'Low', 'Close'] as const).map(x => { const t = daily(k => days.bars[x.toLowerCase() as 'open'][k - 1] ?? NaN); return [`Prior${x}`, () => t]; }))); fn('PriorDayOHLC', 'any', () => prior);
  const today = new Thing('CurrentDayOHL', Object.fromEntries((['Open', 'High', 'Low'] as const).map(x => { const t = daily((k, b) => { const from = days.starts[k]; if (x === 'Open') return p.open[from]; let v = x === 'High' ? -Infinity : Infinity; for (let i = from; i <= b; i++) v = x === 'High' ? Math.max(v, p.high[i]) : Math.min(v, p.low[i]); return v; }); return [`Current${x}`, () => t]; }))); fn('CurrentDayOHL', 'any', () => today);
  const valueAt = (v: any, back: number) => (v instanceof Thing && sources.has(v) ? (p.at - back < 0 ? NaN : sources.get(v)!(p.at - back)) : n(v));
  const crossed = (isUp: boolean) => (a: any, b: any, look = 1) => { for (let k = 0; k < n(look) && k < p.at; k++) { const [x, y, px, py] = [valueAt(a, k), valueAt(b, k), valueAt(a, k + 1), valueAt(b, k + 1)]; if (isUp ? x > y && px <= py : x < y && px >= py) return true; } return false; };
  fn('CrossAbove', 'bool', crossed(true)); fn('CrossBelow', 'bool', crossed(false)); const trend = (isUp: boolean) => (s: any) => valueAt(s, 0) > valueAt(s, 1) === isUp && valueAt(s, 0) !== valueAt(s, 1); fn('IsRising', 'bool', trend(true)); fn('IsFalling', 'bool', trend(false)); fn('Rising', 'bool', trend(true)); fn('Falling', 'bool', trend(false));
  fn('ToTime', 'int', t => { const s = n(t.value()) % 86400; return Math.trunc(s / 3600) * 10000 + (Math.trunc(s / 60) % 60) * 100 + (s % 60); }); fn('ToDay', 'int', t => { const d = new Date(n(t.value()) * 1000); return d.getUTCFullYear() * 10000 + (d.getUTCMonth() + 1) * 100 + d.getUTCDate(); });
  fn('CountIf', 'int', () => { throw unsupported('CountIf can’t be run yet.'); }); ['Print', 'ClearOutputWindow', 'RemoveDrawObject', 'RemoveDrawObjects', 'PlaySound', 'SendMail', 'Log', 'SetZOrder', 'ForceRefresh', 'Share'].forEach(x => fn(x, 'void', () => undefined)); fn('GetCurrentBid', 'double', () => p.close[p.at]); fn('GetCurrentAsk', 'double', () => p.close[p.at]);

  // Signals that are only shown
  const marks = new Map<string, CodeEvent>();
  const mark = (name: string, side: CodeEvent['side'], back: number) => { const e = marks.get(name) ?? { id: '', title: name, side, at: [] }; const at = p.at - back; if (at >= 0 && e.at[e.at.length - 1] !== at) e.at.push(at); marks.set(name, e); };
  const draw = (name: string, a: any[]) => { const isUp = /Up/.test(name); if (!/^(?:Arrow|Triangle)(?:Up|Down)$/.test(name)) { if (/^(?:Dot|Diamond|Square)$/.test(name)) notes.add('Dots, texts and shapes that the code draws are left out.'); return sink('Drawing'); } const back = a.find((v, k) => k > 0 && typeof v === 'number') ?? 0; mark(isUp ? 'Arrow up' : 'Arrow down', isUp ? 'buy' : 'sell', back); return sink('Drawing'); };
  fn('Alert', 'void', (...a) => { const said = a.filter(v => typeof v === 'string' && !/^(?:Priority|Brushes|Color)\./.test(v))[1]; mark(String(said ?? 'Alert').slice(0, 60), sideOf(String(said ?? '')), 0); });

  // Orders
  const parts = (a: any[]) => ({ numbers: a.filter(v => typeof v === 'number') as number[], texts: a.filter(v => typeof v === 'string') as string[] });
  const entry = (isLong: boolean, kind: 'market' | 'limit' | 'stop') => (...a: any[]) => { const { numbers, texts } = parts(a); const price = kind === 'market' ? undefined : numbers[numbers.length - 1]; const size = kind === 'market' ? numbers[numbers.length - 1] : numbers.length > 1 ? numbers[numbers.length - 2] : undefined; broker.order({ id: texts[0] ?? (isLong ? 'Buy' : 'Sell short'), isLong, size: size && size > 0 ? size : 1, isEntry: true, [kind === 'limit' ? 'limit' : 'stop']: price }); return sink('Order'); };
  const leave = (isLong: boolean, kind: 'market' | 'limit' | 'stop') => (...a: any[]) => { const { numbers, texts } = parts(a); const from = texts[1] || (texts.length === 1 && broker.lots.some(l => l.id === texts[0]) ? texts[0] : null); const lots = broker.lots.filter(l => l.isLong === isLong && (from === null || l.id === from)); if (lots.length === 0) return sink('Order'); if (kind === 'market') { const ids_ = new Set(lots.map(l => l.id)); ids_.forEach(x => broker.close(x, numbers[0] ?? null)); } else lots.forEach(l => broker.exit({ id: `${texts[0] ?? ''}${kind}`, from: l.id, size: null, share: null, [kind === 'limit' ? 'limit' : 'stop']: numbers[numbers.length - 1] })); return sink('Order'); };
  (['Long', 'Short'] as const).forEach(side => { const isLong = side === 'Long'; ([['', 'market'], ['Limit', 'limit'], ['StopMarket', 'stop'], ['Stop', 'stop'], ['MIT', 'limit']] as const).forEach(([x, kind]) => { fn(`Enter${side}${x}`, 'any', entry(isLong, kind)); fn(`Exit${side}${x}`, 'any', leave(isLong, kind)); }); });
  const guards = new Map<string, { from: string | null; mode: string; value: number; what: 'stop' | 'target' | 'trail' }>();
  const guard = (what: 'stop' | 'target' | 'trail') => (...a: any[]) => { const { numbers, texts } = parts(a); const mode = texts.find(x => x.startsWith('CalculationMode.')) ?? 'CalculationMode.Ticks'; const from = texts.find(x => !x.startsWith('CalculationMode.')) ?? null; guards.set(`${what}|${from ?? ''}`, { from, mode, value: numbers[0] ?? n(a.find(v => v instanceof Thing)?.value?.()), what }); };
  fn('SetStopLoss', 'void', guard('stop')); fn('SetProfitTarget', 'void', guard('target')); fn('SetTrailStop', 'void', guard('trail'));
  const protect = () => guards.forEach((g, key) => {
    if (!(g.value > 0)) return;
    const isShare = g.mode.endsWith('Percent');
    const far = isShare ? g.value : g.mode.endsWith('Price') ? NaN : g.mode.endsWith('Currency') ? g.value / Math.max(1e-9, Math.abs(broker.size) || 1) : g.mode.endsWith('Pips') ? g.value * tick * 10 : g.value * tick;
    const base = { id: key, from: g.from, size: null, share: null, isShare };
    if (g.mode.endsWith('Price')) broker.exit({ ...base, [g.what === 'target' ? 'limit' : 'stop']: g.value });
    else broker.exit(g.what === 'trail' ? { ...base, loss: far, trailBy: far, trailAfter: 0 } : { ...base, [g.what === 'target' ? 'profit' : 'loss']: far });
  });
  const position = new Thing('Position', { MarketPosition: () => `MarketPosition.${broker.size > 0 ? 'Long' : broker.size < 0 ? 'Short' : 'Flat'}`, Quantity: () => Math.abs(broker.size), AveragePrice: () => broker.averagePrice || 0, AvgPrice: () => broker.averagePrice || 0 }, { GetUnrealizedProfitLoss: () => broker.openProfit(p.close[p.at]), GetProfitLoss: () => broker.openProfit(p.close[p.at]) }); names.set('Position', { type: 'any', get: () => position });
  fn('BarsSinceEntryExecution', 'int', () => (broker.lots.length ? p.at - broker.lots[broker.lots.length - 1].entryAt : broker.trades.length ? p.at - broker.trades[broker.trades.length - 1].entryAt : -1)); fn('BarsSinceExitExecution', 'int', () => (broker.trades.length ? p.at - broker.trades[broker.trades.length - 1].exitAt : -1)); funcs.set('BarsSinceEntry', funcs.get('BarsSinceEntryExecution')!); funcs.set('BarsSinceExit', funcs.get('BarsSinceExitExecution')!);

  const host: Host = {
    language: 'NinjaScript', isSharp: true, name: x => names.get(x), func: x => funcs.get(x),
    fixed: (of, x) => names.get(`${of}.${x}`) ?? (/^(?:State|Calculate|PlotStyle|ScaleJustification|MarketPosition|CalculationMode|EntryHandling|OrderFillResolution|StartBehavior|TimeInForce|RealtimeErrorHandling|StopTargetHandling|DashStyleHelper|MaximumBarsLookBack|DayOfWeek|Priority|PerformanceUnit|Brushes|Color|Colors|BarsPeriodType|TextPosition|PeriodType|DashStyle|OrderState|OrderAction|OrderType|AccountItem|Currency|PriceType|TextAlignment|PlotMethod)$/.test(of) ? { type: 'any', get: () => (/^(?:Brushes|Colors?)$/.test(of) ? x : `${of}.${x}`) } : undefined),
    fixedFunc: (of, x) => funcs.get(`${of}.${x}`) ?? (of === 'Draw' ? { type: 'any', run: (...a) => draw(x, a) } : of === 'NinjaTrader' || of === 'Code' || of === 'Output' ? { type: 'void', run: () => undefined } : undefined),
    make: (type: Type, a: any[]) => {
      if (type.name === 'Series' || type.name === 'DataSeries') return own('Series'); if (type.name === 'BoolSeries' || type.name === 'IntSeries') return own('Series');
      if (type.name === 'Stroke' || type.name === 'Pen') return stroke(...a); if (type.name === 'Plot' || type.name === 'Line') return Object.assign(new Thing(type.name), { given: a }); if (type.name === 'List') return new List(a[0] instanceof List ? [...a[0].data] : []); if (type.name === 'Dictionary') return dictionary(); if (type.name === 'TimeSpan') return spanOf(n(a[0]) * 3600 + n(a[1]) * 60 + n(a[2] ?? 0)); if (type.name === 'SolidColorBrush') return 'Gray'; if (type.name === 'DateTime') return dateOf(Date.UTC(a[0], a[1] - 1, a[2], a[3] ?? 0, a[4] ?? 0) / 1000);
      return undefined;
    },
  };
  ['DrawArrowUp', 'DrawArrowDown', 'DrawTriangleUp', 'DrawTriangleDown', 'DrawDot', 'DrawDiamond', 'DrawText', 'DrawLine', 'DrawTextFixed', 'DrawHorizontalLine', 'DrawRectangle', 'DrawRegion', 'DrawSquare'].forEach(x => fn(x, 'any', (...a) => draw(x.slice(4), [null, ...a])));
  const machine = new Machine(program, host);
  const self = machine.create(machine.classNamed(cls.name)!);
  const made: Made = { machine, self, cls, inputs: [] };
  p.at = 0;
  const phase = (x: string) => { state = `State.${x}`; machine.callOn(self, 'OnStateChange', []); };
  if (!machine.hasMethod(self, 'OnBarUpdate')) throw unsupported('I can’t find OnBarUpdate( ) in this code, so there is nothing to run on each candle.');
  phase('SetDefaults');
  const isSetting = (f: Field) => f.isProperty && !f.read && !/^Series|DataSeries$/.test(f.type.name) && !f.notes.some(x => x.name === 'Browsable' && textOf(x.args[0] ? machine.constant(x.args[0].value) : '') === 'false');
  const note = (f: Field, name: string, arg?: string) => { const x = f.notes.find(y => y.name === name); const a = arg ? x?.args.find(y => y.name === arg) : x?.args[0]; try { return a ? machine.constant(a.value) : undefined; } catch { return undefined; } };
  settings(made, cls.fields.filter(isSetting), f => self.fields[f.name], () => undefined, f => String(note(f, 'Display', 'Name') ?? note(f, 'DisplayName') ?? ''), input.inputs, f => { const r = f.notes.find(x => x.name === 'Range'); const at = (k: number) => { try { const v = r?.args[k] ? n(machine.constant(r.args[k].value)) : NaN; return Number.isFinite(v) && Math.abs(v) < 1e9 ? v : undefined; } catch { return undefined; } }; return [at(0), at(1)]; });
  machine.callOn(self, 'Initialize', []);
  phase('Configure'); phase('DataLoaded'); machine.callOn(self, 'OnStartUp', []); phase('Historical');
  for (let i = 0; i < count; i++) {
    p.at = i;
    machine.budget.step();
    sessionBars = isNewDay() ? 0 : sessionBars + 1;
    if (isStrategy) { broker.atOpen(); broker.during(); broker.clearOld(); }
    machine.callOn(self, 'OnBarUpdate', []);
    if (isStrategy) protect();
  }
  if (isStrategy) broker.finish();

  const styles: Record<string, LineStyle> = { Bar: isOverlay ? 'line' : 'histogram', Dot: 'circles', Cross: 'cross', TriangleUp: 'circles', TriangleDown: 'circles', Square: 'stepline', Hash: 'stepline' };
  const lines: CodeLine[] = plots.map((x, k) => ({ id: `l${k}`, title: x.title, color: x.color, style: styles[x.style.replace('PlotStyle.', '')] ?? 'line', width: Math.min(4, x.width), onPrice: isOverlay || isStrategy, isHidden: /^#?transparent/i.test(x.color), shift: 0, values: Array.from(x.series.data, v => (typeof v === 'number' ? v : NaN)), colors: x.colors.length ? Array.from({ length: count }, (_, i) => x.colors[i] ?? null) : undefined }));
  // What a strategy puts on the chart with AddChartIndicator
  onChart.flatMap(x => shownOf.get(x)!()).forEach(x => { const values_ = p.close.map((_, b) => x.read(b)); lines.push({ id: `l${lines.length}`, title: x.title, color: x.color || PALETTE[lines.length % 4], style: 'line', width: x.width, onPrice: keepsToPrice(values_, p.close), isHidden: false, shift: 0, values: values_ }); });
  return finish(title || words(cls.name), isStrategy, isOverlay || isStrategy, made.inputs, lines, levels, [...marks.values()], broker, notes);
};

const finish = (title: string, isStrategy: boolean, onPrice: boolean, inputs: CodeInput[], lines: CodeLine[], levels: CodeResult['levels'], marks: CodeEvent[], broker: Broker, notes: Set<string>): CodeResult => {
  const events = [...marks];
  if (isStrategy) (['buy', 'sell'] as const).forEach(side => { if (broker.asked[side].length) events.push({ id: '', title: side === 'buy' ? 'Buy' : 'Sell', side, at: broker.asked[side] }); });
  return { title, isStrategy, onPrice, inputs, lines, levels, fills: [], events: events.map((e, k) => ({ ...e, id: `e${k}` })), trades: broker.trades, drawn: {}, notes: [...notes] };
};

// --- cTrader ---------------------------------------------------------------------

const TYPES = ['Simple', 'Exponential', 'Weighted', 'Hull', 'WilderSmoothing', 'Triangular', 'TimeSeries', 'VIDYA'].map(x => `MovingAverageType.${x}`);
const kindOf = (v: any): number => { const x = String(v ?? 'Simple').replace('MovingAverageType.', ''); const k = ({ Simple: 'sma', Exponential: 'ema', Weighted: 'lwma', Hull: 'hma', WilderSmoothing: 'wilder', DoubleExponential: 'dema', TripleExponential: 'tema', TimeSeries: 'linreg' } as Record<string, (typeof KINDS)[number]>)[x]; if (!k) throw unsupported(`The average “${x}” can’t be run yet.`); return KINDS.indexOf(k); };
/** The study behind each indicator, its settings, and what its lines are called */
const CTRADER: Record<string, [string, (a: any[]) => number[], Record<string, number>]> = {
  SimpleMovingAverage: ['ma', a => [a[0], 0], { Result: 0 }], ExponentialMovingAverage: ['ma', a => [a[0], 1], { Result: 0 }], WeightedMovingAverage: ['ma', a => [a[0], 3], { Result: 0 }], HullMovingAverage: ['ma', a => [a[0], 4], { Result: 0 }], WellesWilderSmoothing: ['ma', a => [a[0], 5], { Result: 0 }], TimeSeriesMovingAverage: ['ma', a => [a[0], 9], { Result: 0 }], MovingAverage: ['ma', a => [a[0], kindOf(a[1])], { Result: 0 }], RelativeStrengthIndex: ['rsi', a => [a[0]], { Result: 0 }], AverageTrueRange: ['atr', a => [a[0], a[1] === undefined ? 0 : kindOf(a[1])], { Result: 0 }], CommodityChannelIndex: ['cci', a => [a[0]], { Result: 0 }],
  MacdCrossOver: ['macd', a => [a[1], a[0], a[2], 1], { MACD: 0, Signal: 1, Histogram: 2 }], MacdHistogram: ['macd', a => [a[1], a[0], a[2], 1], { Histogram: 0, Signal: 1 }], BollingerBands: ['bands', a => [a[0], a[1], kindOf(a[2])], { Main: 0, Top: 1, Bottom: 2 }], StochasticOscillator: ['stoch', a => [a[0], a[2], a[1], kindOf(a[3])], { PercentK: 0, PercentD: 1 }], DirectionalMovementSystem: ['adx', a => [a[0], 5], { ADX: 0, DIPlus: 1, DIMinus: 2 }], AverageDirectionalMovementIndexRating: ['adx', a => [a[0], 5], { ADX: 0, DIPlus: 1, DIMinus: 2 }], ParabolicSAR: ['sar', a => [a[0], a[1]], { Result: 0 }], Supertrend: ['supertrend', a => [a[0], a[1]], { UpTrend: 1, DownTrend: 2 }], DonchianChannel: ['donchian', a => [a[0]], { Top: 0, Bottom: 1, Middle: 2 }], KeltnerChannels: ['keltner', a => [a[0], a[3] ?? 2, kindOf(a[1])], { Main: 0, Top: 1, Bottom: 2 }], StandardDeviation: ['stddev', a => [a[0]], { Result: 0 }], MomentumOscillator: ['momentum', a => [a[0]], { Result: 0 }], PriceROC: ['roc', a => [a[0]], { Result: 0 }], MoneyFlowIndex: ['mfi', a => [a[0]], { Result: 0 }], WilliamsPctR: ['wpr', a => [a[0]], { Result: 0 }], Aroon: ['aroon', a => [a[0]], { Up: 0, Down: 1 }], OnBalanceVolume: ['obv', () => [], { Result: 0 }], IchimokuKinkoHyo: ['ichimoku', a => a, { TenkanSen: 0, KijunSen: 1, SenkouSpanA: 2, SenkouSpanB: 3, ChikouSpan: 4 }], LinearRegressionForecast: ['ma', a => [a[0], 9], { Result: 0 }], LinearRegressionSlope: ['slope', a => [a[0]], { Result: 0 }], Trix: ['trix', a => [a[0]], { Result: 0 }], AwesomeOscillator: ['ao', () => [], { Result: 0 }],
};

const runCtrader = (input: RunInput): CodeResult => {
  const program = new CParser(input.text, true, 'cTrader C#').program();
  const cls = findScript(program, /^(?:Indicator|Robot)$/);
  const { env, candles } = input;
  const p = pricesOf(candles);
  const count = candles.length;
  const isRobot = cls.base === 'Robot' || cls.funcs.some(f => ['OnBar', 'OnBarClosed'].includes(f.name));
  const broker = new Broker(p);
  const account = new Account(broker, p, 1);
  const notes = new Set<string>();
  const tick = 10 ** -env.digits;
  const pip = /forex/i.test(env.category) ? tick * 10 : Math.max(tick, 10 ** (Math.floor(Math.log10(Math.max(1e-9, p.close[count - 1] || 1))) - 4));
  const usePips = () => { notes.add(`One pip is counted as ${String(Number(pip.toPrecision(3)))} on this market.`); return pip; };
  const { funcs, names, fn } = common();
  // Where the code is: the candle it sees last, and whether that one has only just opened
  let at = 0;
  let isNew = false;
  const sources = new Map<Thing, { read: (bar: number) => number; study?: Study; line?: number; price?: (b: Prices, i: number) => number }>();
  const serial = (kind: string, read: (bar: number) => number, now: (() => number) | null, write?: (bar: number, v: any) => void): Thing => {
    const get = (bar: number) => (!(bar >= 0) ? NaN : bar > at ? NaN : bar === at && isNew && now ? now() : read(bar));
    const t = new Thing(kind, { Count: () => at + 1, LastValue: () => get(at) }, { Last: (k = 0) => get(at - n(k)), LastValue: () => get(at), Maximum: k => { let v = -Infinity; for (let i = 0; i < n(k); i++) { const x = get(at - i); if (x > v) v = x; } return v; }, Minimum: k => { let v = Infinity; for (let i = 0; i < n(k); i++) { const x = get(at - i); if (x < v) v = x; } return v; } });
    const crossed = (isUp: boolean) => (b: any, back: any) => { const q = (v: any, k: number) => (v instanceof Thing ? n(v.calls.get('Last')!(k)) : n(v)); for (let k = 0; k <= n(back ?? 0); k++) { const [x, y, px, py] = [q(t, k), q(b, k), q(t, k + 1), q(b, k + 1)]; if (isUp ? x > y && px <= py : x < y && px >= py) return true; } return false; };
    t.calls.set('HasCrossedAbove', crossed(true)); t.calls.set('HasCrossedBelow', crossed(false)); const moved = (isUp: boolean) => () => (isUp ? get(at) > get(at - 1) : get(at) < get(at - 1)); t.calls.set('IsRising', moved(true)); t.calls.set('IsFalling', moved(false));
    t.at = k => get(n(k));
    if (write) t.put = (k, v) => write(n(k), v);
    return t;
  };
  ['HasCrossedAbove', 'HasCrossedBelow', 'IsRising', 'IsFalling', 'Maximum', 'Minimum'].forEach(x => fn(`Functions.${x}`, 'any', (a: Thing, ...rest) => a.calls.get(x)!(...rest)));
  const PRICE: Record<string, (b: Prices, i: number) => number> = { Open: (b, i) => b.open[i], High: (b, i) => b.high[i], Low: (b, i) => b.low[i], Close: (b, i) => b.close[i], Median: (b, i) => (b.high[i] + b.low[i]) / 2, Typical: (b, i) => (b.high[i] + b.low[i] + b.close[i]) / 3, Weighted: (b, i) => (b.high[i] + b.low[i] + 2 * b.close[i]) / 4, Volume: (b, i) => b.volume[i] };
  const priced = Object.fromEntries(Object.entries(PRICE).map(([k, price]) => { const t = serial(k, b => price(p, b), () => (k === 'Volume' ? 1 : p.open[at])); sources.set(t, { read: b => price(p, b), price }); return [k, t]; }));
  const times = new Thing('OpenTimes', { Count: () => at + 1, LastValue: () => dateOf(p.time[at]) }, { Last: (k = 0) => dateOf(p.time[at - n(k)]) }); times.at = k => dateOf(p.time[n(k)]);
  const candle = (b: number) => new Thing('Bar', { Open: () => p.open[b], High: () => priced.High.at!(b), Low: () => priced.Low.at!(b), Close: () => priced.Close.at!(b), OpenTime: () => dateOf(p.time[b]), TickVolume: () => p.volume[b] });
  const bars = new Thing('Bars', { Count: () => at + 1, LastBar: () => candle(at), OpenPrices: () => priced.Open, HighPrices: () => priced.High, LowPrices: () => priced.Low, ClosePrices: () => priced.Close, MedianPrices: () => priced.Median, TypicalPrices: () => priced.Typical, WeightedPrices: () => priced.Weighted, TickVolumes: () => priced.Volume, OpenTimes: () => times, Open: () => priced.Open, High: () => priced.High, Low: () => priced.Low, Close: () => priced.Close, Median: () => priced.Median, Typical: () => priced.Typical, WeightedClose: () => priced.Weighted, TickVolume: () => priced.Volume, OpenTime: () => times, TimeFrame: () => 'TimeFrame.Current', SymbolName: () => env.pair.replace('/', '') }, { Last: (k = 0) => candle(at - n(k)) }); bars.at = k => candle(n(k));
  ['Bars', 'MarketSeries'].forEach(x => names.set(x, { type: 'any', get: () => bars }));

  const own = (): Thing & { data: number[] } => { const data: number[] = new Array(count).fill(NaN); const read = (b: number) => data[b] ?? NaN; const t = serial('IndicatorDataSeries', read, null, (b, v) => { if (b >= 0 && b < count) data[b] = n(v); }); sources.set(t, { read }); return Object.assign(t, { data }); };
  fn('CreateDataSeries', 'any', own);
  const studies = new Map<string, Thing>();
  const ids = new Map<Thing, number>();
  Object.entries(CTRADER).forEach(([name, [kind, order, parts]]) => fn(`Indicators.${name}`, 'any', (...a) => {
    const given = a.filter(v => v !== bars);
    const from = given[0] instanceof Thing ? given.shift() as Thing : priced[name === 'CommodityChannelIndex' ? 'Typical' : 'Close'];
    const source = sources.get(from);
    if (!source) throw unsupported(`${name} can’t be worked out from this.`);
    const list = order(given).map(v => n(v));
    const key = `${name}|${ids.get(from) ?? (ids.set(from, ids.size + 1), ids.size)}|${list.join()}`;
    let made = studies.get(key);
    if (!made) {
      if (list.some(v => !Number.isFinite(v)) || (!['sar', 'obv', 'ao'].includes(kind) && !(list[0] >= 1))) throw new CodeError(`${words(name)} got a setting that can’t be used.`, 'failed');
      const study = new Study(kind, list, p, source.read, reachOf(list));
      const line = (k: number): Thing => {
        // What it is on a candle that has just opened
        const now = () => study.forming(at, { time: p.time[at], open: p.open[at], high: p.open[at], low: p.open[at], close: p.open[at], volume: 1 }, source.price ?? ((b, i) => (i === b.close.length - 1 ? n(from.calls.get('Last')!(0)) : source.read(at - (b.close.length - 1 - i)))), k);
        const read = kind === 'ichimoku' && k === 4 ? (b: number) => (b + list[1] <= at - (isNew ? 1 : 0) ? p.close[b + list[1]] : NaN) : (b: number) => study.at(b, k);
        const t = serial(name, read, now); sources.set(t, { read: b => study.at(b, k) }); return t;
      };
      const lines = Object.fromEntries(Object.entries(parts).map(([part, k]) => { const t = line(name === 'MacdHistogram' && part === 'Histogram' ? 2 : k); return [part, () => t]; }));
      made = new Thing(name, lines);
      studies.set(key, made);
    }
    return made;
  }));
  fn('Indicators.GetIndicator', 'any', () => { throw unsupported('This uses another indicator of yours (GetIndicator). Put what it works out in this code.'); });
  fn('MarketData.GetBars', 'any', () => { throw unsupported('This asks for other candles (GetBars). The app runs the code on the chart’s own candles, so pick the timeframe there.'); }); funcs.set('MarketData.GetSeries', funcs.get('MarketData.GetBars')!); fn('MarketData.GetSymbol', 'any', () => symbol); fn('MarketData.GetTicks', 'any', () => { throw unsupported('Single ticks can’t be used. The app has candles.'); });

  const price = () => (isRobot ? account.price : p.close[at]);
  const symbol = new Thing('Symbol', { Name: () => env.pair.replace('/', ''), Code: () => env.pair.replace('/', ''), PipSize: usePips, TickSize: () => tick, Digits: () => env.digits, Bid: price, Ask: price, Spread: () => 0, LotSize: () => 1, PipValue: () => usePips(), TickValue: () => tick, VolumeInUnitsMin: () => 1e-6, VolumeMin: () => 1e-6, VolumeInUnitsMax: () => 1e12, VolumeInUnitsStep: () => 1e-6, VolumeStep: () => 1e-6 }, { NormalizeVolumeInUnits: v => n(v), NormalizeVolume: v => n(v), QuantityToVolumeInUnits: v => n(v), QuantityToVolume: v => n(v), VolumeInUnitsToQuantity: v => n(v) });
  names.set('Symbol', { type: 'any', get: () => symbol }); names.set('SymbolName', { type: 'string', get: () => env.pair.replace('/', '') }); names.set('TimeFrame', { type: 'any', get: () => 'TimeFrame.Current' }); names.set('IsLastBar', { type: 'bool', get: () => at === count - 1 }); names.set('IsRealTime', { type: 'bool', get: () => false }); names.set('IsBacktesting', { type: 'bool', get: () => true }); names.set('RunningMode', { type: 'any', get: () => 'RunningMode.SilentBacktesting' });
  const server = new Thing('Server', { Time: () => dateOf(p.time[at]), TimeInUtc: () => dateOf(p.time[at]) }); names.set('Server', { type: 'any', get: () => server }); names.set('Time', { type: 'any', get: () => dateOf(p.time[at]) }); names.set('TimeInUtc', { type: 'any', get: () => dateOf(p.time[at]) }); names.set('Account', { type: 'any', get: () => new Thing('Account', { Balance: () => account.balance, Equity: () => account.equity, FreeMargin: () => account.equity, Leverage: () => 100, PreciseLeverage: () => 100, UnrealizedNetProfit: () => account.equity - account.balance }) });
  ['Print', 'BeginInvokeOnMainThread', 'RefreshData', 'Sleep', 'Chart.RemoveAllObjects', 'Chart.RemoveObject'].forEach(x => fn(x, 'void', () => undefined)); fn('Stop', 'void', () => { isStopped = true; });
  let isStopped = false;
  const marks = new Map<string, CodeEvent>();
  const draw = (name: string, a: any[]) => {
    const icon = a.find(v => typeof v === 'string' && v.startsWith('ChartIconType.'));
    if (name !== 'DrawIcon' || !icon || !/Up|Down/.test(icon)) { notes.add('Texts, lines and shapes that the code draws on the chart are left out.'); return sink('Drawing'); }
    const where = a[2]; let bar = where instanceof Thing ? p.time.indexOf(n(where.value?.())) : n(where); if (!(bar >= 0)) bar = at;
    const isUp = /Up/.test(icon); const title = isUp ? 'Arrow up' : 'Arrow down'; const e = marks.get(title) ?? { id: '', title, side: isUp ? 'buy' as const : 'sell' as const, at: [] }; if (!e.at.includes(bar)) e.at.push(bar); marks.set(title, e); return sink('Drawing');
  };

  // Positions
  const isBuy = (v: any) => String(v) === 'TradeType.Buy';
  const shown = new Map<number, Thing>();
  const positionOf = (t: Ticket | null): Thing | null => {
    if (!t) return null;
    let made = shown.get(t.id);
    if (made && !t.closed) return made;
    const get = () => account.open.find(x => x.id === t.id) ?? t;
    made = new Thing('Position', { Id: () => t.id, TradeType: () => (t.type % 2 === 0 ? 'TradeType.Buy' : 'TradeType.Sell'), Label: () => t.comment, SymbolName: () => env.pair.replace('/', ''), SymbolCode: () => env.pair.replace('/', ''), EntryPrice: () => get().price, StopLoss: () => get().sl || null, TakeProfit: () => get().tp || null, NetProfit: () => account.profit(get()), GrossProfit: () => account.profit(get()), Pips: () => (account.profit(get()) / (get().lot?.size || t.lots)) / usePips(), VolumeInUnits: () => get().lot?.size ?? t.lots, Volume: () => get().lot?.size ?? t.lots, Quantity: () => get().lot?.size ?? t.lots, EntryTime: () => dateOf(p.time[get().openAt]), CurrentPrice: price, Comment: () => '', TargetPrice: () => t.price }, { Close: () => result(account.close(get())), ModifyStopLossPrice: v => result(account.modify(get(), n(v ?? 0), get().tp)), ModifyTakeProfitPrice: v => result(account.modify(get(), get().sl, n(v ?? 0))) });
    if (!t.closed) shown.set(t.id, made);
    return made;
  };
  let last = new Thing('TradeResult', { IsSuccessful: () => true, Position: () => null, Error: () => null });
  const result = (is: boolean | number): Thing => { const t = typeof is === 'number' ? account.get(is) : null; last = new Thing('TradeResult', { IsSuccessful: () => Boolean(is), Position: () => positionOf(t), PendingOrder: () => positionOf(t), Error: () => (is ? null : 'ErrorCode.TechnicalError') }); return last; }; names.set('LastResult', { type: 'any', get: () => last });
  const group = (kind: string, all: () => Ticket[]) => {
    const list = () => all().map(t => positionOf(t));
    const t = new Thing(kind, { Count: () => all().length }, { Find: (label, _s, type) => (typeof label === 'function' ? list().find(label) : positionOf(all().find(x => x.comment === label && (!type || isBuy(type) === (x.type % 2 === 0))) ?? null)) ?? null, FindAll: (label, _s, type) => new List(all().filter(x => x.comment === label && (!type || isBuy(type) === (x.type % 2 === 0))).map(positionOf)), Count: f => list().filter(f ?? (() => true)).length, ToList: () => new List(list()), ToArray: () => new List(list()) });
    ['Where', 'FirstOrDefault', 'LastOrDefault', 'First', 'Last', 'Any', 'All', 'Sum', 'Select', 'OrderBy', 'OrderByDescending', 'Max', 'Min', 'Average'].forEach(x => t.calls.set(x, (f?: any) => { const l = new List(['Sum', 'Max', 'Min', 'Average'].includes(x) && f ? list().map(f) : list()); return machine.plainCall(l, x, ['Sum', 'Max', 'Min', 'Average'].includes(x) || !f ? [] : [f]); }));
    t.items = list;
    t.at = k => list()[n(k)];
    (['Opened', 'Closed', 'Modified', 'Filled', 'Cancelled', 'Created'] as const).forEach(x => { t.get.set(x, () => null); t.set.set(x, f => { handlers.set(`${kind}.${x}`, f); }); });
    return t;
  };
  const handlers = new Map<string, (arg: any) => void>();
  const openOnes = group('Positions', () => account.open.filter(t => t.lot)); const pending = group('PendingOrders', () => account.open.filter(t => !t.lot)); const history = group('History', () => account.history);
  names.set('Positions', { type: 'any', get: () => openOnes }); names.set('PendingOrders', { type: 'any', get: () => pending }); names.set('History', { type: 'any', get: () => history });
  account.onClosed = t => { const side = t.type % 2 === 0 ? 1 : -1; handlers.get('Positions.Closed')?.(new Thing('PositionClosedEventArgs', { Position: () => positionOf(t), Reason: () => `PositionCloseReason.${t.closed && t.tp && side * (t.closed.price - t.tp) >= 0 ? 'TakeProfit' : t.closed && t.sl && side * (t.closed.price - t.sl) <= 0 ? 'StopLoss' : 'Closed'}` })); };
  const named = (a: any[], order: string[]): Record<string, any> => { const extra = a[a.length - 1] instanceof Map ? a.pop() as Map<string, any> : null; const out: Record<string, any> = Object.create(null); order.forEach((k, i) => { out[k] = extra?.get(k) ?? a[i]; }); return out; };
  const distance = (v: any) => (v === null || v === undefined || !(n(v) > 0) ? 0 : n(v) * usePips());
  const send = (type: number, from: number, g: Record<string, any>) => { const side = type % 2 === 0 ? 1 : -1; const [sl, tp] = [distance(g.stopLossPips), distance(g.takeProfitPips)]; const id = account.send(type, n(g.volume), from, sl ? from - side * sl : 0, tp ? from + side * tp : 0, 0, String(g.label ?? '')); if (id && type < 2 && handlers.has('Positions.Opened')) handlers.get('Positions.Opened')!(new Thing('PositionOpenedEventArgs', { Position: () => positionOf(account.get(id)) })); return result(id); };
  ['ExecuteMarketOrder', 'ExecuteMarketOrderAsync', 'ExecuteMarketRangeOrder'].forEach(x => fn(x, 'any', (...a) => { const g = named(a, ['tradeType', 'symbolName', 'volume', 'label', 'stopLossPips', 'takeProfitPips', 'comment', 'hasTrailingStop']); if (g.hasTrailingStop === true) notes.add('The trailing stop of cTrader itself (hasTrailingStop) is left out.'); return send(isBuy(g.tradeType) ? 0 : 1, account.price, g); }));
  (['Limit', 'Stop'] as const).forEach((x, k) => [`Place${x}Order`, `Place${x}OrderAsync`].forEach(name => fn(name, 'any', (...a) => { const g = named(a, ['tradeType', 'symbolName', 'volume', 'targetPrice', 'label', 'stopLossPips', 'takeProfitPips']); return send((isBuy(g.tradeType) ? 2 : 3) + k * 2, n(g.targetPrice), g); })));
  const ticket = (x: any) => (x instanceof Thing ? account.get(n(x.get.get('Id')?.())) : null);
  ['ClosePosition', 'ClosePositionAsync'].forEach(x => fn(x, 'any', (pos, volume) => result(account.close(ticket(pos), volume === undefined ? Infinity : n(volume))))); ['CancelPendingOrder', 'CancelPendingOrderAsync'].forEach(x => fn(x, 'any', pos => result(account.remove(ticket(pos))))); ['ModifyPosition', 'ModifyPositionAsync'].forEach(x => fn(x, 'any', (...a) => { const q = a.filter(v => !(v instanceof Map)); return result(account.modify(ticket(q[0]), n(q[q.length > 3 ? 2 : 1] ?? 0), n(q[q.length > 3 ? 3 : 2] ?? 0))); }));

  const fixedGroups = /^(?:MovingAverageType|TradeType|TimeFrame|TimeFrames|LineStyle|PlotType|ChartIconType|DayOfWeek|TimeZones|AccessRights|ScalePrecision|VerticalAlignment|HorizontalAlignment|StaticPosition|Colors?|PositionCloseReason|ErrorCode|PointType|LineStyles|RunningMode|StopTriggerMethod|RoundingMode|ProportionalAmountType)$/;
  const host: Host = {
    language: 'cTrader', isSharp: true, name: x => names.get(x), func: x => funcs.get(x),
    fixed: (of, x) => names.get(`${of}.${x}`) ?? (fixedGroups.test(of) ? { type: 'any', get: () => (/^Colors?$/.test(of) ? x : `${of}.${x}`) } : undefined),
    fixedFunc: (of, x) => funcs.get(`${of}.${x}`) ?? (of === 'Chart' || of === 'ChartObjects' ? { type: 'any', run: (...a) => draw(x, a) } : of === 'Notifications' ? { type: 'void', run: () => undefined } : of === 'Color' ? { type: 'any', run: (...a) => (typeof a[0] === 'string' ? a[0] : 'Gray') } : of === 'Indicators' ? { type: 'any', run: () => { throw unsupported(`cTrader’s ${words(x)} can’t be run yet.`); } } : of === 'TimeSpan' ? { type: 'any', run: v => spanOf(x === 'Parse' ? (() => { const [h, m, s] = String(v).split(':').map(Number); return h * 3600 + m * 60 + (s || 0); })() : n(v) * ({ FromHours: 3600, FromMinutes: 60, FromDays: 86400, FromSeconds: 1 }[x] ?? 1)) } : undefined),
    make: (type: Type, a: any[]) => { if (type.name === 'List') return new List(a[0] instanceof List ? [...a[0].data] : []); if (type.name === 'Dictionary') return dictionary(); if (type.name === 'TimeSpan') return spanOf(n(a[0]) * 3600 + n(a[1]) * 60 + n(a[2] ?? 0)); if (type.name === 'DateTime') return dateOf(Date.UTC(a[0], a[1] - 1, a[2], a[3] ?? 0, a[4] ?? 0) / 1000); return undefined; },
  };
  const machine: Machine = new Machine(program, host);
  const self = machine.create(machine.classNamed(cls.name)!);
  const made: Made = { machine, self, cls, inputs: [] };
  const arg = (f: Field | Class, note: string, name?: string): any => { const x = f.notes.find(y => y.name === note); const a = name ? x?.args.find(y => y.name === name) : x?.args.find(y => !y.name); try { return a ? machine.constant(a.value) : undefined; } catch { return undefined; } };
  const has = (f: Field, note: string) => f.notes.some(x => x.name === note);
  // What it is worked out from is one of the settings
  const asSource = (f: Field) => ['DataSeries'].includes(f.type.name);
  cls.fields.filter(f => has(f, 'Parameter') && asSource(f)).forEach(f => { const asked = String(input.inputs[f.name] ?? 'Close'); self.fields[f.name] = priced[asked] ?? priced.Close; made.inputs.push({ id: f.name, title: String(arg(f, 'Parameter') ?? words(f.name)), kind: 'choice', value: priced[asked] ? asked : 'Close', options: ['Close', 'Open', 'High', 'Low', 'Median', 'Typical', 'Weighted'] }); });
  settings(made, cls.fields.filter(f => has(f, 'Parameter') && !asSource(f)), f => { const v = arg(f, 'Parameter', 'DefaultValue'); return f.type.name === 'MovingAverageType' || machine.enumOf(f.type.name) ? v : v; }, type => (type === 'MovingAverageType' ? TYPES : type === 'TradeType' ? ['TradeType.Buy', 'TradeType.Sell'] : undefined), f => String(arg(f, 'Parameter') ?? ''), input.inputs, f => [arg(f, 'Parameter', 'MinValue'), arg(f, 'Parameter', 'MaxValue')]);
  cls.fields.filter(f => f.type.name === 'TimeFrame' && has(f, 'Parameter')).forEach(f => { self.fields[f.name] = 'TimeFrame.Current'; });
  const outputs = cls.fields.filter(f => has(f, 'Output')).map(f => { const series = own(); self.fields[f.name] = series; return { f, series }; });
  const isOverlay = arg(cls, 'Indicator', 'IsOverlay') === true;
  if (isRobot) {
    notes.add('It gets one look at the open of each candle.');
    isNew = true;
    machine.callOn(self, 'OnStart', []);
    for (let i = 0; i < count && !isStopped; i++) {
      p.at = i; at = i; isNew = true;
      machine.budget.step();
      if (i > 0 && machine.hasMethod(self, 'OnBarClosed')) { at = i - 1; isNew = false; machine.callOn(self, 'OnBarClosed', []); at = i; isNew = true; }
      if (i > 0) machine.callOn(self, 'OnBar', []);
      machine.callOn(self, 'OnTick', []);
      broker.during();
    }
    broker.finish();
  } else {
    machine.callOn(self, 'Initialize', []);
    for (let i = 0; i < count; i++) { p.at = i; at = i; machine.budget.step(); machine.callOn(self, 'Calculate', [i]); }
  }
  const styles: Record<string, LineStyle> = { Histogram: isOverlay ? 'line' : 'histogram', Points: 'circles', DiscontinuousLine: 'line' };
  const lines: CodeLine[] = outputs.map(({ f, series }, k) => ({ id: `l${k}`, title: String(arg(f, 'Output') ?? words(f.name)), color: colorOf(arg(f, 'Output', 'LineColor') ?? arg(f, 'Output', 'Color')) || PALETTE[k % 4], style: styles[String(arg(f, 'Output', 'PlotType') ?? '').replace('PlotType.', '')] ?? 'line', width: Math.min(4, n(arg(f, 'Output', 'Thickness') ?? 1)), onPrice: isOverlay, isHidden: false, shift: 0, values: series.data }));
  const levels = (cls.notes.find(x => x.name === 'Levels')?.args ?? []).map(a => ({ price: n(machine.constant(a.value)), title: '', color: '#787B86' }));
  return finish(words(cls.name), isRobot, isOverlay || isRobot, made.inputs, lines, levels, [...marks.values()].map(m => ({ ...m, at: [...m.at].sort((a, b) => a - b) })), broker, notes);
};
bare(WEB, NINJA, CTRADER);
