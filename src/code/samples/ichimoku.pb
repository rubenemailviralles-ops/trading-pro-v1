// PRC_Ichimoku breakout
DEFPARAM CumulateOrders = False
DEFPARAM FLATBEFORE = 090000
N = 1
Tenkan = (highest[9](high)+lowest[9](low))/2
Kijun = (highest[26](high)+lowest[26](low))/2
SenkouA = (Tenkan[26]+Kijun[26])/2
SenkouB = (highest[52](high[26])+lowest[52](low[26]))/2
atr = AverageTrueRange[14](close)
ONCE lastTrade = 0
IF NOT LongOnMarket AND Tenkan CROSSES OVER Kijun AND close > MAX(SenkouA, SenkouB) THEN
 BUY N CONTRACTS AT MARKET
 SET STOP LOSS 2*atr
 SET TARGET PROFIT 4*atr
ENDIF
IF LongOnMarket AND Tenkan CROSSES UNDER Kijun THEN
 SELL AT MARKET
ENDIF
IF NOT ShortOnMarket AND Tenkan CROSSES UNDER Kijun AND close < MIN(SenkouA,SenkouB) THEN
 SELLSHORT N CONTRACTS AT MARKET
ENDIF
IF ShortOnMarket AND close > Kijun + atr THEN
 EXITSHORT AT MARKET
ENDIF
