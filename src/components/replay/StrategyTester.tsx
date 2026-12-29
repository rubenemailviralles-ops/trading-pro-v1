import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bookmark, FlaskConical, FolderPlus, Pencil, Play, Trash2, Wand2 } from 'lucide-react';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { TradingSystem } from '../../types';
import { describeToRecipe } from '../../replay/describe';
import { Candle } from '../../replay/engine';
import { ActiveIndicator, readRecipes, saveRecipes } from '../../replay/indicators';
import { findMarket, findTimeframe, Market, MARKETS, Timeframe, TIMEFRAMES } from '../../replay/markets';
import { loadBefore, loadRange, PriceError, readPriceKey, savePriceKey } from '../../replay/prices';
import { calculateRecipe, Recipe, ruleText, Side, TEMPLATES } from '../../replay/recipe';
import {
  defaultCost, isPeriodOffered, judge, KeptTest, nearestPeriod, PERIODS, readStrategies, reasonText, runStrategy, saveStrategies, StrategyResult, StrategySetup, StrategyTrade, toBacktests, warmUpCandles, withSignals,
} from '../../replay/strategy';
import { EquityChart } from '../EquityChart';
import { signedR, toneOf } from '../shell/Today';
import { IndicatorMaker, Signals } from './IndicatorMaker';
import { NumberField, Toggle } from './IndicatorSettings';
import { PriceKeyField } from './PriceKeyField';
import { ChartMarker, Level, ReplayChart } from './ReplayChart';

const LOG_LIMIT = 300; // the trade log shows every row at once
const LIST_STEP = 25;
const CHART_CANDLES = 1000;
const NO_INDICATORS: ActiveIndicator[] = [];
const ignore = () => {};

interface StrategyTesterProps {
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onSaveSystem: (system: TradingSystem) => void;
}

/** A finished test, with what it was run on. The form can have moved on since. */
interface Run {
  setup: StrategySetup;
  recipe: Recipe;
  market: Market;
  timeframe: Timeframe;
  candles: Candle[];
  result: StrategyResult;
}

const findStrategy = (id: string, own: Recipe[]) => own.find(r => r.id === id) ?? TEMPLATES.find(t => t.recipe.id === id)?.recipe ?? TEMPLATES[0].recipe;
const signedPct = (n: number) => `${n > 0 ? '+' : ''}${Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en') : n.toFixed(1)}%`;
const dollars = (n: number) => `${Math.round(n) < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en')}`;
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const moment = (seconds: number) => new Date(seconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });
/** One side's rules as a sentence, so the price in it needs no capital */
const sideText = (recipe: Recipe, side: Side) => {
  const rules = recipe.signals[side].map(r => ruleText(recipe, r).replace(/\bPrice(?= is | crosses |$)/g, 'price'));
  return `${side === 'buy' ? 'Buy' : 'Sell'} when ${rules.join(' and ')}`;
};
/** Lets the page show that work has started before a calculation keeps it busy */
const nextFrame = () => new Promise(resolve => { setTimeout(resolve, 30); });

/** Trades an indicator's signals over past prices and shows how that would have gone. */
export const StrategyTester: React.FC<StrategyTesterProps> = ({ isLight, winColor, lossColor, onSaveSystem }) => {
  const [saved] = useState(readStrategies);
  const [recipes, setRecipes] = useState<Recipe[]>(readRecipes);
  const [setup, setSetup] = useState<StrategySetup>(saved.setup);
  const [kept, setKept] = useState<KeptTest[]>(saved.kept);
  const [sentence, setSentence] = useState('');
  const [note, setNote] = useState('');
  const [isEditing, setIsEditing] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<PriceError | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [making, setMaking] = useState<Candle[] | null>(null);
  const [key, setKey] = useState(readPriceKey);
  const [hasKey, setHasKey] = useState(() => readPriceKey() !== '');
  const results = useRef<HTMLDivElement>(null);

  const source = findStrategy(setup.recipeId, recipes);
  const recipe = useMemo(() => withSignals(source, setup.signals), [source, setup.signals]);
  const market = findMarket(setup.marketId);
  const timeframe = findTimeframe(setup.timeframeId);
  const needsKey = market.source === 'twelvedata' && (!hasKey || Boolean(error?.needsKey));
  const isSuggested = setup.signals === null && source.signals.buy.length + source.signals.sell.length === 0;
  const hasRules = recipe.signals.buy.length + recipe.signals.sell.length > 0;
  const isBusy = progress !== null;
  const isOutdated = run !== null && (run.setup !== setup || run.recipe !== recipe);

  const change = (next: Partial<StrategySetup>) => {
    const changed = { ...setup, ...next };
    const [nextMarket, nextTimeframe] = [findMarket(changed.marketId), findTimeframe(changed.timeframeId)];
    if (nextMarket.id !== market.id && setup.costPct === defaultCost(market)) changed.costPct = defaultCost(nextMarket);
    if (!isPeriodOffered(changed.days, nextMarket, nextTimeframe)) changed.days = nearestPeriod(changed.days, nextMarket, nextTimeframe);
    setSetup(changed);
    setError(null);
    saveStrategies(changed, kept);
  };
  const keep = (next: KeptTest[]) => { setKept(next); saveStrategies(setup, next); };

  const addRecipe = (made: Recipe) => {
    const next = recipes.some(r => r.id === made.id) ? recipes.map(r => (r.id === made.id ? made : r)) : [...recipes, made];
    setRecipes(next);
    saveRecipes(next);
    setIsEditing(false);
    change({ recipeId: made.id, signals: null });
  };
  const describe = () => {
    const { recipe: made, skipped } = describeToRecipe(sentence);
    if (made.parts.length === 0) { setNote('I couldn’t find an indicator in that. Name one, such as EMA, RSI, MACD or Bollinger Bands.'); return; }
    setNote(skipped.length > 0 ? `I didn’t understand ${skipped.map(s => `“${s}”`).join(', ')}. Check the rules below.` : '');
    setSentence('');
    addRecipe(made);
  };

  const saveKey = () => {
    if (market.source !== 'twelvedata') return;
    savePriceKey(key.trim());
    setHasKey(key.trim() !== '');
  };
  const attempt = async (work: () => Promise<void>) => {
    setError(null);
    try {
      await work();
    } catch (e) {
      if (!(e instanceof PriceError)) console.error('The strategy test failed', e);
      setError(e instanceof PriceError ? e : new PriceError('The test could not be run with these settings. Change the indicator and try again.'));
    } finally {
      setProgress(null);
    }
  };

  const openMaker = () => void attempt(async () => {
    saveKey();
    setProgress('Opening…');
    const candles = await loadBefore(market, timeframe, Math.floor(Date.now() / 1000));
    if (candles.length === 0) throw new PriceError('There are no recent prices for this market. Try a longer candle size.');
    setMaking(candles);
  });

  const start = () => void attempt(async () => {
    saveKey();
    setProgress('Loading prices…');
    const now = Date.now() / 1000;
    const from = Math.max(now - setup.days * 86400, Date.parse(market.since) / 1000);
    const warmUp = warmUpCandles(recipe, market, timeframe) * timeframe.seconds;
    const candles = await loadRange(market, timeframe, Math.floor(from - warmUp), share => setProgress(`Loading prices… ${Math.round(share * 100)}%`));
    if (candles.filter(c => c.time >= from).length < 50) throw new PriceError('There are not enough prices for this test. Pick a longer period.');
    setProgress('Testing…');
    await nextFrame();
    const { buys, sells } = await calculateRecipe(recipe, candles, timeframe.seconds, {
      timeframe: timeframe.seconds >= 86400 ? '1D' : String(timeframe.seconds / 60), timezone: 'Etc/UTC', session: '24x7', tickerid: market.pair, currency: market.pair.split('/')[1],
      mintick: 1 / 10 ** market.digits, symbolType: 'forex', lastBarConfirmed: true, now: (candles[candles.length - 1].time + timeframe.seconds) * 1000, foregroundColor: '#eceff3', backgroundColor: '#0b0d12',
    }, loadIndicator);
    setRun({ setup, recipe, market, timeframe, candles, result: runStrategy(setup, candles, { buys, sells }, from, timeframe, market.digits) });
  });

  // The button is at the end of the form, where the results can be out of view
  useEffect(() => {
    if (!run || !results.current) return;
    const { top } = results.current.getBoundingClientRect();
    if (top < 0 || top > window.innerHeight * 0.4) results.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [run]);

  const keepTest = () => {
    if (!run) return;
    const { result } = run;
    keep([{
      id: `test-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`, name: run.recipe.name, setup: run.setup, from: result.from, to: result.to,
      trades: result.trades.length, returnPct: result.returnPct, winRate: result.winRate, drawdownPct: result.drawdownPct,
    }, ...kept].slice(0, 30));
  };

  const saveAsSystem = () => {
    if (!run) return;
    const { recipe: tested, result } = run;
    const rules = (['buy', 'sell'] as const).filter(s => tested.signals[s].length > 0).map(s => `${sideText(tested, s)}.`);
    onSaveSystem({
      id: `system-${Date.now()}`, name: `${tested.name} (${run.market.pair} ${run.timeframe.label})`, description: rules.join(' '),
      notes: `From a strategy test on ${run.market.pair}, ${day(result.from)} to ${day(result.to)}, ${run.timeframe.label} candles. Results are after ${run.setup.costPct}% fees each way.`,
      images: [], backtests: toBacktests(result.trades.slice(-LOG_LIMIT), run.market, run.timeframe), createdAt: new Date().toISOString(),
    });
  };

  return (
    <div className="strategy">
      <section className="panel strategy-form" aria-label="Strategy">
        <div className="space-y-6">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Test a strategy</h2>
            <form className="maker-ask" onSubmit={e => { e.preventDefault(); if (sentence.trim()) describe(); }}>
              <textarea
                rows={2} value={sentence} aria-label="Describe a strategy" placeholder="Buy when RSI crosses above 30, sell on the opposite"
                onChange={e => { setSentence(e.target.value); setNote(''); }}
                onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }}
              />
              <button type="submit" disabled={!sentence.trim()} className="replay-button" aria-label="Build the strategy"><Wand2 className="w-4 h-4" /> Build</button>
            </form>
            {note && <p role="alert" className="mt-2 text-xs text-amber-400">{note}</p>}

            <label htmlFor="strategy-indicator" className="strategy-label mt-4">Or pick an indicator</label>
            <div className="flex gap-2">
              <select id="strategy-indicator" value={source.id} onChange={e => { setIsEditing(false); setNote(''); change({ recipeId: e.target.value, signals: null }); }} className="maker-select">
                {recipes.length > 0 && <optgroup label="Made by you">{recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>}
                <optgroup label="Ready-made">{TEMPLATES.map(t => <option key={t.recipe.id} value={t.recipe.id}>{t.recipe.name}</option>)}</optgroup>
              </select>
              <button type="button" onClick={openMaker} disabled={isBusy} className="replay-button">Create</button>
            </div>

            {isEditing ? (
              <div className="mt-4">
                <Signals recipe={recipe} title="Rules" hint="These changes are for this test only. Your indicator stays as it is." onChange={next => change({ signals: next.signals })} />
                <div className="flex gap-2 mt-3">
                  <button type="button" onClick={() => setIsEditing(false)} className="replay-button">Done</button>
                  {setup.signals && <button type="button" onClick={() => change({ signals: null })} className="maker-link">Undo my changes</button>}
                </div>
              </div>
            ) : (
              <div className="strategy-rules">
                <RuleLines recipe={recipe} />
                {isSuggested && hasRules && <p className="text-xs text-zinc-500">{source.name} has no signals of its own, so these are suggested.</p>}
                <button type="button" onClick={() => setIsEditing(true)} className="maker-link"><Pencil className="w-3.5 h-3.5" /> Change the rules</button>
              </div>
            )}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-zinc-100">Past prices</h3>
            <select aria-label="Market" value={market.id} onChange={e => change({ marketId: e.target.value })} className="maker-select w-full">
              <optgroup label="Ready to use">{MARKETS.filter(m => m.source === 'binance').map(m => <option key={m.id} value={m.id}>{m.pair}, {m.name}</option>)}</optgroup>
              <optgroup label="With a free Twelve Data key">{MARKETS.filter(m => m.source === 'twelvedata').map(m => <option key={m.id} value={m.id}>{m.pair}, {m.name}</option>)}</optgroup>
            </select>
            {market.note && <p className="text-xs text-zinc-500">{market.note}</p>}
            {needsKey && <PriceKeyField value={key} onChange={setKey} />}
            <div className="replay-segment is-compact" role="group" aria-label="Candle size">
              {TIMEFRAMES.map(t => <button key={t.id} type="button" aria-pressed={timeframe.id === t.id} onClick={() => change({ timeframeId: t.id })}>{t.label}</button>)}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
              {PERIODS.filter(p => isPeriodOffered(p.days, market, timeframe)).map(p => (
                <button key={p.days} type="button" aria-pressed={setup.days === p.days} onClick={() => change({ days: p.days })} className={`replay-chip is-small ${setup.days === p.days ? 'is-selected' : ''}`}>{p.label}</button>
              ))}
            </div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Getting in and out</h3>
            <div className="maker-option">
              <span>Trade</span>
              <select aria-label="Which signals to trade" value={setup.side} onChange={e => change({ side: e.target.value as StrategySetup['side'] })} className="maker-select is-short">
                <option value="both">Buys and sells</option><option value="buy">Buys only</option><option value="sell">Sells only</option>
              </select>
            </div>
            <div className="maker-option">
              <span className="mr-auto">Stop loss</span>
              <NumberField label="Stop size" className="maker-number" value={setup.stopSize} min={0.05} max={50} isWhole={false} onChange={stopSize => change({ stopSize })} />
              <select aria-label="Stop measured in" value={setup.stopKind} onChange={e => change({ stopKind: e.target.value as StrategySetup['stopKind'] })} className="maker-select strategy-unit">
                <option value="range">× average candle</option><option value="percent">% from entry</option>
              </select>
            </div>
            <OptionalR label="Take profit" value={setup.targetR} fallback={2} onChange={targetR => change({ targetR })} />
            <OptionalR label="Trailing stop" value={setup.trailR} fallback={1} onChange={trailR => change({ trailR })} />
            <div className="maker-option"><span>Close on the opposite signal</span><Toggle label="Close on the opposite signal" checked={setup.exitsOnOpposite} onChange={exitsOnOpposite => change({ exitsOnOpposite })} /></div>
          </div>

          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Money</h3>
            <div className="maker-option"><span>Starting balance, $</span><NumberField label="Starting balance" className="maker-number strategy-wide" value={setup.balance} min={1} max={1e9} isWhole={false} onChange={balance => change({ balance })} /></div>
            <div className="maker-option"><span>Risk per trade, %</span><NumberField label="Risk per trade in percent" className="maker-number" value={setup.riskPct} min={0.01} max={100} isWhole={false} onChange={riskPct => change({ riskPct })} /></div>
            <div className="maker-option"><span>Fees and spread each way, %</span><NumberField label="Fees and spread each way in percent" className="maker-number" value={setup.costPct} min={0} max={5} isWhole={false} onChange={costPct => change({ costPct })} /></div>
          </div>

          <div className="strategy-run">
            {error && <p role="alert" className="mb-3 text-[13px] text-rose-400">{error.message}</p>}
            <button type="button" onClick={start} disabled={isBusy || !hasRules || (needsKey && !key.trim())} className="sidebar-primary w-full h-11 rounded-lg inline-flex items-center justify-center gap-2 text-sm font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
              <Play className="w-4 h-4" /> <span aria-live="polite">{progress ?? (isOutdated ? 'Test again' : 'Run the test')}</span>
            </button>
          </div>
        </div>
      </section>

      <div ref={results} className="strategy-results">
        {run
          ? <Results key={`${run.result.to}-${run.result.trades.length}-${run.result.endBalance}`} run={run} isOutdated={isOutdated} isLight={isLight} winColor={winColor} lossColor={lossColor} onKeep={keepTest} onSaveAsSystem={saveAsSystem} />
          : (
            <section className="panel strategy-empty">
              <div>
                <FlaskConical className="w-7 h-7 mx-auto text-zinc-500" />
                <h3 className="mt-3 text-sm font-semibold text-zinc-100">See how your rules would have done</h3>
                <p className="mt-1 mx-auto max-w-sm text-[13px] text-zinc-400">Every signal is traded over past prices, with fees taken off. You get the win rate, the profit and the biggest drop.</p>
              </div>
            </section>
          )}
        {kept.length > 0 && <KeptTests kept={kept} onOpen={test => { setNote(''); setIsEditing(false); change(test.setup); }} onDelete={id => keep(kept.filter(k => k.id !== id))} />}
      </div>

      {making && (
        <IndicatorMaker
          initial={null} active={NO_INDICATORS} candles={making} digits={market.digits} seconds={timeframe.seconds} pair={market.pair} isLight={isLight} winColor={winColor} lossColor={lossColor}
          onSave={made => { addRecipe(made); setMaking(null); }} onClose={() => setMaking(null)}
        />
      )}
    </div>
  );
};

const RuleLines: React.FC<{ recipe: Recipe }> = ({ recipe }) => (
  <>
    {(['buy', 'sell'] as Side[]).map(side => (
      <p key={side} className="flex items-start gap-2 text-[13px] text-zinc-200">
        {side === 'buy' ? <ArrowUp className="w-4 h-4 mt-0.5 shrink-0 text-emerald-400" /> : <ArrowDown className="w-4 h-4 mt-0.5 shrink-0 text-rose-400" />}
        <span>{recipe.signals[side].length === 0 ? `No ${side} rule` : sideText(recipe, side)}</span>
      </p>
    ))}
  </>
);

/** An exit measured in R that can be switched off. */
const OptionalR: React.FC<{ label: string; value: number | null; fallback: number; onChange: (value: number | null) => void }> = ({ label, value, fallback, onChange }) => (
  <div className="maker-option">
    <span className="mr-auto">{label}</span>
    {value !== null && <><NumberField label={`${label} in R`} className="maker-number" value={value} min={0.05} max={100} isWhole={false} onChange={onChange} /><span>R</span></>}
    <Toggle label={`Use a ${label.toLowerCase()}`} checked={value !== null} onChange={isOn => onChange(isOn ? fallback : null)} />
  </div>
);

const Tile: React.FC<{ label: string; value: string; detail: string; tone?: string }> = ({ label, value, detail, tone = 'text-zinc-100' }) => (
  <div className="strategy-tile"><span>{label}</span><strong className={`figure ${tone}`}>{value}</strong><small>{detail}</small></div>
);

interface ResultsProps {
  run: Run;
  isOutdated: boolean;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onKeep: () => void;
  onSaveAsSystem: () => void;
}

const Results: React.FC<ResultsProps> = ({ run, isOutdated, isLight, winColor, lossColor, onKeep, onSaveAsSystem }) => {
  const { result, setup, recipe, market, timeframe, candles } = run;
  const { trades } = result;
  const [selected, setSelected] = useState<StrategyTrade | null>(trades[trades.length - 1] ?? null);
  const [listed, setListed] = useState(LIST_STEP);
  const [isKept, setIsKept] = useState(false);
  const chart = useRef<HTMLElement>(null);
  const equity = useMemo(() => [setup.balance, ...trades.map(t => t.balance)], [setup.balance, trades]);
  const subtitle = `${market.pair}, ${timeframe.label} candles, ${day(result.from)} to ${day(result.to)}`;

  if (trades.length === 0) {
    return (
      <section className="panel"><div>
        <h3 className="text-base font-semibold text-zinc-100">No trades</h3>
        <p className="mt-1 text-[13px] text-zinc-400">The rules never came true together on {subtitle}. Use fewer rules, a longer period or shorter candles.</p>
      </div></section>
    );
  }

  const verdict = judge(result);
  const wins = trades.filter(t => t.r > 0).length;
  const facts: [string, string][] = [
    ['Average per trade', signedR(result.averageR)],
    ['Won for each $1 lost', result.profitFactor === null ? 'No losses' : `$${result.profitFactor.toFixed(2)}`],
    ['Fees and spread paid', dollars(result.costs)],
    ['Most losses in a row', String(result.losingStreak)],
    ['Biggest position', `${result.maxLeverage.toFixed(1)}× the account`],
    [`${market.pair} itself`, signedPct(result.holdPct)],
  ];

  return (
    <>
      <section className={`panel ${isOutdated ? 'is-outdated' : ''}`} aria-label="Result">
        <div className="space-y-5">
          <header className="flex flex-wrap items-start gap-3">
            <div className="mr-auto min-w-0">
              <h3 className="text-base font-semibold text-zinc-100">{recipe.name}</h3>
              <p className="text-xs text-zinc-500">{subtitle}</p>
            </div>
            <button type="button" disabled={isKept} onClick={() => { onKeep(); setIsKept(true); }} className="replay-button"><Bookmark className="w-4 h-4" /> {isKept ? 'Kept' : 'Keep'}</button>
            <button type="button" onClick={onSaveAsSystem} className="replay-button" title={trades.length > LOG_LIMIT ? `Saves the last ${LOG_LIMIT} trades` : undefined}><FolderPlus className="w-4 h-4" /> Save as a system</button>
          </header>
          {isOutdated && <p className="maker-note mb-0!"><span>You changed the settings. These results are from before that, so test again.</span></p>}
          <div className={`strategy-verdict is-${verdict.tone}`}>
            <strong>{verdict.title}</strong>
            <p>{verdict.text}</p>
          </div>
          <div className="strategy-tiles">
            <Tile label="Profit" value={signedPct(result.returnPct)} detail={`${dollars(setup.balance)} became ${dollars(result.endBalance)}`} tone={toneOf(result.returnPct)} />
            <Tile label="Win rate" value={`${Math.round(result.winRate)}%`} detail={`${wins} won, ${trades.length - wins} lost`} />
            <Tile label="Biggest drop" value={`${result.drawdownPct.toFixed(1)}%`} detail="From a high, open trades included" />
            <Tile label="Trades" value={String(trades.length)} detail={`${((trades.length * 7 * 86400) / (result.to - result.from)).toFixed(1)} a week`} />
          </div>
          <div className="h-60" role="img" aria-label={`Balance after each trade, from ${dollars(setup.balance)} to ${dollars(result.endBalance)}`}><EquityChart values={equity} inDollars /></div>
          <dl className="strategy-facts">
            {facts.map(([label, value]) => <div key={label}><dt>{label}</dt><dd className="figure">{value}</dd></div>)}
          </dl>
          {result.maxLeverage > 20 && <p className="text-xs text-amber-400">The stops were so tight that the biggest position was {Math.round(result.maxLeverage)}× the account. Many brokers do not allow that. A wider stop makes the test more realistic.</p>}
          <table className="strategy-table">
            <caption>Does it hold up?</caption>
            <thead><tr><th scope="col">Period</th><th scope="col">Trades</th><th scope="col">Win rate</th><th scope="col">Result</th></tr></thead>
            <tbody>
              {result.halves.map((h, i) => (
                <tr key={i}><th scope="row">{i === 0 ? 'First half' : 'Second half'}</th><td>{h.trades}</td><td>{h.trades === 0 ? '–' : `${Math.round(h.winRate)}%`}</td><td className={toneOf(h.totalR)}>{signedR(h.totalR)}</td></tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {selected && (
        <section ref={chart} className="panel replay-main" aria-label="Trade on the chart">
          <div>
            <header className="flex flex-wrap items-baseline gap-x-3 px-4 py-3 text-[13px]">
              <h3 className="font-semibold text-zinc-100">{selected.position.direction === 'long' ? 'Buy' : 'Sell'} at {selected.position.entry.toFixed(market.digits)}</h3>
              <span className="mr-auto text-xs text-zinc-500">{moment(selected.position.openedAt)} UTC. {selected.reason === 'end' ? reasonText(selected) : `Closed by: ${reasonText(selected).toLowerCase()}`}</span>
              <span className={`figure font-semibold ${toneOf(selected.r)}`}>{signedR(selected.r)}</span>
            </header>
            <div className="strategy-chart"><TradeChart run={run} trade={selected} isLight={isLight} winColor={winColor} lossColor={lossColor} candles={candles} /></div>
          </div>
        </section>
      )}

      <section className="panel" aria-label="Trades">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">Every trade</h3>
          <p className="mt-0.5 text-xs text-zinc-500">Pick one to see it on the chart. Times are UTC.</p>
          <ul className="mt-3 -mx-2">
            {trades.slice(-listed).reverse().map(t => (
              <li key={t.position.openedAt}>
                <button type="button" aria-pressed={selected === t} onClick={() => { setSelected(t); chart.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }} className="strategy-trade">
                  <span className={t.position.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{t.position.direction === 'long' ? 'Buy' : 'Sell'}</span>
                  <span>{moment(t.position.openedAt)}</span>
                  <span className="max-sm:hidden">{reasonText(t)}</span>
                  <span className={`figure ${toneOf(t.r)}`}>{signedR(t.r)}</span>
                  <span className="figure">{dollars(t.money)}</span>
                </button>
              </li>
            ))}
          </ul>
          {trades.length > listed && <button type="button" onClick={() => setListed(listed + LIST_STEP * 4)} className="replay-button mt-3">Show more</button>}
        </div>
      </section>

      <p className="replay-credit">
        A trade opens at the next candle’s opening price after its signal, and one trade is open at a time. If a candle touches both the stop and the target, the stop counts. Overnight interest is not included.
        Past results do not predict future ones. Prices: {market.source === 'binance'
          ? <a href="https://data.binance.vision" target="_blank" rel="noreferrer">Binance Vision (CC BY-NC-SA 4.0)</a>
          : <a href="https://twelvedata.com" target="_blank" rel="noreferrer">Data provided by Twelve Data</a>}.
      </p>
    </>
  );
};

/** The candles around one trade, with its levels and the indicator that gave the signal. */
const TradeChart: React.FC<{ run: Run; trade: StrategyTrade; candles: Candle[]; isLight: boolean; winColor: string; lossColor: string }> = ({ run, trade, candles, isLight, winColor, lossColor }) => {
  const { recipe, market, timeframe } = run;
  const { position, exit, reason } = trade;
  // Levels are hit during a candle, and count from its end. An opposite signal closes at a candle's start.
  const exitTime = reason === 'signal' ? exit.time : exit.time - timeframe.seconds;
  const shown = useMemo(() => {
    const end = candles.findIndex(c => c.time >= exitTime) + 20;
    return candles.slice(Math.max(0, end - CHART_CANDLES), end);
  }, [candles, exitTime]);
  // The chart knows Michael's bands by their id, without the tested rules, so what was tested gets an id of its own
  const recipes = useMemo(() => [{ ...recipe, id: `tested-${recipe.id}` }], [recipe]);
  const indicators = useMemo((): ActiveIndicator[] => [{ key: 'tested', id: recipes[0].id, inputs: {}, plots: {} }], [recipes]);
  const levels = useMemo((): Level[] => [
    { name: 'entry', price: position.entry, label: position.direction === 'long' ? 'Bought' : 'Sold', isDraggable: false },
    { name: 'stop', price: position.stop, label: position.stop === position.initialStop ? 'Stop' : 'Trailing stop', isDraggable: false },
    ...(position.target === null ? [] : [{ name: 'target' as const, price: position.target, label: 'Target', isDraggable: false }]),
  ], [position]);
  const markers = useMemo((): ChartMarker[] => [
    { time: position.openedAt, direction: position.direction, text: '' },
    { time: exitTime, direction: position.direction, text: signedR(trade.r), isExit: true },
  ], [position, exitTime, trade.r]);
  return (
    <ReplayChart
      viewKey={`strategy-${market.id}-${timeframe.id}-${position.openedAt}`} candles={shown} digits={market.digits} seconds={timeframe.seconds} pair={market.pair} levels={levels} markers={markers}
      indicators={indicators} recipes={recipes} isLight={isLight} winColor={winColor} lossColor={lossColor} onMoveLevel={ignore} onIndicatorFailed={ignore}
    />
  );
};

const KeptTests: React.FC<{ kept: KeptTest[]; onOpen: (test: KeptTest) => void; onDelete: (id: string) => void }> = ({ kept, onOpen, onDelete }) => (
  <section className="panel" aria-label="Kept tests">
    <div>
      <h3 className="text-sm font-semibold text-zinc-100">Kept tests</h3>
      <p className="mt-0.5 text-xs text-zinc-500">Pick one to load its settings.</p>
      <ul className="mt-3 -mx-2">
        {kept.map(test => (
          <li key={test.id} className="flex items-center">
            <button type="button" onClick={() => onOpen(test)} className="strategy-kept">
              <span className="min-w-0">
                <span className="block truncate text-[13px] font-medium text-zinc-100">{test.name}</span>
                <span className="block text-xs text-zinc-500">{findMarket(test.setup.marketId).pair}, {findTimeframe(test.setup.timeframeId).label}, {day(test.from)} to {day(test.to)}</span>
              </span>
              <span><b className={`figure ${toneOf(test.returnPct)}`}>{signedPct(test.returnPct)}</b><small>Profit</small></span>
              <span><b className="figure">{Math.round(test.winRate)}%</b><small>Win rate</small></span>
              <span><b className="figure">{test.drawdownPct.toFixed(1)}%</b><small>Drop</small></span>
              <span className="max-sm:hidden"><b className="figure">{test.trades}</b><small>Trades</small></span>
            </button>
            <button type="button" onClick={() => onDelete(test.id)} className="maker-icon" aria-label={`Delete the kept test ${test.name}`}><Trash2 className="w-4 h-4" /></button>
          </li>
        ))}
      </ul>
    </div>
  </section>
);
