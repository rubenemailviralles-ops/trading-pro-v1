import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Check, Loader2, Sparkles } from 'lucide-react';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import type { Candle } from '../../replay/engine';
import type { Market, Timeframe } from '../../replay/markets';
import { loadRange, PriceError } from '../../replay/prices';
import type { Recipe } from '../../replay/recipe';
import { fitSetup, StrategyResult, StrategySetup, warmUpCandles } from '../../replay/strategy';
import { findBest, Found, judgeFound, Knob, knobsOf, MOST_KNOBS, Score, SEARCH_SHARE, Strategy, usualKnobs } from '../../replay/tune';
import { signedR, toneOf } from '../shell/Today';

interface BestSettingsProps {
  /** The finished test that the search starts from */
  run: { setup: StrategySetup; recipe: Recipe; market: Market; timeframe: Timeframe; candles: Candle[]; result: StrategyResult };
  /** The user's drawings, when the strategy trades on them */
  drawings?: unknown[];
  isOutdated: boolean;
  onUse: (best: Strategy) => void;
}

const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
// How often the same unseen prices were used, as each look makes them a little less unseen
const looks = new Map<string, number>();

/** Tries other numbers for the tested strategy on most of the period, and checks the best ones on the rest. */
export const BestSettings: React.FC<BestSettingsProps> = ({ run, drawings, isOutdated, onUse }) => {
  const { market, timeframe, result } = run;
  const own = useMemo<Strategy>(() => ({ recipe: run.recipe, setup: fitSetup(run.setup, run.recipe) }), [run]);
  const knobs = useMemo(() => knobsOf(own), [own]);
  const [picked, setPicked] = useState(() => usualKnobs(knobs));
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [found, setFound] = useState<Found | null>(null);
  const [count, setCount] = useState(0);
  const [isUsed, setIsUsed] = useState(false);
  const work = useRef<AbortController | null>(null);
  useEffect(() => () => work.current?.abort(), []);
  if (knobs.length === 0) return null;

  const chosen = knobs.filter(k => picked.includes(k.id));
  const split = result.from + (result.to - result.from) * SEARCH_SHARE;
  const toggle = (id: string) => setPicked(picked.includes(id) ? picked.filter(p => p !== id) : [...picked, id]);

  const start = async () => {
    const control = new AbortController();
    work.current = control;
    setError(null);
    setFound(null);
    setIsUsed(false);
    setProgress(0);
    try {
      // Longer averages need more candles before the first trade. Twelve Data allows few requests, so there the test's own must do.
      const slowest = chosen.reduce((s, k) => k.apply(s, k.values[k.values.length - 1]), own);
      const warmUp = warmUpCandles(slowest.recipe, market, timeframe, slowest.setup) * timeframe.seconds;
      const loaded = market.source === 'binance' ? await loadRange(market, timeframe, Math.floor(result.from - warmUp)) : run.candles;
      control.signal.throwIfAborted();
      const candles = loaded.filter(c => c.time < result.to); // a new candle can have closed since the test
      const best = await findBest(own, chosen, { candles, market, timeframe, from: result.from, to: result.to, drawings }, loadIndicator, setProgress, control.signal);
      if (best.unseen) {
        const key = `${market.id} ${timeframe.id} ${run.setup.days}`;
        looks.set(key, (looks.get(key) ?? 0) + 1);
        setCount(looks.get(key)!);
      }
      setFound(best);
    } catch (e) {
      if (control.signal.aborted) return;
      if (!(e instanceof PriceError)) console.error('The search for settings failed', e);
      setError(e instanceof PriceError ? e.message : 'The search failed with these settings. Vary something else and try again.');
    } finally {
      if (work.current === control) setProgress(null);
    }
  };
  const stop = () => { work.current?.abort(); work.current = null; setProgress(null); };

  return (
    <section className="panel" aria-label="Best settings">
      <div className="space-y-4">
        <div>
          <h3 className="text-base font-semibold text-zinc-100">Find the best settings</h3>
          <p className="mt-1 text-[13px] text-zinc-400">
            I try other numbers on {day(result.from)} to {day(split)}. Then I check the best ones on {day(split)} to {day(result.to)}, which the search never sees, so lucky settings can’t fool you.
          </p>
        </div>
        <div>
          <p id="knobs-label" className="strategy-label">Vary up to {MOST_KNOBS}</p>
          <div className="flex flex-wrap gap-2" role="group" aria-labelledby="knobs-label">
            {knobs.map(k => {
              const isOn = picked.includes(k.id);
              return (
                <button key={k.id} type="button" aria-pressed={isOn} disabled={progress !== null || (!isOn && picked.length >= MOST_KNOBS)} onClick={() => toggle(k.id)} className={`replay-chip is-small knob-chip ${isOn ? 'is-selected' : ''}`}>
                  {isOn && <Check className="w-3.5 h-3.5 shrink-0" />}<span>{k.name}</span>
                </button>
              );
            })}
          </div>
        </div>
        {error && <p role="alert" className="text-[13px] text-rose-400">{error}</p>}
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={() => void start()} disabled={progress !== null || chosen.length === 0 || isOutdated} className="replay-button">
            {progress === null ? <Sparkles className="w-4 h-4" /> : <Loader2 className="w-4 h-4 animate-spin" />}
            <span aria-live="polite">{progress === null ? (found ? 'Search again' : 'Find the best settings') : `Trying settings… ${Math.round(progress * 100)}%`}</span>
          </button>
          {progress !== null && <button type="button" onClick={stop} className="maker-link">Stop</button>}
          {isOutdated && progress === null && <p className="text-xs text-zinc-500">You changed the settings, so run the test again first.</p>}
        </div>
        {found && <FoundSettings found={found} looks={count} isUsed={isUsed} onUse={() => { onUse(found.best); setIsUsed(true); }} />}
      </div>
    </section>
  );
};

const FoundSettings: React.FC<{ found: Found; looks: number; isUsed: boolean; onUse: () => void }> = ({ found, looks: count, isUsed, onUse }) => {
  const { changes, searched, unseen, tried, counted, profitable, values } = found;
  const verdict = judgeFound(found);
  const rows: [string, Score, Score][] = [[`Searched, until ${day(found.split)}`, searched.own, searched.best], ...(unseen ? [[`Unseen, from ${day(found.split)}`, unseen.own, unseen.best] as [string, Score, Score]] : [])];
  return (
    <div className="space-y-5">
      <div className={`strategy-verdict is-${verdict.tone}`} role="status"><strong>{verdict.title}</strong><p>{verdict.text}</p></div>
      {unseen && (
        <>
          <dl className="strategy-facts">
            {changes.map(({ knob, value }) => (
              <div key={knob.id}><dt>{knob.name}</dt><dd className="figure shrink-0">{value === knob.own ? `${knob.text(value)}, as it was` : `${knob.text(knob.own)} → ${knob.text(value)}`}</dd></div>
            ))}
          </dl>
          <table className="strategy-table">
            <caption>Result after fees</caption>
            <thead><tr><th scope="col">Prices</th><th scope="col">Your settings</th><th scope="col">Best found</th></tr></thead>
            <tbody>
              {rows.map(([label, own, best]) => (
                <tr key={label}><th scope="row">{label}</th>{[own, best].map((s, i) => <td key={i}><span className={toneOf(s.totalR)}>{signedR(s.totalR)}</span><small className="found-detail"><span>{s.trades} {s.trades === 1 ? 'trade' : 'trades'},</span> <span>{s.winRate.toFixed(0)}% won</span></small></td>)}</tr>
              ))}
            </tbody>
          </table>
        </>
      )}
      {counted > 0 && (
        <details className="found-values">
          <summary>How each value did while searching</summary>
          <p>Average result per trade, over all settings with that value. {profitable} of the {counted} settings with enough trades made money{tried > counted ? `, and ${tried - counted} had too few trades` : ''}.</p>
          {values.map(({ knob, rows: list }) => <ValueRow key={knob.id} knob={knob} rows={list} best={changes.find(c => c.knob.id === knob.id)!.value} />)}
        </details>
      )}
      {count > 2 && <p className="maker-note"><span>You have now checked {count} searches on the same unseen prices. Each one makes a lucky result more likely, so confirm the next winner on another market or on demo.</span></p>}
      {unseen && <button type="button" onClick={onUse} disabled={isUsed} className={`replay-button ${verdict.isAdvised ? 'is-strong' : ''}`}>{isUsed ? 'Filled in. Test again to see them' : verdict.isAdvised ? 'Use these settings' : 'Use them anyway'}</button>}
    </div>
  );
};

const ValueRow: React.FC<{ knob: Knob; rows: { value: number; averageR: number | null }[]; best: number }> = ({ knob, rows, best }) => (
  <div>
    <h4>{knob.name}</h4>
    <ul>
      {rows.map(({ value, averageR }) => (
        <li key={value} className={value === best ? 'is-best' : ''}>
          <span>{knob.text(value)}</span><b className={`figure ${averageR === null ? 'text-zinc-500' : toneOf(averageR)}`}>{averageR === null ? 'Too few' : signedR(averageR)}</b>
          {(value === best || value === knob.own) && <small>{value === best ? 'Best value' : 'Your value'}</small>}
        </li>
      ))}
    </ul>
  </div>
);
