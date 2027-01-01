//+------------------------------------------------------------------+
//| Trading Pro for MetaTrader 5                                     |
//| Sends your closed trades to your Trading Pro journal. It only    |
//| reads the account history, and never opens, changes or closes    |
//| a trade.                                                         |
//+------------------------------------------------------------------+
#property copyright "Trading Pro"
#property version   "1.00"
#property description "Sends your closed trades to your Trading Pro journal. It never places, changes or closes a trade."

input string Address = "";  // Address from the app
input string Code    = "";  // Code from the app
input int    Days    = 365; // Days of history to send the first time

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

void OnTrade() { is_due = true; }

void OnTimer()
  {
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

/// One closed position as JSON, or an empty text while part of it is still open.
string ReadPosition(const long id, datetime &closed_at)
  {
   if(!HistorySelectByPosition(id))
      return "";
   double in_size = 0, in_value = 0, out_size = 0, out_value = 0, profit = 0, costs = 0, stop = 0, last_stop = 0, target = 0;
   datetime opened = 0;
   closed_at = 0;
   string symbol = "";
   long type = -1;
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      long kind = HistoryDealGetInteger(deal, DEAL_TYPE);
      if(deal == 0)
         continue;
      costs += HistoryDealGetDouble(deal, DEAL_COMMISSION) + HistoryDealGetDouble(deal, DEAL_SWAP) + HistoryDealGetDouble(deal, DEAL_FEE);
      if(kind != DEAL_TYPE_BUY && kind != DEAL_TYPE_SELL)
         continue;
      long entry = HistoryDealGetInteger(deal, DEAL_ENTRY);
      double size = HistoryDealGetDouble(deal, DEAL_VOLUME);
      double price = HistoryDealGetDouble(deal, DEAL_PRICE);
      datetime at = (datetime)HistoryDealGetInteger(deal, DEAL_TIME);
      profit += HistoryDealGetDouble(deal, DEAL_PROFIT);
      if(entry == DEAL_ENTRY_INOUT)
         return ""; // a netting account turned the position round in one go, which cannot be told apart
      if(entry == DEAL_ENTRY_IN)
        {
         if(type < 0)
           {
            type = kind;
            opened = at;
            symbol = HistoryDealGetString(deal, DEAL_SYMBOL);
            ulong order = (ulong)HistoryDealGetInteger(deal, DEAL_ORDER);
            if(order > 0)
               stop = HistoryOrderGetDouble(order, ORDER_SL);
           }
         in_size += size;
         in_value += size * price;
        }
      else
        {
         out_size += size;
         out_value += size * price;
         if(at > closed_at)
            closed_at = at;
        }
      if(HistoryDealGetDouble(deal, DEAL_SL) > 0)
         last_stop = HistoryDealGetDouble(deal, DEAL_SL);
      if(HistoryDealGetDouble(deal, DEAL_TP) > 0)
         target = HistoryDealGetDouble(deal, DEAL_TP);
     }
   if(type < 0 || in_size <= 0 || out_size < in_size - 0.0000001)
      return "";
   return "{\"id\":" + Quoted(IntegerToString(id)) + ",\"symbol\":" + Quoted(symbol)
          + ",\"side\":" + (type == DEAL_TYPE_BUY ? "\"long\"" : "\"short\"")
          + ",\"size\":" + Number(in_size) + ",\"entry\":" + Number(in_value / in_size) + ",\"exit\":" + Number(out_value / out_size)
          + ",\"opened\":" + IntegerToString((long)opened) + ",\"closed\":" + IntegerToString((long)closed_at)
          + ",\"stop\":" + Number(stop) + ",\"lastStop\":" + Number(last_stop) + ",\"target\":" + Number(target)
          + ",\"profit\":" + Number(profit + costs, 2) + ",\"costs\":" + Number(-costs, 2)
          + ",\"currency\":" + Quoted(AccountInfoString(ACCOUNT_CURRENCY))
          + ",\"offset\":" + IntegerToString(ServerOffset()) + "}";
  }

/// Hours that the broker's clock is ahead of UTC.
long ServerOffset()
  {
   return (long)MathRound((double)(TimeTradeServer() - TimeGMT()) / 3600.0);
  }

bool SendNew()
  {
   datetime from = sent_until > 0 ? sent_until - 86400 : TimeTradeServer() - (datetime)Days * 86400;
   if(!HistorySelect(from, TimeTradeServer() + 86400))
      return false;
   long ids[];
   for(int i = 0; i < HistoryDealsTotal(); i++)
     {
      ulong deal = HistoryDealGetTicket(i);
      long entry = HistoryDealGetInteger(deal, DEAL_ENTRY);
      long id = HistoryDealGetInteger(deal, DEAL_POSITION_ID);
      if(deal == 0 || id == 0 || entry == DEAL_ENTRY_IN)
         continue;
      int count = ArraySize(ids);
      bool is_known = false;
      for(int k = count - 1; k >= 0 && !is_known; k--)
         is_known = ids[k] == id;
      if(!is_known)
        {
         ArrayResize(ids, count + 1, 1000);
         ids[count] = id;
        }
     }
   string batch = "";
   int in_batch = 0, total = ArraySize(ids);
   datetime newest = sent_until;
   for(int i = 0; i < total; i++)
     {
      datetime closed_at = 0;
      string trade = ReadPosition(ids[i], closed_at);
      if(trade != "")
        {
         batch += (in_batch > 0 ? "," : "") + trade;
         in_batch++;
         if(closed_at > newest)
            newest = closed_at;
        }
      if(in_batch == PER_REQUEST || (i == total - 1 && in_batch > 0))
        {
         if(!Post(batch))
            return false;
         batch = "";
         in_batch = 0;
        }
     }
   if(total == 0 && sent_until == 0 && !Post("")) // shows at once whether the code works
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
      Show(GetLastError() == 4014 ? "not allowed to connect yet. Open Tools, Options, Expert Advisors, tick Allow WebRequest for listed URL and add " + address : "could not connect. It tries again in a minute.");
   else if(status == 401 || status == 403)
      Show("the code is not right any more. Copy a new one from the app.");
   else
      Show("the trades could not be sent (" + IntegerToString(status) + "). It tries again in a minute.");
   PrintFormat("Trading Pro: status %d, error %d, %s", status, GetLastError(), CharArrayToString(answer, 0, WHOLE_ARRAY, CP_UTF8));
   return false;
  }
