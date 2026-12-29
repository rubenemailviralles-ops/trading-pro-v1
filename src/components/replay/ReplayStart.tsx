import React, { useState } from 'react';
import { ArrowRight, Dices, Play } from 'lucide-react';
import { TradingSystem } from '../../types';
import { findMarket, findTimeframe, MARKETS, TIMEFRAMES } from '../../replay/markets';
import { randomStart, readPriceKey, savePriceKey } from '../../replay/prices';
import { CategoryTabs, KeyBadge } from './MarketPicker';
import { PriceKeyField } from './PriceKeyField';
import type { useReplay } from '../../replay/useReplay';

const chip = (isSelected: boolean) => `replay-chip ${isSelected ? 'is-selected' : ''}`;

interface ReplayStartProps {
  replay: ReturnType<typeof useReplay>;
  systems: TradingSystem[];
  activeSystemId: string;
}

export const ReplayStart: React.FC<ReplayStartProps> = ({ replay, systems, activeSystemId }) => {
  const { saved, begin, resume, isLoading, error } = replay;
  const [marketId, setMarketId] = useState(saved?.marketId ?? MARKETS[0].id);
  const [category, setCategory] = useState(() => findMarket(marketId).category);
  const [timeframeId, setTimeframeId] = useState(saved?.viewId ?? saved?.timeframeId ?? '15m');
  const [systemId, setSystemId] = useState(activeSystemId);
  const [usesDate, setUsesDate] = useState(false);
  const [date, setDate] = useState('');
  const [key, setKey] = useState(readPriceKey);
  const [hasKey, setHasKey] = useState(() => readPriceKey() !== '');

  const market = findMarket(marketId);
  const timeframe = findTimeframe(timeframeId);
  const needsKey = market.source === 'twelvedata' && (!hasKey || Boolean(error?.needsKey));
  const latestDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const start = () => {
    if (market.source === 'twelvedata') {
      savePriceKey(key.trim());
      setHasKey(key.trim() !== '');
    }
    const time = usesDate && date ? Date.parse(`${date}T00:00:00Z`) / 1000 : randomStart(market, timeframe);
    void begin({ market, timeframe, systemId, time });
  };

  return (
    <div className="replay-start mx-auto w-full max-w-4xl space-y-4 text-left">
      {saved && (
        <button type="button" onClick={resume} disabled={isLoading} className="panel replay-resume flex items-center gap-4 text-left cursor-pointer">
          <span className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-zinc-800"><Play className="w-4 h-4 text-emerald-400" /></span>
          <span className="min-w-0 mr-auto">
            <span className="block text-sm font-semibold text-zinc-100">Continue {findMarket(saved.marketId).pair}, {findTimeframe(saved.viewId ?? saved.timeframeId).label}</span>
            <span className="block text-xs text-zinc-500">
              Stopped at {new Date(saved.time * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}
              {saved.position ? ', with a trade open' : ''}
            </span>
          </span>
          <ArrowRight className="w-4 h-4 text-zinc-500" />
        </button>
      )}

      <section className="panel">
        <div className="space-y-6 sm:p-2">
          <header>
            <h2 className="text-lg font-semibold text-zinc-100">Practise on past prices</h2>
            <p className="mt-1 text-[13px] text-zinc-400">The chart stops at a moment in the past. Move it forward one candle at a time and trade it as if it were live.</p>
          </header>

          <div>
            <h4 className="mb-2 text-xs text-zinc-500">Market</h4>
            <CategoryTabs selected={category} onSelect={setCategory} />
            <div className="mt-3 flex flex-wrap gap-2" role="group" aria-label="Market">
              {MARKETS.filter(m => m.category === category).map(m => (
                <button key={m.id} type="button" aria-pressed={marketId === m.id} onClick={() => setMarketId(m.id)} className={`${chip(marketId === m.id)} text-left`}>
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold">{m.pair}<KeyBadge market={m} /></span>
                  <span className="block text-xs text-zinc-500">{m.name}</span>
                </button>
              ))}
            </div>
            {market.category !== category && <p className="mt-3 text-xs text-zinc-400">Chosen now: {market.pair}, {market.name}</p>}
          </div>
          {market.note && <p className="text-xs text-zinc-500">{market.note}</p>}

          {needsKey && (
            <PriceKeyField value={key} onChange={setKey} />
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs text-zinc-500">Candle size</h4>
              <div className="replay-segment" role="group" aria-label="Candle size">
                {TIMEFRAMES.map(t => (
                  <button key={t.id} type="button" aria-pressed={timeframeId === t.id} onClick={() => setTimeframeId(t.id)}>{t.label}</button>
                ))}
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-xs text-zinc-500">Start from</h4>
              <div className="flex gap-2">
                <div className="replay-segment flex-1" role="group" aria-label="Start from">
                  <button type="button" aria-pressed={!usesDate} onClick={() => setUsesDate(false)}><Dices className="w-3.5 h-3.5" /> Random day</button>
                  <button type="button" aria-pressed={usesDate} onClick={() => setUsesDate(true)}>Pick a day</button>
                </div>
                {usesDate && (
                  <input
                    type="date" aria-label="Start day" value={date} min={market.since} max={latestDate} onChange={e => setDate(e.target.value)}
                    className="w-36 h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-100"
                  />
                )}
              </div>
            </div>
          </div>

          <div>
            <label htmlFor="replay-system" className="block mb-2 text-xs text-zinc-500">Save my practice trades to</label>
            <select id="replay-system" value={systemId} onChange={e => setSystemId(e.target.value)} className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100">
              {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </div>

          {error && <p role="alert" className="text-[13px] text-rose-400">{error.message}</p>}

          <button
            type="button" onClick={start}
            disabled={isLoading || (usesDate && !date) || (needsKey && !key.trim())}
            className="sidebar-primary w-full h-11 rounded-lg text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
          >
            {isLoading ? 'Loading prices…' : 'Start replay'}
          </button>
        </div>
      </section>
    </div>
  );
};
