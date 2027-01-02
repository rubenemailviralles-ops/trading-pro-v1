#include <Trade\Trade.mqh>
#include <Trade\PositionInfo.mqh>
enum ENUM_MODE { MODE_TREND = 0, /* Trend */ MODE_REVERT = 1 };
input group "Signals"
input ENUM_MODE Mode = MODE_TREND;
input int RsiPeriod = 14;
input double Lower = 30, Upper = 70;
input double RiskPercent = 1.0;
class CSignal
  {
private:
   int m_handle; double m_buf[];
public:
   CSignal(void) : m_handle(INVALID_HANDLE) {}
   ~CSignal(void) { if (m_handle != INVALID_HANDLE) IndicatorRelease(m_handle); }
   bool Init(string sym, ENUM_TIMEFRAMES tf, int period) { m_handle = iRSI(sym, tf, period, PRICE_CLOSE); ArraySetAsSeries(m_buf, true); return m_handle != INVALID_HANDLE; }
   int Check(double lo, double hi) { if (CopyBuffer(m_handle, 0, 1, 2, m_buf) != 2) return 0; if (m_buf[1] < lo && m_buf[0] >= lo) return 1; if (m_buf[1] > hi && m_buf[0] <= hi) return -1; return 0; }
  };
CSignal sig; CTrade trade; CPositionInfo pos; int atr;
int OnInit() { trade.SetExpertMagicNumber(77); atr = iATR(_Symbol, PERIOD_CURRENT, 14); if (!sig.Init(_Symbol, _Period, RsiPeriod)) return INIT_FAILED; return INIT_SUCCEEDED; }
double LotsFor(double dist) { double money = AccountInfoDouble(ACCOUNT_BALANCE) * RiskPercent / 100.0; double tv = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_VALUE), ts = SymbolInfoDouble(_Symbol, SYMBOL_TRADE_TICK_SIZE); double step = SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_STEP); double lots = MathFloor(money / (dist / ts * tv) / step) * step; return MathMax(lots, SymbolInfoDouble(_Symbol, SYMBOL_VOLUME_MIN)); }
void OnTick() {
   static datetime prev; datetime now = iTime(_Symbol, _Period, 0); if (now == prev) return; prev = now;
   int s = sig.Check(Lower, Upper); if (Mode == MODE_REVERT) s = -s;
   double a[1]; if (CopyBuffer(atr, 0, 1, 1, a) < 1) return;
   double ask = SymbolInfoDouble(_Symbol, SYMBOL_ASK), bid = SymbolInfoDouble(_Symbol, SYMBOL_BID);
   for (int i = PositionsTotal() - 1; i >= 0; i--) { if (!pos.SelectByIndex(i)) continue; if (pos.Magic() != 77) continue; if ((s > 0 && pos.PositionType() == POSITION_TYPE_SELL) || (s < 0 && pos.PositionType() == POSITION_TYPE_BUY)) trade.PositionClose(pos.Ticket()); }
   if (s > 0 && !PositionSelect(_Symbol)) trade.Buy(LotsFor(a[0] * 2), _Symbol, ask, NormalizeDouble(ask - a[0] * 2, _Digits), NormalizeDouble(ask + a[0] * 4, _Digits), "rsi");
   else if (s < 0 && !PositionSelect(_Symbol)) trade.Sell(LotsFor(a[0] * 2), _Symbol, bid, bid + a[0] * 2, bid - a[0] * 4);
}
