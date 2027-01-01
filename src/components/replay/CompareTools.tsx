import React, { useEffect, useState } from 'react';
import { GitCompareArrows } from 'lucide-react';
import { Candle } from '../../replay/engine';
import { Market, Timeframe } from '../../replay/markets';
import { useLivePrices } from '../../replay/useLivePrices';
import { MarketDialog } from './MarketPicker';

/** Picks a market to draw over this one. */
export const CompareButton: React.FC<{ market: Market; compared: Market | null; onPick: (id: string) => void }> = ({ market, compared, onPick }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <>
      <button type="button" aria-pressed={compared !== null} onClick={() => setIsOpen(true)} className="replay-icon" aria-label="Compare with another market" title={compared ? `Compared with ${compared.pair}` : 'Compare with another market'}><GitCompareArrows className="w-4 h-4" /></button>
      {isOpen && <MarketDialog market={compared} except={market.id} title={`Compare ${market.pair} with`} onPick={onPick} onClose={() => setIsOpen(false)} />}
    </>
  );
};

/** Follows the live prices of a second market. It draws nothing itself. */
export const LiveComparison: React.FC<{ market: Market; timeframe: Timeframe; from: number; onCandles: (candles: Candle[]) => void; onError: (message: string | null) => void }> = ({ market, timeframe, from, onCandles, onError }) => {
  const { drawn, error, loadOlder } = useLivePrices(market, timeframe);
  useEffect(() => onCandles(drawn), [drawn, onCandles]);
  useEffect(() => onError(error ? `${market.pair}: ${error.message}` : null), [error, market, onError]);
  useEffect(() => () => onError(null), [onError]);
  useEffect(() => { if (drawn.length > 0 && from < drawn[0].time) loadOlder(); }, [drawn, from, loadOlder]);
  return null;
};
