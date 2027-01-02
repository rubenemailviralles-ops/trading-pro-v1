using System; using System.Linq; using cAlgo.API; using cAlgo.API.Indicators; using cAlgo.API.Internals;
namespace cAlgo.Robots
{
    [Robot(TimeZone = TimeZones.UTC, AccessRights = AccessRights.None)]
    public class MacdRsi : Robot
    {
        [Parameter("Instance Name", DefaultValue = "001")] public string InstanceName { get; set; }
        [Parameter("Lot Size", DefaultValue = 0.1, MinValue = 0.01, Step = 0.01)] public double LotSize { get; set; }
        [Parameter("Source")] public DataSeries Source { get; set; }
        [Parameter("Stop ATR", DefaultValue = 2.0)] public double StopAtr { get; set; }
        private MacdCrossOver macd; private RelativeStrengthIndex rsi; private AverageTrueRange atr;
        protected override void OnStart() { macd = Indicators.MacdCrossOver(26, 12, 9); rsi = Indicators.RelativeStrengthIndex(Source, 14); atr = Indicators.AverageTrueRange(14, MovingAverageType.Exponential); Positions.Closed += OnClosed; }
        private void OnClosed(PositionClosedEventArgs args) { Print("Closed {0}", args.Position.GrossProfit); }
        protected override void OnBar()
        {
            var longPosition = Positions.Find(InstanceName, SymbolName, TradeType.Buy);
            var shorts = Positions.FindAll(InstanceName, SymbolName).Where(p => p.TradeType == TradeType.Sell).ToArray();
            double stop = Math.Round(atr.Result.LastValue * StopAtr / Symbol.PipSize, 1);
            var volume = Symbol.NormalizeVolumeInUnits(Symbol.QuantityToVolumeInUnits(LotSize), RoundingMode.ToNearest);
            if (macd.MACD.HasCrossedAbove(macd.Signal, 1) && rsi.Result.Last(1) < 60)
            {
                foreach (var p in shorts) ClosePosition(p);
                if (longPosition == null) ExecuteMarketOrder(TradeType.Buy, SymbolName, volume, InstanceName, stop, stop * 2);
            }
            else if (macd.MACD.HasCrossedBelow(macd.Signal, 1))
            {
                if (longPosition != null) longPosition.Close();
                if (shorts.Length == 0) { var r = ExecuteMarketOrder(TradeType.Sell, SymbolName, volume, InstanceName, stop, null); if (!r.IsSuccessful) Print(r.Error); }
            }
        }
    }
}
