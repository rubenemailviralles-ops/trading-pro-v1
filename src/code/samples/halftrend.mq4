//+------------------------------------------------------------------+
//|                                                 HalfTrend style |
//+------------------------------------------------------------------+
#property copyright "x"
#property strict
#property indicator_chart_window
#property indicator_buffers 4
#property indicator_color1 clrBlue
#property indicator_color2 clrRed
#property indicator_width1 2
extern int    Amplitude = 2;
extern ENUM_TIMEFRAMES TF = PERIOD_CURRENT;
extern bool   ShowArrows = true;
double up[], down[], arrUp[], arrDn[], trend[];
int init()
{
   IndicatorBuffers(5);
   SetIndexBuffer(0, up); SetIndexStyle(0, DRAW_LINE);
   SetIndexBuffer(1, down); SetIndexStyle(1, DRAW_LINE);
   SetIndexBuffer(2, arrUp); SetIndexStyle(2, DRAW_ARROW, 0, 1); SetIndexArrow(2, 233); SetIndexLabel(2, "Buy");
   SetIndexBuffer(3, arrDn); SetIndexStyle(3, DRAW_ARROW, 0, 1); SetIndexArrow(3, 234); SetIndexLabel(3, "Sell");
   SetIndexBuffer(4, trend);
   SetIndexEmptyValue(0, 0.0); SetIndexEmptyValue(1, 0.0);
   IndicatorShortName("HalfTrend " + IntegerToString(Amplitude));
   return(0);
}
int start()
{
   int counted = IndicatorCounted();
   if (counted < 0) return(-1);
   if (counted > 0) counted--;
   int limit = MathMin(Bars - counted, Bars - Amplitude - 101);
   static double maxlow = 0, minhigh = 0; static int next = 0;
   if (counted == 0) { maxlow = Low[Bars-1]; minhigh = High[Bars-1]; next = 0; }
   for (int i = limit; i >= 0; i--)
   {
      double lo = iLow(Symbol(), Period(), iLowest(Symbol(), Period(), MODE_LOW, Amplitude, i));
      double hi = iHigh(NULL, 0, iHighest(NULL, 0, MODE_HIGH, Amplitude, i));
      double lma = NormalizeDouble(iMA(NULL, 0, Amplitude, 0, MODE_SMA, PRICE_LOW, i), Digits());
      double hma = NormalizeDouble(iMA(NULL, 0, Amplitude, 0, MODE_SMA, PRICE_HIGH, i), Digits());
      trend[i] = trend[i+1];
      double atr = iATR(Symbol(), 0, 100, i) / 2;
      if (next == 1) { maxlow = MathMax(lo, maxlow); if (hma < maxlow && Close[i] < Low[i+1]) { trend[i] = 1.0; next = 0; minhigh = hi; } }
      if (next == 0) { minhigh = MathMin(hi, minhigh); if (lma > minhigh && Close[i] > High[i+1]) { trend[i] = 0.0; next = 1; maxlow = lo; } }
      up[i] = 0.0; down[i] = 0.0; arrUp[i] = EMPTY_VALUE; arrDn[i] = EMPTY_VALUE;
      if (trend[i] == 0.0)
      {
         if (trend[i+1] != 0.0) { up[i] = down[i+1]; if (ShowArrows) arrUp[i] = up[i] - atr; }
         else up[i] = (i == Bars-1 || up[i+1] == 0.0) ? maxlow : MathMax(maxlow, up[i+1]);
      }
      else
      {
         if (trend[i+1] != 1.0) { down[i] = up[i+1]; if (ShowArrows) arrDn[i] = down[i] + atr; }
         else down[i] = (i == Bars-1 || down[i+1] == 0.0) ? minhigh : MathMin(minhigh, down[i+1]);
      }
   }
   return(0);
}
