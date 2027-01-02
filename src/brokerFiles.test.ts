// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';
import { deflateRawSync } from 'node:zlib';
import { BrokerTrade, ImportError, openFile, parseBrokerFile, planImport, UnknownColumns } from './brokerImport';
import { readOption, valueOfPoint } from './brokers/contracts';

// The headings are those the brokers document for their exports. The trades are made up.

const read = (lines: string[]) => parseBrokerFile(lines.join('\n'));
const short = ({ symbol, direction, volume, entryPrice, exitPrice, profit }: BrokerTrade) => [symbol, direction, volume, entryPrice, exitPrice, profit];
const at = (time: number) => new Date(time).toISOString().slice(0, 16);

describe('files with single buys and sells', () => {
  it('joins Webull orders, skips cancelled ones and reads the time zone', () => {
    const file = read([
      'Name,Symbol,Side,Status,Filled,Total Qty,Price,Avg Price,Time-in-Force,Placed Time,Filled Time',
      'Apple,AAPL,Sell,Filled,60,60,@192.00,192.00,DAY,01/14/2026 11:00:00 EST,01/14/2026 11:00:05 EST',
      'Apple,AAPL,Sell,Filled,40,40,@191.00,191.00,DAY,01/14/2026 10:30:00 EST,01/14/2026 10:30:02 EST',
      'Apple,AAPL,Buy,Cancelled,0,100,@180.00,,DAY,01/14/2026 09:40:00 EST,',
      'Apple,AAPL,Buy,Filled,100,100,@190.00,190.00,DAY,01/14/2026 09:35:00 EST,01/14/2026 09:35:01 EST',
      'Tesla,TSLA,Short,Filled,10,10,@400,400.00,DAY,01/15/2026 09:35:00 EST,01/15/2026 09:35:01 EST',
      'Tesla,TSLA,Buy,Filled,10,10,@390,390.00,DAY,01/15/2026 09:45:00 EST,01/15/2026 09:45:01 EST',
    ]);
    expect(file.trades.map(short)).toEqual([['AAPL', 'long', 100, 190, 191.6, 160], ['TSLA', 'short', 10, 400, 390, 100]]);
    expect(file.trades[0]).toMatchObject({ timesAreUtc: true });
    expect(at(file.trades[0].openedAt)).toBe('2026-01-14T14:35');
    expect(file).toMatchObject({ unreadable: 0, fills: { stillOpen: 0, startedEarlier: 0, plainSales: 0 } });
  });

  it('reads Robinhood activity with options, an expiry, dividends and a trade still open', () => {
    const file = read([
      '"Activity Date","Process Date","Settle Date","Instrument","Description","Trans Code","Quantity","Price","Amount"',
      '"5/15/2026","5/15/2026","5/15/2026","AAPL","Option Expiration for AAPL 5/15/2026 Call $280.00","OEXP","1S","",""',
      '"4/22/2026","4/22/2026","4/23/2026","MSFT","Microsoft","Buy","1","$400.00","($400.00)"',
      '"4/21/2026","4/21/2026","4/22/2026","SPY","SPY 4/24/2026 Put $500.00","STC","2","$3.00","$599.90"',
      '"4/20/2026","4/20/2026","4/21/2026","SPY","SPY 4/24/2026 Put $500.00","BTO","2","$2.00","($400.10)"',
      '"4/20/2026","4/20/2026","4/21/2026","AAPL","AAPL 5/15/2026 Call $280.00","STO","1","$3.20","$319.95"',
      '"3/31/2026","3/31/2026","3/31/2026","VOO","Cash Div: 4 shares at 1.81","CDIV","","","$7.24"',
    ]);
    expect(file.trades.map(short)).toEqual([['SPY 24APR26 500P', 'long', 2, 2, 3, 200], ['AAPL 15MAY26 280C', 'short', 1, 3.2, 0, 320]]);
    expect(file.fills!.stillOpen).toBe(1);
    expect(at(file.trades[1].openedAt)).toBe('2026-04-20T12:00');
  });

  it('finds the filled trades in a thinkorswim account statement', () => {
    const file = read([
      'Account Statement for 123 since 1/1/26 through 1/31/26', '',
      'Cash Balance', 'DATE,TIME,TYPE,REF #,DESCRIPTION,Misc Fees,Commissions & Fees,AMOUNT,BALANCE', '1/14/26,09:31:00,TRD,1,BOT +1 /MESH26,,,,1000', '',
      'Account Order History', 'Notes,,Time Placed,Spread,Side,Qty,Pos Effect,Symbol,Exp,Strike,Type,PRICE,,TIF,Status',
      ',,1/14/26 09:30:00,FUTURE,BUY,+9,TO OPEN,/MESH26,MAR 26,,FUTURE,6000,LMT,DAY,CANCELED', '',
      'Account Trade History', ',Exec Time,Spread,Side,Qty,Pos Effect,Symbol,Exp,Strike,Type,Price,Net Price,Order Type',
      ',1/14/26 10:31:00,FUTURE,SELL,-1,TO CLOSE,/MESH26,MAR 26,,FUTURE,6010.00,6010.00,MKT',
      ',1/14/26 09:31:00,FUTURE,BUY,+1,TO OPEN,/MESH26,MAR 26,,FUTURE,6000.00,6000.00,LMT',
      ',1/13/26 10:00:00,VERTICAL,BUY,+1,TO CLOSE,SPY,16 JAN 26,600,CALL,1.00,.50,LMT',
      ',,,SELL,-1,TO CLOSE,SPY,16 JAN 26,605,CALL,.50,CREDIT,',
      ',1/12/26 10:00:00,VERTICAL,SELL,-1,TO OPEN,SPY,16 JAN 26,600,CALL,3.00,1.50,LMT',
      ',,,BUY,+1,TO OPEN,SPY,16 JAN 26,605,CALL,1.50,CREDIT,', '',
      'Profits and Losses', 'Symbol,Description,P/L Open,P/L %,P/L Day,P/L YTD,P/L Diff,Margin Req,Mark Value',
    ]);
    expect(file.trades.map(short)).toEqual(expect.arrayContaining([
      ['/MESH26', 'long', 1, 6000, 6010, 50], ['SPY 16JAN26 600C', 'short', 1, 3, 1, 200], ['SPY 16JAN26 605C', 'long', 1, 1.5, 0.5, -100],
    ]));
    expect(file.trades).toHaveLength(3);
  });

  it('reads an Interactive Brokers statement and Flex report with their costs', () => {
    const statement = read([
      'Statement,Header,Field Name,Field Value', 'Statement,Data,BrokerName,Interactive Brokers',
      'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code',
      'Trades,Data,Order,Stocks,USD,AAPL,"2026-01-14, 09:35:00",100,190,191,-19000,-1,19001,0,100,O',
      'Trades,Data,Order,Stocks,USD,AAPL,"2026-01-14, 10:35:00",-100,192,191,19200,-1.5,-19001,197.5,-100,C;P',
      'Trades,SubTotal,,Stocks,USD,AAPL,,0,,,200,-2.5,0,197.5,0,',
      'Trades,Header,DataDiscriminator,Asset Category,Currency,Symbol,Date/Time,Quantity,T. Price,C. Price,Proceeds,Comm/Fee,Basis,Realized P/L,MTM P/L,Code',
      'Trades,Data,Order,Futures,EUR,XYZH6,"2026-01-15, 09:35:00",-1,500,500,2500,-2,0,0,0,O',
      'Trades,Data,Order,Futures,EUR,XYZH6,"2026-01-15, 09:45:00",1,490,490,-2450,-2,0,46,0,C',
    ]);
    expect(statement).toMatchObject({ format: 'Interactive Brokers', clock: 'newyork' });
    expect(statement.trades.map(short)).toEqual([['AAPL', 'long', 100, 190, 192, 197.5], ['XYZH6', 'short', 1, 500, 490, 46]]);
    expect(statement.trades.map(t => t.currency)).toEqual(['USD', 'EUR']);

    const flex = parseBrokerFile(`<FlexQueryResponse queryName="x" type="AF"><FlexStatements count="1"><FlexStatement accountId="U1"><Trades>
      <Trade assetCategory="OPT" symbol="AAPL  260117C00200000" underlyingSymbol="AAPL" putCall="C" strike="200" expiry="20260117" multiplier="100" currency="USD" dateTime="20260114;093500" quantity="2" tradePrice="1.5" ibCommission="-1.3" buySell="BUY" openCloseIndicator="O" levelOfDetail="EXECUTION" />
      <Trade assetCategory="OPT" symbol="AAPL  260117C00200000" underlyingSymbol="AAPL" putCall="C" strike="200" expiry="20260117" multiplier="100" currency="USD" dateTime="20260114;103500" quantity="-2" tradePrice="2" ibCommission="-1.3" buySell="SELL" openCloseIndicator="C" levelOfDetail="EXECUTION" />
    </Trades></FlexStatement></FlexStatements></FlexQueryResponse>`);
    expect(flex.trades.map(short)).toEqual([['AAPL 17JAN26 200C', 'long', 2, 1.5, 2, 97.4]]);
    expect(at(flex.trades[0].openedAt)).toBe('2026-01-14T14:35');
  });

  it('reads Schwab, Fidelity, Tradovate orders, moomoo, Zerodha and Trading 212', () => {
    expect(read([
      '"Date","Action","Symbol","Description","Quantity","Price","Fees & Comm","Amount"',
      '"01/15/2026","Sell to Close","AAPL 01/17/2026 200.00 C","CALL APPLE INC $200 EXP 01/17/26","1","$2.00","$0.66","$199.34"',
      '"01/14/2026","Buy to Open","AAPL 01/17/2026 200.00 C","CALL APPLE INC $200 EXP 01/17/26","1","$1.50","$0.66","-$150.66"',
      '"01/13/2026 as of 01/12/2026","Cash Dividend","MSFT","MICROSOFT","","","","$3.00"',
    ]).trades.map(short)).toEqual([['AAPL 17JAN26 200C', 'long', 1, 1.5, 2, 48.68]]);
    expect(read([
      'Run Date,Action,Symbol,Description,Type,Quantity,Price ($),Commission ($),Fees ($),Accrued Interest ($),Amount ($),Settlement Date',
      '01/15/2026,YOU SOLD APPLE INC (AAPL) (Cash),AAPL,APPLE INC,Cash,-10,192,,0.02,,1919.98,01/16/2026',
      '01/14/2026,YOU BOUGHT APPLE INC (AAPL) (Cash),AAPL,APPLE INC,Cash,10,190,,,,-1900,01/15/2026',
      '01/13/2026,DIVIDEND RECEIVED FIDELITY MONEY MARKET,SPAXX,FIDELITY,Cash,0,,,,,1.2,',
    ]).trades.map(short)).toEqual([['AAPL', 'long', 10, 190, 192, 19.98]]);
    expect(read([
      'orderId,Account,Order ID,B/S,Contract,Product,Product Description,avgPrice,filledQty,Fill Time,lastCommandId,Status,Timestamp,Date,Quantity,Text,Type,Limit Price,Stop Price,Filled Qty,Avg Fill Price',
      '1,A,1, Buy,MNQH6,MNQ,Micro Nasdaq,21000,2,01/14/2026 09:31:00,1, Filled,01/14/2026 09:31:00,1/14/26,2,,Market,,,2,21000',
      '2,A,2, Sell,MNQH6,MNQ,Micro Nasdaq,21010,2,01/14/2026 09:41:00,1, Filled,01/14/2026 09:41:00,1/14/26,2,,Limit,21010,,2,21010',
      '3,A,3, Sell,MNQH6,MNQ,Micro Nasdaq,,,,1, Canceled,01/14/2026 09:41:00,1/14/26,2,,Stop,,20990,,',
    ]).trades.map(short)).toEqual([['MNQH6', 'long', 2, 21000, 21010, 40]]);
    expect(read([
      'Side,Symbol,Name,Order Price,Order Qty,Order Amount,Status,Filled@Avg Price,Order Time,Fill Qty,Fill Price,Fill Amount,Fill Time,Markets,Currency,Commission,Total',
      'Sell,NVDA,NVIDIA,180,5,900,Filled,5@180,"Jan 14, 2026 10:00:00 ET",5,180,900,"Jan 14, 2026 10:00:01 ET",US,USD,0.99,1.99',
      'Buy,NVDA,NVIDIA,170,5,850,Filled,5@170,"Jan 14, 2026 09:40:00 ET",5,170,850,"Jan 14, 2026 09:40:01 ET",US,USD,0.99,1.99',
    ]).trades.map(short)).toEqual([['NVDA', 'long', 5, 170, 180, 48.02]]);
    expect(read([
      'symbol,isin,trade_date,exchange,segment,series,trade_type,auction,quantity,price,trade_id,order_id,order_execution_time',
      'RELIANCE,INE002A01018,2026-01-14,NSE,EQ,EQ,buy,false,10,1400,1,1,2026-01-14T09:20:00',
      'RELIANCE,INE002A01018,2026-01-14,NSE,EQ,EQ,sell,false,10,1410,2,2,2026-01-14T10:20:00',
    ]).trades.map(short)).toEqual([['RELIANCE', 'long', 10, 1400, 1410, 100]]);
    expect(read([
      'Action,Time,ISIN,Ticker,Name,ID,No. of shares,Price / share,Currency (Price / share),Exchange rate,Result,Currency (Result),Total,Currency (Total),Currency conversion fee,Currency (Currency conversion fee)',
      'Market buy,2026-01-14 14:31:00,US0378331005,AAPL,Apple,EOF1,2,190,USD,1.25,,,304,GBP,0.46,GBP',
      'Limit sell,2026-01-14 15:31:00,US0378331005,AAPL,Apple,EOF2,2,195,USD,1.25,7.1,GBP,312,GBP,0.46,GBP',
    ]).trades.map(short)[0].slice(0, 5)).toEqual(['AAPL', 'long', 2, 190, 195]);
  });

  it('reads crypto exchanges, where fees come off the coins', () => {
    const file = read([
      'Date(UTC),Pair,Side,Price,Executed,Amount,Fee',
      '2026-01-14 10:00:00,BTCUSDT,SELL,91000,0.0099900000BTC,909.09USDT,0.90909USDT',
      '2026-01-14 09:00:00,BTCUSDT,BUY,90000,0.0100000000BTC,900USDT,0.00001BTC',
    ]);
    expect(file.trades.map(short).map(t => t.slice(0, 5))).toEqual([['BTCUSDT', 'long', 0.01, 90000, 91000]]);
    expect(file.trades[0].timesAreUtc).toBe(true);
    expect(read([
      '"txid","ordertxid","pair","time","type","ordertype","price","cost","fee","vol","margin","misc","ledgers"',
      '"T1","O1","XXBTZUSD","2026-01-14 09:00:00.1234","buy","limit",90000,900,1.44,0.01,0,"",""',
      '"T2","O2","XXBTZUSD","2026-01-14 10:00:00.1234","sell","limit",91000,910,1.46,0.01,0,"",""',
    ]).trades.map(short)).toEqual([['BTCUSD', 'long', 0.01, 90000, 91000, 7.1]]);
  });

  it('reads tastytrade, E*TRADE, DEGIRO, Coinbase and TradingView', () => {
    expect(read([
      'Date,Type,Sub Type,Action,Symbol,Instrument Type,Description,Value,Quantity,Average Price,Commissions,Fees,Multiplier,Root Symbol,Underlying Symbol,Expiration Date,Strike Price,Call or Put,Order #,Currency',
      '2026-01-15T15:31:00+0000,Trade,Buy to Close,BUY_TO_CLOSE,SPY   260116P00600000,Equity Option,Bought 1 SPY 01/16/26 Put 600.00 @ 0.50,-50.00,1,-50.00,0.00,-0.14,100,SPY,SPY,1/16/26,600,PUT,2,USD',
      '2026-01-14T15:31:00+0000,Trade,Sell to Open,SELL_TO_OPEN,SPY   260116P00600000,Equity Option,Sold 1 SPY 01/16/26 Put 600.00 @ 1.50,150.00,1,150.00,-1.00,-0.14,100,SPY,SPY,1/16/26,600,PUT,1,USD',
    ]).trades.map(short)).toEqual([['SPY 16JAN26 600P', 'short', 1, 1.5, 0.5, 98.72]]);
    expect(read([
      'For Account:,####1234', '', 'TransactionDate,TransactionType,SecurityType,Symbol,Quantity,Amount,Price,Commission,Description',
      '01/15/26,Sold,EQ,AAPL,-10,1919.95,192,0.05,APPLE INC', '01/14/26,Bought,EQ,AAPL,10,-1900,190,0,APPLE INC',
    ]).trades.map(short)).toEqual([['AAPL', 'long', 10, 190, 192, 19.95]]);
    expect(read([
      'Date,Time,Product,ISIN,Reference,Venue,Quantity,Price,,Local value,,Value,,Exchange rate,Transaction and/or third,,Total,,Order ID',
      '15-01-2026,10:31,ASML HOLDING,NL0010273215,EAM,XAMS,-2,710.00,EUR,1420.00,EUR,1420.00,EUR,,-3.00,EUR,1417.00,EUR,b',
      '14-01-2026,09:31,ASML HOLDING,NL0010273215,EAM,XAMS,2,700.00,EUR,-1400.00,EUR,-1400.00,EUR,,-3.00,EUR,-1403.00,EUR,a',
    ]).trades.map(short).map(t => t.slice(0, 5))).toEqual([['ASML HOLDING', 'long', 2, 700, 710]]);
    expect(read([
      'ID,Timestamp,Transaction Type,Asset,Quantity Transacted,Price Currency,Price at Transaction,Subtotal,Total (inclusive of fees and/or spread),Fees and/or Spread,Notes',
      '2,2026-01-15 10:00:00 UTC,Advanced Trade Sell,ETH,-1,USD,$3100.00,$3100.00,$3095.00,$5.00,x',
      '1,2026-01-14 10:00:00 UTC,Advanced Trade Buy,ETH,1,USD,$3000.00,$3000.00,$3005.00,$5.00,x',
    ]).trades.map(short)).toEqual([['ETH', 'long', 1, 3000, 3100, 90]]);
    expect(read([
      'Symbol,Side,Type,Qty,Limit Price,Stop Price,Fill Price,Status,Commission,Placing Time,Closing Time,Order ID,Level ID,Leverage,Margin',
      'NASDAQ:AAPL,Sell,Market,10,,,192,Filled,,2026-01-14 15:00:00,2026-01-14 15:00:00,2,,,', 'NASDAQ:AAPL,Buy,Market,10,,,190,Filled,,2026-01-14 14:00:00,2026-01-14 14:00:00,1,,,',
    ]).trades.map(short)).toEqual([['AAPL', 'long', 10, 190, 192, 20]]);
  });

  it('leaves out what was held before the file starts, and points at trades that start with a sale', () => {
    const head = 'Date,Symbol,Side,Quantity,Price';
    const tagged = read([head, '2026-01-14,AAPL,Sell to close,5,190', '2026-01-15,MSFT,Buy to open,1,400', '2026-01-16,MSFT,Sell to close,1,410']);
    expect(tagged.trades.map(short)).toEqual([['MSFT', 'long', 1, 400, 410, 10]]);
    expect(tagged.fills).toMatchObject({ startedEarlier: 1, plainSales: 0 });
    expect(read([head, '2026-01-14,AAPL,Sell,5,190', '2026-01-15,AAPL,Buy,5,180']).fills).toMatchObject({ plainSales: 1 });
    expect(() => read([head, '2026-01-14,AAPL,Buy,5,190'])).toThrow(/still open/);
  });

  it('gives the same trades the same keys in a newer export, and keeps equal scalps apart', () => {
    const head = 'Date,Symbol,Side,Quantity,Price';
    const day = ['2026-01-14,AAPL,Buy,5,190', '2026-01-14,AAPL,Sell,5,191', '2026-01-14,AAPL,Buy,5,190', '2026-01-14,AAPL,Sell,5,191'];
    const first = read([head, ...day]);
    expect(first.trades).toHaveLength(2);
    const journal = planImport(first, [], { clock: '0' }).rows.map(r => r.trade);
    expect(new Set(journal.map(t => t.id)).size).toBe(2);
    const later = planImport(read([head, ...day, '2026-01-15,AAPL,Buy,5,190', '2026-01-15,AAPL,Sell,5,191']), journal, { clock: '0' });
    expect(later).toMatchObject({ alreadyImported: 2 });
    expect(later.rows).toHaveLength(1);
  });
});

describe('files with finished trades', () => {
  it('reads Tradovate performance, NinjaTrader, TopstepX, Bybit, IG and eToro', () => {
    expect(read([
      'symbol,_priceFormat,_priceFormatType,_tickSize,buyFillId,sellFillId,qty,buyPrice,sellPrice,pnl,boughtTimestamp,soldTimestamp,duration',
      'MESH6,-2,0,0.25,1,2,1,6000.00,6002.50,$12.50,01/14/2026 09:31:00,01/14/2026 09:35:00,4min',
      'MESH6,-2,0,0.25,3,4,1,6005.00,6000.00,$(25.00),01/14/2026 10:35:00,01/14/2026 10:31:00,4min',
    ]).trades.map(short)).toEqual([['MESH6', 'long', 1, 6000, 6002.5, 12.5], ['MESH6', 'short', 1, 6000, 6005, -25]]);
    expect(read([
      'Trade number;Instrument;Account;Strategy;Market pos.;Qty;Entry price;Exit price;Entry time;Exit time;Entry name;Exit name;Profit;Cum. net profit;Commission;MAE;MFE;ETD;Bars',
      '1;ES 03-26;Sim101;;Short;1;6000,25;5999,25;14.01.2026 09:31:00;14.01.2026 09:35:00;a;b;50,00;50,00;0,00;0;0;0;1',
    ]).trades.map(short)).toEqual([['ES 03-26', 'short', 1, 6000.25, 5999.25, 50]]);
    const topstep = read([
      'Id,ContractName,EnteredAt,ExitedAt,EntryPrice,ExitPrice,Fees,PnL,Size,Type,TradeDay,TradeDuration',
      '1,MNQH6,01/14/2026 09:31:00 -06:00,01/14/2026 09:41:00 -06:00,21000,21010,1.48,40,2,Long,01/14/2026 00:00:00 -06:00,00:10:00',
    ]);
    expect(topstep.trades.map(short)).toEqual([['MNQH6', 'long', 2, 21000, 21010, 40]]);
    expect(at(topstep.trades[0].openedAt)).toBe('2026-01-14T15:31');
    expect(read([
      'Contracts,Closing Direction,Qty,Entry Price,Exit Price,Closed P&L,Exit Type,Trade time',
      'BTCUSDT,Buy,0.01,90000,89000,9.5,Trade,2026-01-14 09:31:00',
    ]).trades.map(short)).toEqual([['BTCUSDT', 'short', 0.01, 90000, 89000, 9.5]]);
    expect(read([
      'Closing Ref,Closed,Market,Opening Ref,Opened,Size,Opening,Closing,P/L,Total',
      'A,14-Jan-26 10:00,Germany 40,B,14-Jan-26 09:00,-1,24000,23950,£50.00,£50.00',
    ]).trades.map(short)).toEqual([['Germany 40', 'short', 1, 24000, 23950, 50]]);
  });
});

describe('files that say it their own way', () => {
  it('reads cTrader, with the time zone in the heading', () => {
    const file = read(['Symbol,Opening direction,Opening time (UTC+2),Closing time (UTC+2),Entry price,Closing price,Closing Quantity,Net USD,Balance USD', 'EURUSD,Sell,14/01/2026 10:00:00.123,14/01/2026 11:00:00.123,1.1,1.09,1 Lots,99.5,1000']);
    expect(file.trades.map(short)).toEqual([['EURUSD', 'short', 1, 1.1, 1.09, 99.5]]);
    expect(at(file.trades[0].openedAt)).toBe('2026-01-14T08:00');
  });
  it('reads the closed positions of eToro between its other sheets', () => {
    const file = parseBrokerFile([
      ['Account Summary'], ['Name', 'X'],
      ['Position ID', 'Action', 'Long / Short', 'Amount', 'Units', 'Open Date', 'Close Date', 'Leverage', 'Profit(USD)', 'Profit(EUR)', 'Open Rate', 'Close Rate', 'Take profit rate', 'Stop loss rate'],
      ['123', 'Buy Apple', 'Long', '1000', '5', '13/01/2026 14:31:00', '14/01/2026 14:31:00', '1', '10', '9', '190', '192', '0', '180'],
      ['Date', 'Type', 'Details', 'Amount', 'Units', 'Realized Equity Change'],
      ['13/01/2026 14:31:00', 'Open Position', 'AAPL/USD', '1000', '5', '0'],
    ]);
    expect(file.trades.map(short)).toEqual([['Apple', 'long', 5, 190, 192, 10]]);
    expect(file.unreadable).toBe(0);
  });
});

describe('opening files', () => {
  /** A small zip with one sheet, the way Excel writes it. */
  const makeExcel = (files: Record<string, string>): ArrayBuffer => {
    const parts: Buffer[] = [];
    const index: Buffer[] = [];
    let offset = 0;
    Object.entries(files).forEach(([name, text]) => {
      const data = deflateRawSync(Buffer.from(text));
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(8, 8); local.writeUInt32LE(data.length, 18); local.writeUInt16LE(name.length, 26);
      const entry = Buffer.alloc(46);
      entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(8, 10); entry.writeUInt32LE(data.length, 20); entry.writeUInt16LE(name.length, 28); entry.writeUInt32LE(offset, 42);
      parts.push(local, Buffer.from(name), data);
      index.push(entry, Buffer.from(name));
      offset += 30 + name.length + data.length;
    });
    const list = Buffer.concat(index);
    const end = Buffer.alloc(22);
    end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(index.length / 2, 10); end.writeUInt32LE(offset, 16);
    return new Uint8Array(Buffer.concat([...parts, list, end])).buffer as ArrayBuffer;
  };

  it('reads an Excel file with shared texts, empty cells and real dates', async () => {
    const heads = ['Symbol', 'Side', 'Quantity', 'Price', 'Note', 'Fill Time'];
    const text = (i: number, column: string, row: number) => `<c r="${column}${row}" t="s"><v>${i}</v></c>`;
    const row = (n: number, side: number, price: number, serial: number) => `<row r="${n}">${text(6, 'A', n)}${text(side, 'B', n)}<c r="C${n}"><v>10</v></c><c r="D${n}"><v>${price}</v></c><c r="F${n}" s="1"><v>${serial}</v></c></row>`;
    const content = await openFile(makeExcel({
      'xl/_rels/workbook.xml.rels': '<Relationships><Relationship Id="1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      'xl/styles.xml': '<styleSheet><cellXfs><xf numFmtId="0"/><xf numFmtId="22"/></cellXfs></styleSheet>',
      'xl/sharedStrings.xml': `<sst>${[...heads, 'AAPL', 'Buy', 'Sell'].map(t => `<si><t>${t}</t></si>`).join('')}</sst>`,
      'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${heads.map((_, i) => text(i, 'ABCDEF'[i], 1)).join('')}</row>${row(2, 7, 190, 46036.5)}${row(3, 8, 192, 46036.75)}</sheetData></worksheet>`,
    }));
    const { trades } = parseBrokerFile(content);
    expect(trades.map(short)).toEqual([['AAPL', 'long', 10, 190, 192, 20]]);
    expect(at(trades[0].openedAt)).toBe('2026-01-14T12:00');
  });

  it('explains files it cannot open', async () => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    await expect(openFile(new Uint8Array([0x50, 0x4b, 3, 4]).buffer)).rejects.toThrow(ImportError);
    await expect(openFile(new TextEncoder().encode('%PDF-1.7').buffer as ArrayBuffer)).rejects.toThrow(/PDF/);
  });

  it('lets the trader say what the columns of an unknown file are', () => {
    const text = 'Kuupäev;Väärtpaber;Tehing;Kogus;Hind\n14.01.2026;AAPL;buy;10;190,5\n15.01.2026;AAPL;sell;10;192,5';
    expect(() => parseBrokerFile(text)).toThrow(UnknownColumns);
    expect(parseBrokerFile(text, undefined, { kind: 'fills', columns: { time: 0, symbol: 1, side: 2, size: 3, price: 4 } }).trades.map(short)).toEqual([['AAPL', 'long', 10, 190.5, 192.5, 20]]);
  });
});

describe('what a market is', () => {
  it('reads options however they are written', () => {
    ['AAPL  260117C00200000', 'AAPL 1/17/2026 Call $200.00', 'AAPL 01/17/2026 200.00 C', 'AAPL 17JAN26 200 C', '-AAPL260117C200'].forEach(name =>
      expect(readOption(name), name).toEqual({ root: 'AAPL', expiry: '17JAN26', strike: 200, type: 'C' }));
    expect(readOption('AAPL')).toBeNull();
  });
  it('knows what a point is worth, and says so when it does not', () => {
    expect(['ESZ6', '/MESH26:XCME', 'NQ 12-26', 'AAPL', 'BRK.B', 'BTCUSDT', 'AAPL 17JAN26 200C'].map(valueOfPoint)).toEqual([50, 5, 20, 1, 1, 1, 100]);
    expect(['EURUSD', 'XAUUSD', 'US30', 'GER40.cash'].map(valueOfPoint)).toEqual([undefined, undefined, undefined, undefined]);
  });
});
