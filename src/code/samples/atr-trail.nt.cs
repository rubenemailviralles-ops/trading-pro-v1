#region Using declarations
using System;
using System.Collections.Generic;
using System.ComponentModel;
using System.ComponentModel.DataAnnotations;
using System.Linq;
using NinjaTrader.Cbi;
using NinjaTrader.NinjaScript.Indicators;
using NinjaTrader.NinjaScript.DrawingTools;
#endregion
namespace NinjaTrader.NinjaScript.Strategies
{
	public class AtrTrail : Strategy
	{
		private ATR atr; private Bollinger bb; private RSI rsi;
		private double trail = 0; private int tradesToday = 0; private bool wasLong;
		private Series<double> trendSeries;
		protected override void OnStateChange()
		{
			if (State == State.SetDefaults)
			{
				Description = @"Bollinger reversal with ATR trail"; Name = "AtrTrail"; Calculate = Calculate.OnBarClose; EntriesPerDirection = 1; EntryHandling = EntryHandling.AllEntries;
				IsExitOnSessionCloseStrategy = true; ExitOnSessionCloseSeconds = 30; BarsRequiredToTrade = 20;
				AtrPeriod = 14; AtrMult = 2.5; RsiLow = 35;
			}
			else if (State == State.Configure) { SetProfitTarget("Long", CalculationMode.Ticks, 80000); }
			else if (State == State.DataLoaded) { atr = ATR(AtrPeriod); bb = Bollinger(2, 20); rsi = RSI(14, 3); trendSeries = new Series<double>(this, MaximumBarsLookBack.Infinite); AddChartIndicator(bb); }
		}
		protected override void OnBarUpdate()
		{
			if (BarsInProgress != 0 || CurrentBars[0] < BarsRequiredToTrade) return;
			if (Bars.IsFirstBarOfSession) tradesToday = 0;
			trendSeries[0] = Close[0] > SMA(50)[0] ? 1 : -1;
			if (Position.MarketPosition == MarketPosition.Flat)
			{
				trail = 0;
				if (Low[0] <= bb.Lower[0] && rsi.Avg[0] < RsiLow && tradesToday < 3 && trendSeries.Count > 20)
				{ EnterLong(Convert.ToInt32(DefaultQuantity), "Long"); tradesToday++; Draw.ArrowUp(this, "up" + CurrentBar, true, 0, Low[0] - TickSize * 4, Brushes.Lime); }
				else if (High[0] >= bb.Upper[0] && rsi.Avg[0] > 100 - RsiLow) EnterShort("Short");
			}
			else if (Position.MarketPosition == MarketPosition.Long)
			{
				trail = Math.Max(trail, Close[0] - AtrMult * atr[0]);
				ExitLongStopMarket(0, true, Position.Quantity, trail, "Trail", "Long");
			}
			else { if (CrossAbove(Close, bb.Middle, 1)) ExitShort("Mid", "Short"); }
		}
		#region Properties
		[NinjaScriptProperty] [Range(1, int.MaxValue)] [Display(Name="AtrPeriod", Order=1, GroupName="Parameters")]
		public int AtrPeriod { get; set; }
		[NinjaScriptProperty] [Range(0.1, double.MaxValue)] [Display(Name="AtrMult", Order=2, GroupName="Parameters")]
		public double AtrMult { get; set; }
		[NinjaScriptProperty]
		public double RsiLow { get; set; }
		#endregion
	}
}
