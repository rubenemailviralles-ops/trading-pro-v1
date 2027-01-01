//+------------------------------------------------------------------+
//| Trading Pro for MetaTrader 4                                     |
//| Sends your closed trades to your Trading Pro journal. It only    |
//| reads the account history, and never opens, changes or closes    |
//| a trade.                                                         |
//+------------------------------------------------------------------+
#property copyright "Trading Pro"
#property version   "1.00"
#property strict
#property description "Sends your closed trades to your Trading Pro journal. It never places, changes or closes a trade."

input string Address = "";  // Address from the app
input string Code    = "";  // Code from the app
input int    Days    = 365; // Days of history to send the first time. The Account History tab has to show them too

#define PER_REQUEST 100
#define AGAIN_SECONDS 1800

datetime sent_until = 0;   // closing time of the newest trade that was sent
datetime next_try   = 0;
bool     is_due     = true;

int OnInit()
  {
   if(StringLen(Address) < 10 || StringFind(Code, "|") < 1)
     {
      Show("Copy the address and the code from Trading Pro into the settings of this add-on.");
      return INIT_PARAMETERS_INCORRECT;
     }
   EventSetTimer(5);
   Show("Connecting");
   return INIT_SUCCEEDED;
  }

void OnDeinit(const int reason)
  {
   EventKillTimer();
   Comment("");
  }

/// MetaTrader 4 does not tell when a trade closes, so the number of closed trades is watched.
int known_orders = -1;
void OnTick() { }

void OnTimer()
  {
   if(OrdersHistoryTotal() != known_orders)
     {
      known_orders = OrdersHistoryTotal();
      is_due = true;
     }
   if(!TerminalInfoInteger(TERMINAL_CONNECTED) || AccountInfoInteger(ACCOUNT_LOGIN) == 0)
      return;
   if(TimeLocal() < next_try && !is_due)
      return;
   is_due = false;
   // Also now and then on its own, in case the history arrived late
   next_try = TimeLocal() + (SendNew() ? AGAIN_SECONDS : 60);
  }

void Show(const string text) { Comment("Trading Pro: " + text); }

//--- JSON -----------------------------------------------------------
string Quoted(string text)
  {
   StringReplace(text, "\\", "\\\\");
   StringReplace(text, "\"", "\\\"");
   return "\"" + text + "\"";
  }

string Number(const double value, const int digits = 8) { return DoubleToString(value, digits); }

//--- Reading the history --------------------------------------------

/// The selected order as JSON.
string ReadOrder()
  {
   int digits = (int)MarketInfo(OrderSymbol(), MODE_DIGITS);
   if(digits <= 0)
      digits = 8;
   double costs = OrderCommission() + OrderSwap();
   return "{\"id\":" + Quoted(IntegerToString(OrderTicket())) + ",\"symbol\":" + Quoted(OrderSymbol())
          + ",\"side\":" + (OrderType() == OP_BUY ? "\"long\"" : "\"short\"")
          + ",\"size\":" + Number(OrderLots()) + ",\"entry\":" + Number(OrderOpenPrice(), digits) + ",\"exit\":" + Number(OrderClosePrice(), digits)
          + ",\"opened\":" + IntegerToString((long)OrderOpenTime()) + ",\"closed\":" + IntegerToString((long)OrderCloseTime())
          + ",\"stop\":0,\"lastStop\":" + Number(OrderStopLoss(), digits) + ",\"target\":" + Number(OrderTakeProfit(), digits)
          + ",\"profit\":" + Number(OrderProfit() + costs, 2) + ",\"costs\":" + Number(-costs, 2)
          + ",\"currency\":" + Quoted(AccountCurrency())
          + ",\"offset\":" + IntegerToString(ServerOffset()) + "}";
  }

/// Hours that the broker's clock is ahead of UTC.
long ServerOffset()
  {
   return (long)MathRound((double)(TimeCurrent() - TimeGMT()) / 3600.0);
  }

bool SendNew()
  {
   datetime from = sent_until > 0 ? sent_until - 86400 : TimeCurrent() - (datetime)Days * 86400;
   string batch = "";
   int in_batch = 0, total = OrdersHistoryTotal();
   datetime newest = sent_until;
   bool has_sent = false;
   for(int i = 0; i < total; i++)
     {
      if(OrderSelect(i, SELECT_BY_POS, MODE_HISTORY) && OrderType() <= OP_SELL && OrderCloseTime() > 0 && OrderCloseTime() >= from)
        {
         batch += (in_batch > 0 ? "," : "") + ReadOrder();
         in_batch++;
         if(OrderCloseTime() > newest)
            newest = OrderCloseTime();
        }
      if(in_batch == PER_REQUEST || (i == total - 1 && in_batch > 0))
        {
         if(!Post(batch))
            return false;
         has_sent = true;
         batch = "";
         in_batch = 0;
        }
     }
   if(!has_sent && sent_until == 0 && !Post("")) // shows at once whether the code works
      return false;
   sent_until = newest;
   Show("connected. Your closed trades go to your journal. Last checked " + TimeToString(TimeLocal(), TIME_DATE | TIME_MINUTES));
   return true;
  }

//--- Sending --------------------------------------------------------
bool Post(const string trades)
  {
   string parts[];
   StringSplit(Code, '|', parts); // the public key of the storage, and the secret of this connection
   string address = Address;
   while(StringSubstr(address, StringLen(address) - 1) == "/")
      address = StringSubstr(address, 0, StringLen(address) - 1);
   string body = "{\"code\":" + Quoted(parts[1]) + ",\"account\":" + Quoted(IntegerToString(AccountInfoInteger(ACCOUNT_LOGIN))) + ",\"trades\":[" + trades + "]}";
   char data[], answer[];
   int size = StringToCharArray(body, data, 0, WHOLE_ARRAY, CP_UTF8);
   ArrayResize(data, size - 1); // without the zero at the end
   string answer_headers;
   ResetLastError();
   int status = WebRequest("POST", address + "/rest/v1/rpc/metatrader_push", "Content-Type: application/json\r\napikey: " + parts[0] + "\r\n", 15000, data, answer, answer_headers);
   if(status >= 200 && status < 300)
      return true;
   if(status == -1)
      Show(GetLastError() == 4060 ? "not allowed to connect yet. Open Tools, Options, Expert Advisors, tick Allow WebRequest for listed URL and add " + address : "could not connect. It tries again in a minute.");
   else if(status == 401 || status == 403)
      Show("the code is not right any more. Copy a new one from the app.");
   else
      Show("the trades could not be sent (" + IntegerToString(status) + "). It tries again in a minute.");
   PrintFormat("Trading Pro: status %d, error %d, %s", status, GetLastError(), CharArrayToString(answer, 0, WHOLE_ARRAY, CP_UTF8));
   return false;
  }
