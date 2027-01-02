import type { LanguageId } from './types';

export interface Language {
  id: LanguageId;
  /** What people call it, with the platform that they know it from */
  name: string;
  short: string;
  hint: string;
  example: string;
  /** Whether the code says itself where its lines belong */
  saysPlace: boolean;
  /** Works on all candles at once, so that it can look at later ones without meaning to */
  isWhole: boolean;
}

/** The languages that the app can run, the best known first. */
export const LANGUAGES: Language[] = [
  {
    id: 'pine', name: 'Pine Script (TradingView)', short: 'Pine Script', saysPlace: true, isWhole: false, hint: 'Indicators and strategies, versions 1 to 6.',
    example: `//@version=5
strategy("EMA cross", overlay=true)
fast = ta.ema(close, input.int(9, "Fast"))
slow = ta.ema(close, input.int(21, "Slow"))
plot(fast, "Fast", color.blue)
plot(slow, "Slow", color.orange)
if ta.crossover(fast, slow)
    strategy.entry("Long", strategy.long)
if ta.crossunder(fast, slow)
    strategy.entry("Short", strategy.short)`,
  },
  {
    id: 'mql4', name: 'MQL4 (MetaTrader 4)', short: 'MQL4', saysPlace: true, isWhole: true, hint: 'The .mq4 file of an indicator or expert advisor. An .ex4 file has no code to read.',
    example: `#property indicator_chart_window
#property indicator_buffers 1
#property indicator_color1 DodgerBlue
input int Length = 20;
double Line[];
int OnInit() { SetIndexBuffer(0, Line); SetIndexLabel(0, "Average"); return(INIT_SUCCEEDED); }
int OnCalculate(const int rates_total, const int prev_calculated, const datetime &time[], const double &open[], const double &high[],
                const double &low[], const double &close[], const long &tick_volume[], const long &volume[], const int &spread[])
{
   for (int i = 0; i < rates_total - Length; i++) Line[i] = iMA(NULL, 0, Length, 0, MODE_EMA, PRICE_CLOSE, i);
   return(rates_total);
}`,
  },
  {
    id: 'mql5', name: 'MQL5 (MetaTrader 5)', short: 'MQL5', saysPlace: true, isWhole: true, hint: 'The .mq5 file of an indicator or expert advisor. An .ex5 file has no code to read.',
    example: `#include <Trade/Trade.mqh>
input int Fast = 9;
input int Slow = 21;
CTrade trade;
int fast, slow;
int OnInit() { fast = iMA(_Symbol, _Period, Fast, 0, MODE_EMA, PRICE_CLOSE); slow = iMA(_Symbol, _Period, Slow, 0, MODE_EMA, PRICE_CLOSE); return INIT_SUCCEEDED; }
void OnTick()
{
   double f[], s[];
   ArraySetAsSeries(f, true); ArraySetAsSeries(s, true);
   if (CopyBuffer(fast, 0, 0, 3, f) < 3 || CopyBuffer(slow, 0, 0, 3, s) < 3) return;
   if (f[1] > s[1] && f[2] <= s[2]) { trade.PositionClose(_Symbol); trade.Buy(0.1); }
   if (f[1] < s[1] && f[2] >= s[2]) { trade.PositionClose(_Symbol); trade.Sell(0.1); }
}`,
  },
  {
    id: 'python', name: 'Python', short: 'Python', saysPlace: false, isWhole: true, hint: 'With numpy, pandas, TA-Lib, pandas-ta, backtesting.py, Backtrader or Freqtrade. Your candles are in df.',
    example: `import pandas as pd

fast = df['close'].ewm(span=9, adjust=False).mean()
slow = df['close'].ewm(span=21, adjust=False).mean()

plot(fast, 'Fast')
plot(slow, 'Slow')
buy((fast > slow) & (fast.shift(1) <= slow.shift(1)))
sell((fast < slow) & (fast.shift(1) >= slow.shift(1)))`,
  },
  {
    id: 'javascript', name: 'JavaScript', short: 'JavaScript', saysPlace: false, isWhole: true, hint: 'Plain JavaScript or a Tradovate indicator. Your candles are in candles, close, high and so on.',
    example: `const fast = ta.ema(close, 9);
const slow = ta.ema(close, 21);

plot(fast, 'Fast');
plot(slow, 'Slow');
buy(close.map((_, i) => fast[i] > slow[i] && fast[i - 1] <= slow[i - 1]));
sell(close.map((_, i) => fast[i] < slow[i] && fast[i - 1] >= slow[i - 1]));`,
  },
  {
    id: 'ninjascript', name: 'NinjaScript (NinjaTrader 8)', short: 'NinjaScript', saysPlace: true, isWhole: false, hint: 'The C# code of an indicator or strategy from the NinjaScript editor.',
    example: `public class EmaCross : Strategy
{
    private EMA fast, slow;
    protected override void OnStateChange()
    {
        if (State == State.SetDefaults) { Name = "EMA cross"; Calculate = Calculate.OnBarClose; }
        else if (State == State.DataLoaded) { fast = EMA(9); slow = EMA(21); AddChartIndicator(fast); AddChartIndicator(slow); }
    }
    protected override void OnBarUpdate()
    {
        if (CurrentBar < 21) return;
        if (CrossAbove(fast, slow, 1)) EnterLong();
        if (CrossBelow(fast, slow, 1)) EnterShort();
    }
}`,
  },
  {
    id: 'ctrader', name: 'C# (cTrader)', short: 'cTrader', saysPlace: true, isWhole: false, hint: 'The C# code of an indicator or cBot.',
    example: `[Indicator(IsOverlay = true)]
public class TwoAverages : Indicator
{
    [Parameter("Fast", DefaultValue = 9)] public int Fast { get; set; }
    [Parameter("Slow", DefaultValue = 21)] public int Slow { get; set; }
    [Output("Fast", LineColor = "DodgerBlue")] public IndicatorDataSeries FastLine { get; set; }
    [Output("Slow", LineColor = "Orange")] public IndicatorDataSeries SlowLine { get; set; }
    private ExponentialMovingAverage fast, slow;
    protected override void Initialize()
    {
        fast = Indicators.ExponentialMovingAverage(Bars.ClosePrices, Fast);
        slow = Indicators.ExponentialMovingAverage(Bars.ClosePrices, Slow);
    }
    public override void Calculate(int index) { FastLine[index] = fast.Result[index]; SlowLine[index] = slow.Result[index]; }
}`,
  },
  {
    id: 'thinkscript', name: 'thinkScript (thinkorswim)', short: 'thinkScript', saysPlace: true, isWhole: false, hint: 'Studies and strategies.',
    example: `input fastLength = 9;
input slowLength = 21;
plot Fast = ExpAverage(close, fastLength);
plot Slow = ExpAverage(close, slowLength);
AddOrder(OrderType.BUY_AUTO, Fast crosses above Slow);
AddOrder(OrderType.SELL_AUTO, Fast crosses below Slow);`,
  },
  {
    id: 'easylanguage', name: 'EasyLanguage (TradeStation, MultiCharts)', short: 'EasyLanguage', saysPlace: false, isWhole: false, hint: 'Indicators, strategies and signals, PowerLanguage too.',
    example: `inputs: FastLength(9), SlowLength(21);
variables: Fast(0), Slow(0);
Fast = XAverage(Close, FastLength);
Slow = XAverage(Close, SlowLength);
if Fast crosses over Slow then buy next bar at market;
if Fast crosses under Slow then sellshort next bar at market;`,
  },
  {
    id: 'afl', name: 'AFL (AmiBroker)', short: 'AFL', saysPlace: false, isWhole: true, hint: 'Formulas with Plot, Buy, Sell, Short and Cover.',
    example: `fast = EMA(C, Param("Fast", 9, 2, 50));
slow = EMA(C, Param("Slow", 21, 5, 200));
Plot(fast, "Fast", colorBlue);
Plot(slow, "Slow", colorOrange);
Buy = Cover = Cross(fast, slow);
Sell = Short = Cross(slow, fast);`,
  },
  {
    id: 'probuilder', name: 'ProBuilder (ProRealTime)', short: 'ProBuilder', saysPlace: false, isWhole: false, hint: 'Indicators and ProOrder systems.',
    example: `fast = ExponentialAverage[9](close)
slow = ExponentialAverage[21](close)
IF fast CROSSES OVER slow THEN
  BUY 1 CONTRACT AT MARKET
ENDIF
IF fast CROSSES UNDER slow THEN
  SELLSHORT 1 CONTRACT AT MARKET
ENDIF`,
  },
  {
    id: 'metastock', name: 'MetaStock formula', short: 'MetaStock', saysPlace: false, isWhole: false, hint: 'Formulas of the Indicator Builder.',
    example: `fast := Mov(C, 9, E);
slow := Mov(C, 21, E);
fast;
slow;`,
  },
];
export const languageOf = (id: LanguageId): Language => LANGUAGES.find(l => l.id === id)!;
export const isLanguage = (id: unknown): id is LanguageId => LANGUAGES.some(l => l.id === id);

const SIGNS: [LanguageId, RegExp, number][] = [
  ['pine', /\/\/\s*@version\s*=/, 9], ['pine', /^\s*(?:indicator|study|strategy|library)\s*\(/m, 5], ['pine', /\b(?:ta|strategy|input|color|math|request)\.\w+/, 2], ['pine', /:=/, 1], ['pine', /\bplotshape\s*\(|\bbgcolor\s*\(/, 3],
  ['mql5', /\bCopyBuffer\s*\(|\bCTrade\b|PLOT_|\bINDICATOR_DATA\b|\bMqlTradeRequest\b/, 6], ['mql5', /ENUM_TIMEFRAMES/, 2], ['mql5', /#property\s+(?:indicator_\w+|strict|copyright|script_show_inputs)|\bOnCalculate\s*\(|\bOnTick\s*\(|\bOnInit\s*\(/, 4],
  ['mql4', /#property\s+(?:indicator_\w+|strict|copyright)|\bOnCalculate\s*\(|\bOnTick\s*\(/, 4], ['mql4', /\bOrderSend\s*\([^;]*(?:Ask|Bid)|\bIndicatorCounted\s*\(|\bint\s+start\s*\(|\bSetIndexStyle\s*\(|\bextern\s+(?:int|double|bool)|\bMarketInfo\s*\(|\bOrderSelect\s*\(|\bSetIndexLabel\s*\(|\bClose\[/, 5],
  ['ninjascript', /\bOnStateChange\s*\(|NinjaTrader|\bOnBarUpdate\s*\(/, 9], ['ctrader', /\bcAlgo\b|\[Indicator\b|\[Robot\b|\bIndicatorDataSeries\b|ExecuteMarketOrder/, 9],
  ['python', /^\s*(?:import|from)\s+\w[\w.]*(?:\s+import|\s+as|\s*$)/m, 5], ['python', /^\s*def\s+\w+\s*\(.*\)\s*(?:->.*)?:/m, 5], ['python', /\bdf\[['"]/, 4],
  ['javascript', /\b(?:const|let)\s+[\w{[]+.*=|=>|\bfunction\s*\w*\s*\(|module\.exports|require\(/, 4],
  ['thinkscript', /\bAddOrder\s*\(|\bdeclare\s+(?:lower|upper)|\bdef\s+\w+\s*=|^\s*input\s+\w+\s*=.*;/m, 5], ['thinkscript', /^\s*plot\s+\w+\s*=/m, 5],
  ['easylanguage', /^\s*(?:inputs?|variables?|vars?)\s*:/im, 6], ['easylanguage', /\bnext\s+bar\b|\bplot1\s*\(/i, 4],
  ['afl', /\b_SECTION_BEGIN\b|\bParam\s*\(|\bcolor[A-Z]\w+\b.*\)\s*;|\bApplyStop\s*\(/, 5], ['afl', /^\s*(?:Buy|Sell|Short|Cover)\s*=/m, 4],
  ['probuilder', /\b(?:Average|ExponentialAverage|RSI|MACD)\s*\[[^\]]+\]\s*\(|\bCROSSES\s+(?:OVER|UNDER)\b|\bENDIF\b|\bDEFPARAM\b/i, 5], ['probuilder', /^\s*RETURN\b/im, 1],
  ['metastock', /\bMov\s*\(|\bInput\s*\(\s*"|\b\w+\s*:=.*;/, 4], ['metastock', /\bHHV\s*\(|\bLLV\s*\(/, 2],
];

/** The language that code looks like, or null when it could be several. */
export const guessLanguage = (text: string): LanguageId | null => {
  const scores = new Map<LanguageId, number>();
  SIGNS.forEach(([id, sign, points]) => { if (sign.test(text)) scores.set(id, (scores.get(id) ?? 0) + points); });
  const [first, second] = [...scores].sort((a, b) => b[1] - a[1]);
  return first && first[1] >= 4 && first[1] > (second?.[1] ?? 0) ? first[0] : null;
};
