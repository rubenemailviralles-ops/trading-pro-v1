import React, { useState } from 'react';
import { ArrowRight, Dices, Minus, Play, Plus, Search } from 'lucide-react';
import { TradingSystem } from '../../types';
import { findMarket, findTimeframe, fitTimeframe, hasSeconds, isOffered, knownMarkets, Market, MARKETS, timeframesOf } from '../../replay/markets';
import { randomStart, readPriceKey, savePriceKey } from '../../replay/prices';
import { useMarketLists } from '../../markets/finder';
import { CategoryTabs, KeyBadge, MarketDialog, MarketPicker } from './MarketPicker';
import { PriceKeyField } from './PriceKeyField';
import { nextView, readLayout, Shown, useReplays } from '../../replay/useReplays';
import { localeOr } from '../../i18n';

const chip = (isSelected: boolean) => `replay-chip ${isSelected ? 'is-selected' : ''}`;

const chartOf = (market: Market, view: Shown['view']): Shown => ({ market, view: fitTimeframe(market, view) });

/** Markets of a kind beside the search, which finds the rest */
const SHOWN = 30;

interface ReplayStartProps {
  replays: ReturnType<typeof useReplays>;
  systems: TradingSystem[];
  activeSystemId: string;
}

export const ReplayStart: React.FC<ReplayStartProps> = ({ replays, systems, activeSystemId }) => {
  const { savedOthers, begin, resume, isLoading } = replays;
  const { saved, error } = replays.charts[0];
  const [marketId, setMarketId] = useState(saved?.marketId ?? MARKETS[0].id);
  const [category, setCategory] = useState(() => findMarket(marketId).category);
  const [timeframeId, setTimeframeId] = useState(saved?.viewId ?? saved?.timeframeId ?? '15m');
  const [systemId, setSystemId] = useState(activeSystemId);
  const [usesDate, setUsesDate] = useState(false);
  const [date, setDate] = useState('');
  const [clock, setClock] = useState('');
  const [key, setKey] = useState(readPriceKey);
  const [hasKey, setHasKey] = useState(() => readPriceKey() !== '');

  const [last] = useState(readLayout);
  const lastOthers = last.others.flatMap(o => o ?? []);
  const [count, setCount] = useState(last.isSplit ? lastOthers.length + 1 : 1);
  /** What the user picked for the other charts. Until then each is the same market in longer candles. */
  const [picked, setPicked] = useState<Partial<Shown>[]>(last.isSplit ? lastOthers : []);

  const market = findMarket(marketId);
  useMarketLists();
  const [isPicking, setIsPicking] = useState(false);
  const pickMarket = (id: string) => { setMarketId(id); setCategory(findMarket(id).category); };
  const shown = knownMarkets().filter(m => m.category === category && isOffered(m)).slice(0, SHOWN);
  const timeframe = fitTimeframe(market, findTimeframe(timeframeId));
  const others = Array.from({ length: count - 1 }).reduce<Shown[]>((list, _, i) => [
    ...list, chartOf(picked[i]?.market ?? market, picked[i]?.view ?? nextView([timeframe, ...list.map(o => o.view)], timeframesOf(market))),
  ], []);
  const change = (i: number, next: Partial<Shown>) => setPicked(others.map((_, k) => (k === i ? { ...picked[k], ...next } : picked[k] ?? {})));
  const all = [{ market, view: timeframe }, ...others];
  const usesKey = all.some(c => c.market.source === 'twelvedata');
  /** The day from which all of them have prices */
  const since = all.reduce((latest, c) => (c.market.since > latest ? c.market.since : latest), market.since);
  const needsKey = usesKey && (!hasKey || Boolean(error?.needsKey));
  const latestDate = new Date(Date.now() - 86_400_000).toISOString().slice(0, 10);

  const start = () => {
    if (usesKey) {
      savePriceKey(key.trim());
      setHasKey(key.trim() !== '');
    }
    const [shortest, longest] = [Math.min, Math.max].map(pick => pick(...all.map(c => c.view.seconds)));
    // Long candles start at midnight. Shorter ones beside them can begin at any time of that day.
    const within = Math.floor((Math.random() * longest) / shortest) * shortest;
    const time = usesDate && date ? Date.parse(`${date}T${clock || '00:00'}:00Z`) / 1000 : randomStart({ ...market, since }, all.find(c => c.view.seconds === longest)!.view) + within;
    void begin({ market, timeframe, systemId, time }, others);
  };

  return (
    <div className="replay-start mx-auto w-full max-w-4xl space-y-4 text-left">
      {saved && (
        <button type="button" onClick={() => void resume()} disabled={isLoading} className="panel replay-resume flex items-center gap-4 text-left cursor-pointer">
          <span className="grid place-items-center w-10 h-10 shrink-0 rounded-full bg-zinc-800"><Play className="w-4 h-4 text-emerald-400" /></span>
          <span className="min-w-0 mr-auto">
            <span className="block text-sm font-semibold text-zinc-100">Continue {findMarket(saved.marketId).pair}, {findTimeframe(saved.viewId ?? saved.timeframeId).label}{savedOthers.map(o => o && `, ${o.market.id === saved.marketId ? '' : `${o.market.pair} `}${o.view.label}`)}</span>
            <span className="block text-xs text-zinc-500">
              Stopped at {new Date(saved.time * 1000).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' })}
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
              {shown.map(m => (
                <button key={m.id} type="button" aria-pressed={marketId === m.id} onClick={() => setMarketId(m.id)} className={`${chip(marketId === m.id)} text-left`}>
                  <span className="flex items-center gap-1.5 text-[13px] font-semibold">{m.pair}<KeyBadge market={m} /></span>
                  <span className="block text-xs text-zinc-500">{m.name}</span>
                </button>
              ))}
            </div>
            <button type="button" onClick={() => setIsPicking(true)} className="replay-button mt-3"><Search className="w-3.5 h-3.5" /> Search all markets</button>
            {isPicking && <MarketDialog market={market} startsAt={category} onPick={pickMarket} onClose={() => setIsPicking(false)} />}
            {!shown.includes(market) && <p className="mt-3 text-xs text-zinc-400">Chosen now: {market.pair}, {market.name}</p>}
          </div>
          {market.note && <p className="text-xs text-zinc-500">{market.note}</p>}
          {!hasSeconds(market) && <p className="text-xs text-zinc-500">This market has no free 1-second prices, so its shortest candle is 1 minute. Crypto, gold, EUR/USD on Binance, and the shares and indices that need no key start at 1 second.</p>}

          {needsKey && (
            <PriceKeyField value={key} onChange={setKey} />
          )}

          <div className="grid gap-6 md:grid-cols-2">
            <div>
              <h4 className="mb-2 text-xs text-zinc-500">Candle size</h4>
              <div className="replay-segment is-wrapping" role="group" aria-label="Candle size">
                {timeframesOf(market).map(t => (
                  <button key={t.id} type="button" aria-pressed={timeframe.id === t.id} onClick={() => setTimeframeId(t.id)}>{t.label}</button>
                ))}
              </div>
            </div>
            <div>
              <h4 className="mb-2 text-xs text-zinc-500">Start from</h4>
              <div className="flex flex-wrap gap-2">
                <div className="replay-segment flex-1" role="group" aria-label="Start from">
                  <button type="button" aria-pressed={!usesDate} onClick={() => setUsesDate(false)}><Dices className="w-3.5 h-3.5" /> Random day</button>
                  <button type="button" aria-pressed={usesDate} onClick={() => setUsesDate(true)}>Pick a day</button>
                </div>
                {usesDate && (
                  <>
                    <input
                      type="date" aria-label="Start day" value={date} min={since} max={latestDate} onChange={e => setDate(e.target.value)}
                      className="w-36 h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-100"
                    />
                    <input
                      type="time" aria-label="Start time, in UTC" title="Start time, in UTC" value={clock} onChange={e => setClock(e.target.value)}
                      className="w-24 h-9 px-2 rounded-lg border border-zinc-800 bg-zinc-950 text-xs text-zinc-100"
                    />
                  </>
                )}
              </div>
            </div>
          </div>

          <div>
            <h4 className="mb-2 text-xs text-zinc-500">Charts</h4>
            <div className="chart-count" role="group" aria-label="Number of charts">
              <button type="button" onClick={() => setCount(count - 1)} disabled={count === 1} className="replay-icon" aria-label="One chart less"><Minus className="w-4 h-4" /></button>
              <output className="figure">{count}</output>
              <button type="button" onClick={() => setCount(count + 1)} className="replay-icon" aria-label="One chart more"><Plus className="w-4 h-4" /></button>
            </div>
            {others.map((other, i) => (
              <div key={i} className="chart-choice" role="group" aria-label={`Chart ${i + 2}`}>
                <span className="figure">{i + 2}</span>
                <MarketPicker market={other.market} onPick={id => change(i, { market: findMarket(id) })} isWide />
                <select aria-label={`Candle size of chart ${i + 2}`} value={other.view.id} onChange={e => change(i, { view: findTimeframe(e.target.value) })} className="pane-size">
                  {timeframesOf(other.market).map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
                </select>
              </div>
            ))}
            <p className="mt-2 text-xs text-zinc-500">{count === 1 ? 'Add charts to watch several candle sizes or markets at once.' : 'All charts stand at the same moment, and you can trade on each. Use the same market to see it in several candle sizes.'}</p>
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
