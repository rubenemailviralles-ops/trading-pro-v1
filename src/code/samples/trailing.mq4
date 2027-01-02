#property strict
input double Lots = 0.1;
input int StopLoss = 500; // points
input int TakeProfit = 1000;
input int TrailingStop = 300;
input int MagicNumber = 12345;
input int FastMA = 10, SlowMA = 30;
datetime lastBar = 0;
int OnInit(){ return(INIT_SUCCEEDED); }
void OnDeinit(const int reason){ Comment(""); }
bool NewBar(){ if (Time[0] != lastBar) { lastBar = Time[0]; return true; } return false; }
int CountOrders(int type){ int c = 0; for (int i = OrdersTotal() - 1; i >= 0; i--) { if (!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue; if (OrderSymbol() != Symbol() || OrderMagicNumber() != MagicNumber) continue; if (OrderType() == type) c++; } return c; }
void CloseAll(int type){ for (int i = OrdersTotal()-1; i >= 0; i--) if (OrderSelect(i, SELECT_BY_POS) && OrderMagicNumber() == MagicNumber && OrderType() == type) { bool ok = OrderClose(OrderTicket(), OrderLots(), type == OP_BUY ? Bid : Ask, 3, clrRed); if (!ok) Print("err ", GetLastError()); } }
void Trail(){
  for (int i = 0; i < OrdersTotal(); i++) { if (!OrderSelect(i, SELECT_BY_POS, MODE_TRADES)) continue;
    if (OrderType() == OP_BUY && Bid - OrderOpenPrice() > TrailingStop*Point*100 && (OrderStopLoss() < Bid - TrailingStop*Point*100 || OrderStopLoss()==0)) OrderModify(OrderTicket(), OrderOpenPrice(), Bid - TrailingStop*Point*100, OrderTakeProfit(), 0, clrGreen);
    if (OrderType() == OP_SELL && OrderOpenPrice() - Ask > TrailingStop*Point*100 && (OrderStopLoss() > Ask + TrailingStop*Point*100 || OrderStopLoss()==0)) OrderModify(OrderTicket(), OrderOpenPrice(), Ask + TrailingStop*Point*100, OrderTakeProfit(), 0, clrRed); } }
void OnTick(){
  Trail(); if (!NewBar()) return;
  double f1 = iMA(NULL,0,FastMA,0,MODE_EMA,PRICE_CLOSE,1), f2 = iMA(NULL,0,FastMA,0,MODE_EMA,PRICE_CLOSE,2);
  double s1 = iMA(NULL,0,SlowMA,0,MODE_EMA,PRICE_CLOSE,1), s2 = iMA(NULL,0,SlowMA,0,MODE_EMA,PRICE_CLOSE,2);
  if (f1 > s1 && f2 <= s2) { CloseAll(OP_SELL); if (CountOrders(OP_BUY) == 0) int t = OrderSend(Symbol(), OP_BUY, Lots, Ask, 3, Ask - StopLoss*Point*100, Ask + TakeProfit*Point*100, "buy", MagicNumber, 0, clrBlue); }
  if (f1 < s1 && f2 >= s2) { CloseAll(OP_BUY); if (CountOrders(OP_SELL) == 0) int t2 = OrderSend(Symbol(), OP_SELL, Lots, Bid, 3, Bid + StopLoss*Point*100, Bid - TakeProfit*Point*100, "sell", MagicNumber, 0, clrRed); }
}
