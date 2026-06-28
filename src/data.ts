import { TradingSystem, BacktestTrade } from './types';

// Helper to generate realistic backtest mock trades with clock hours and skewed performance
export const generateMockTrades = (count: number, baseWinRate: number, avgWinR: number, avgLossR: number = -1): BacktestTrade[] => {
  const trades: BacktestTrade[] = [];
  const startAndEndDates = [
    '2026-05-01', '2026-05-02', '2026-05-03', '2026-05-05', '2026-05-08',
    '2026-05-10', '2026-05-12', '2026-05-15', '2026-05-18', '2026-05-20',
    '2026-05-22', '2026-05-25', '2026-05-27', '2026-05-28', '2026-05-30',
    '2026-06-01', '2026-06-03', '2026-06-04', '2026-06-06', '2026-06-08'
  ];

  // Distribute trades heavily around active hours (London & NY) with some spread
  const activeHours = [
    1, 2, 8, 8, 9, 9, 9, 10, 10, 11, 13, 14, 14, 15, 15, 15, 16, 16, 17, 20, 22
  ];
  
  for (let i = 1; i <= count; i++) {
    // Select an hour
    const hour = activeHours[i % activeHours.length];
    const minute = String(15 * (i % 4)).padStart(2, '0');
    const timeString = `${String(hour).padStart(2, '0')}:${minute}`;

    // Calculate skewed win probability based on hours (Market Sessions Edge)
    let hourWinRate = baseWinRate;
    let hourAvgWinR = avgWinR;

    if (hour === 8 || hour === 9 || hour === 10) {
      // Premium London edge
      hourWinRate = Math.min(0.85, baseWinRate + 0.25);
      hourAvgWinR = avgWinR * 1.3;
    } else if (hour === 14 || hour === 15 || hour === 16) {
      // Premium NY edge
      hourWinRate = Math.min(0.85, baseWinRate + 0.20);
      hourAvgWinR = avgWinR * 1.2;
    } else if (hour === 22 || hour === 1 || hour === 2) {
      // Sub-optimal dead gap
      hourWinRate = Math.max(0.10, baseWinRate - 0.25);
      hourAvgWinR = Math.max(1.0, avgWinR * 0.7);
    }

    const isWin = Math.random() < hourWinRate;
    const isBreakeven = !isWin && Math.random() < 0.15; // 15% of losses are breakeven
    
    let outcome: 'win' | 'loss' | 'breakeven' = 'loss';
    let rMultiple = avgLossR;
    
    if (isWin) {
      outcome = 'win';
      // Introduce some positive variation around the average Win R
      rMultiple = Number((hourAvgWinR + (Math.random() * 1.2 - 0.6)).toFixed(2));
    } else if (isBreakeven) {
      outcome = 'breakeven';
      rMultiple = 0;
    } else {
      // Use exact avgLossR to calculate -1R truly
      rMultiple = avgLossR;
    }
    
    trades.push({
      id: `bt-trade-${Math.random().toString(36).substr(2, 9)}`,
      tradeNumber: i,
      outcome,
      rMultiple,
      notes: isWin 
        ? `Clean momentum break out during active volume peak. TP reached at ${rMultiple}R.` 
        : isBreakeven 
        ? `Price struggled near local high, rolled over, stopped out at breakeven at ${timeString}.` 
        : `Fakeout breakout during session overlap, stopped out cleanly at ${rMultiple}R.`,
      date: startAndEndDates[i % startAndEndDates.length],
      time: timeString
    });
  }
  return trades;
};

export const INITIAL_SYSTEMS: TradingSystem[] = [
  {
    id: 'system-1',
    name: 'H4 Trend Breakout System',
    description: 'A structural trend-following system targeting minor range breaks on the H4 timeframe in line with the daily trend. Stops are placed below the breakout candle, with a standard take profit target of 1:2.5 or 1:3 risk-to-reward ratio.',
    notes: 'Key Checklist for Trades:\n1. Consolidating over at least 15 candles.\n2. Strong volume confirmation on the H4 breakout candle.\n3. Daily EMA Ribbon is fully structured in the direction of the trade.',
    images: ['breakout_pattern', 'reversal_pattern', 'trend_pullback_pattern'], // Reference preset ids
    backtests: generateMockTrades(100, 0.42, 2.8, -1.0), // 100 Trades with 42% winrate and 2.8 average Win R-multiple
    createdAt: '2026-05-10T14:30:00Z'
  },
  {
    id: 'system-2',
    name: 'M15 Double Bottom Reversal',
    description: 'Intraday reversal strategy locating clean Double Bottom structures at major daily Support levels. Entries are executed on the low-wick rejection candle or neckline breakout with tight invalidation points below the lows.',
    notes: 'Watch out for NY session extensions. Avoid taking trades within 30 minutes of major high-impact news releases.',
    images: ['reversal_pattern', 'trend_pullback_pattern', 'breakout_pattern'],
    backtests: generateMockTrades(100, 0.55, 1.8, -0.9), // 100 Trades with 55% winrate and 1.8 average Win R-multiple
    createdAt: '2026-05-18T09:15:00Z'
  }
];
