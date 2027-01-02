import React, { memo, useLayoutEffect, useState } from 'react';
import { X } from 'lucide-react';
import { useCompareChoice } from '../../replay/compare';
import { Candle } from '../../replay/engine';
import { findTimeframe, Market, timeframesOf } from '../../replay/markets';
import { Shown, Slot } from '../../replay/useReplays';
import { readPriceKey, savePriceKey } from '../../replay/prices';
import { useDrawings } from '../../replay/useDrawings';
import { useLivePrices } from '../../replay/useLivePrices';
import { LiveComparison } from './CompareTools';
import { MainTools, Tools, useIndicatorTools } from './IndicatorTools';
import { MarketPicker } from './MarketPicker';
import { PriceKeyField } from './PriceKeyField';

const UNUSED = findTimeframe('15m');

/** One of the live charts: its prices, its drawings and its indicators. Empty until it shows something. */
export const useLivePane = (slot: Slot, shown: Shown | null, tools: Tools, timezone: string) => {
  const market = shown?.market ?? null;
  const timeframe = shown?.view ?? UNUSED;
  const live = useLivePrices(market, timeframe);
  const drawings = useDrawings({ place: 'live', marketId: market?.id ?? '', pair: market?.pair ?? '', candles: live.drawn, timezone, isIntraday: timeframe.seconds < 86400 });
  const { market: compared, choose: compareWith } = useCompareChoice(slot === 0 ? 'live' : `live-${slot + 1}`, market?.id);
  const [comparedCandles, setComparedCandles] = useState<Candle[]>([]);
  const [compareError, setCompareError] = useState<string | null>(null);
  return { slot, market, timeframe, live, drawings, tools, compared, compareWith, comparedCandles, setComparedCandles, compareError, setCompareError };
};
export type LivePane = ReturnType<typeof useLivePane>;

interface LiveKeeperProps { slot: Slot; shown: Shown; main: MainTools; timezone: string; publish: (slot: Slot, pane: LivePane | null) => void }
/** Keeps one live chart beside the first, as PaneKeeper does in a replay. */
export const LivePaneKeeper: React.FC<LiveKeeperProps> = memo(({ slot, shown, main, timezone, publish }: LiveKeeperProps) => {
  const pane = useLivePane(slot, shown, useIndicatorTools(undefined, main, slot, 'live'), timezone);
  useLayoutEffect(() => publish(slot, pane));
  useLayoutEffect(() => () => publish(slot, null), [publish, slot]);
  return null;
});

/** Above each of several live charts: its market, candle size and price. */
export const LivePaneHeader: React.FC<{ pane: LivePane; number: number; onMarket: (id: string) => void; onTimeframe: (id: string) => void; onClose?: () => void }> = ({ pane: { market, timeframe, live }, number, onMarket, onTimeframe, onClose }) => {
  const last = live.candles[live.candles.length - 1];
  return (
    <header className="pane-header">
      <MarketPicker market={market!} onPick={onMarket} />
      <select aria-label={`Candle size of chart ${number}`} value={timeframe.id} onChange={e => onTimeframe(e.target.value)} className="pane-size">
        {timeframesOf(market!).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
      </select>
      {last && <span className="figure ml-auto truncate text-[13px] font-semibold text-zinc-100">{last.close.toFixed(market!.digits)}</span>}
      {onClose && <button type="button" onClick={onClose} className={`replay-icon ${last ? '' : 'ml-auto'}`} aria-label="Take this chart away" title="Take this chart away"><X className="w-4 h-4" /></button>}
    </header>
  );
};

/** What is in the place of a chart while it has no prices. */
export const NoPrices: React.FC<{ live: LivePane['live'] }> = ({ live: { error, retry } }) => {
  const [priceKey, setPriceKey] = useState(readPriceKey);
  return (
    <div className="grid place-items-center h-full p-6 overflow-y-auto">
      {error?.needsKey ? (
        <form className="w-full max-w-md space-y-3" onSubmit={e => { e.preventDefault(); savePriceKey(priceKey.trim()); retry(); }}>
          <PriceKeyField value={priceKey} onChange={setPriceKey} />
          {readPriceKey() && <p role="alert" className="text-xs text-rose-400">{error.message}</p>}
          <button type="submit" disabled={!priceKey.trim()} className="replay-button is-strong w-full">Show live prices</button>
        </form>
      ) : error ? (
        <div className="space-y-3 text-center">
          <p role="alert" className="text-[13px] text-zinc-400">{error.message}</p>
          <button type="button" onClick={retry} className="replay-button">Try again</button>
        </div>
      ) : <p className="text-[13px] text-zinc-500">Loading prices…</p>}
    </div>
  );
};

/** Keeps the prices of the market that a chart is compared with. */
export const PaneComparison: React.FC<{ pane: LivePane }> = ({ pane: { compared, timeframe, live, setComparedCandles, setCompareError } }) => (compared && live.drawn.length > 0
  ? <LiveComparison key={compared.id} market={compared as Market} timeframe={timeframe} from={live.drawn[0].time} onCandles={setComparedCandles} onError={setCompareError} /> : null);
