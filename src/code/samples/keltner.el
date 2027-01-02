{ Keltner breakout }
[LegacyColorValue = true];
Input: Length(20), NumATRs(1.5), ColorUp(Cyan);
Input: ExitBars(10), StopATR(2);
Var: Avg(0), Shift(0), UpperBand(0), LowerBand(0), MP(0), ATRv(0);
Array: Highs[10](0);
Avg = AverageFC(Close, Length);
ATRv = AvgTrueRange(Length);
Shift = NumATRs * ATRv;
UpperBand = Avg + Shift;
LowerBand = Avg - Shift;
MP = MarketPosition;
If CurrentBar > Length then begin
  If MP <> 1 and Close crosses over UpperBand then Buy ("KeltLE") next bar at UpperBand stop;
  If MP <> -1 and Close < LowerBand then Sell Short ("KeltSE") next bar at market;
  If MP = 1 then begin
    Sell ("ATR stop") next bar at EntryPrice - StopATR * ATRv stop;
    If BarsSinceEntry >= ExitBars then Sell ("Time") next bar at market;
  end;
  If MP = -1 then Buy to Cover ("Cover") next bar at Avg stop;
end;
If Date = 1180101 and Time = 0930 then Print("hi");
