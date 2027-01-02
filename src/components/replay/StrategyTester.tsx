import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Bookmark, CandlestickChart, FlaskConical, FolderPlus, Pencil, Play, Plus, Trash2, Wand2 } from 'lucide-react';
import { loadIndicator } from 'lightweight-charts-indicators/loader';
import { TradingSystem } from '../../types';
import { readStrategy } from '../../replay/describe';
import { drawnKinds, drawnNoun, hasDrawn, Piece, piecesFor, piecesOf } from '../../replay/drawn';
import { Candle } from '../../replay/engine';
import { Example, EXAMPLES_NEEDED, readExamples, saveExamples } from '../../replay/examples';
import { ActiveIndicator, readRecipes, saveRecipes } from '../../replay/indicators';
import { findMarket, findTimeframe, fitTimeframe, Market, Timeframe, timeframesOf } from '../../replay/markets';
import { loadBefore, loadRange, PriceError, readPriceKey, savePriceKey } from '../../replay/prices';
import { chartsOf, drawnChart, useChartStore } from '../../replay/savedCharts';
import { calculateRecipe, emptyRecipe, eventsOf, isOnPrice, isPattern, partName, Recipe, RecipeDrawing, refName, refsOf, rulesText, Side, singleRecipe, SINGLES, TEMPLATES } from '../../replay/recipe';
import { Sample, sampleRecipe, SAMPLES, sampleSetup } from '../../replay/samples';
import {
  defaultCost, describedSetup, drawnIn, fitSetup, hoursText, judge, KeptTest, MOST_PARTS, nearestPeriod, Part, periodsFor, readStrategies, runStrategy, saveStrategies, SESSIONS, setupLines, signalsFor, Sizing, sizingText, StrategyResult, StrategySetup, toBacktests, TradingHours, usesFlow, warmUpCandles, withSignals,
} from '../../replay/strategy';
import { runPart, sourceOf } from '../../code/calculate';
import { codePartOf, exitsOf, isSameWork, recipeOfCode } from '../../code/recipeOf';
import { envOf } from '../../code/run';
import { resultOfTrades } from '../../code/trades';
import { CodeError } from '../../code/types';
import { CodeForm, ReadCode, Way, WaySwitch } from '../code/CodeForm';
import { CodeReport, foundIn } from '../code/CodeReport';
import { indicatorContext } from '../../replay/tune';
import { isTrailing, TRAIL_SIZES, TrailKind } from '../../replay/trails';
import { EquityChart } from '../EquityChart';
import { signedR, toneOf } from '../shell/Today';
import { drawnMenu, IndicatorMaker, Signals } from './IndicatorMaker';
import { BestSettings } from './BestSettings';
import { ChartReplay } from './ChartReplay';
import { ExampleCheck } from './ExampleCheck';
import { NumberField, Toggle } from './IndicatorSettings';
import { MarketPicker } from './MarketPicker';
import { SampleSystems } from './SampleSystems';
import { PriceKeyField } from './PriceKeyField';
import { TestPlayer } from './TestPlayer';
import { WAYS, wayText } from './TradeTicket';
import { localeOr } from '../../i18n';
import { makePlan } from '../../systemPlan';

const LOG_LIMIT = 300; // the trade log shows every row at once
const NO_INDICATORS: ActiveIndicator[] = [];
const NO_SYSTEMS: TradingSystem[] = [];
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
  /** The indicator as it looks on the chart */
  drawing: RecipeDrawing;
  /** The user's drawings as prices, and the chart that they are on */
  drawn: Piece[];
  chartId: string | null;
  /** What to know about how the drawings were used */
  note: string | null;
  /** Parts of the description that this did not test */
  leftOut: string[];
}

/** What came of reading a description. */
interface Reading {
  recipeId: string | null;
  skipped: string[];
  untestable: string[];
  assumed: string[];
  fixes: { from: string; to: string }[];
}

const findStrategy = (id: string, own: Recipe[]) => own.find(r => r.id === id) ?? sampleRecipe(id) ?? TEMPLATES.find(t => t.recipe.id === id)?.recipe ?? singleRecipe(id) ?? TEMPLATES[0].recipe;
const signedPct = (n: number) => `${n > 0 ? '+' : ''}${Math.abs(n) >= 100 ? Math.round(n).toLocaleString('en') : n.toFixed(1)}%`;
const dollars = (n: number) => `${Math.round(n) < 0 ? '-' : ''}$${Math.abs(Math.round(n)).toLocaleString('en')}`;
const day = (seconds: number) => new Date(seconds * 1000).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
/** One side's rules as a sentence, so the price in it needs no capital */
const sideText = (recipe: Recipe, side: Side) => `${side === 'buy' ? 'Buy' : 'Sell'} when ${rulesText(recipe, recipe.signals[side])}`;
const joined = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);
const ownZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
const NO_RULES: Recipe['signals'] = { buy: [], sell: [] };
const EXIT_HEADINGS = { buy: 'Close buys when', sell: 'Close sells when' };
const WEEK = [['Mon', 1], ['Tue', 2], ['Wed', 3], ['Thu', 4], ['Fri', 5], ['Sat', 6], ['Sun', 0]] as const;
/** Lets the page show that work has started before a calculation keeps it busy */
const nextFrame = () => new Promise(resolve => { setTimeout(resolve, 30); });

/** Trades an indicator's signals over past prices and shows how that would have gone. */
export const StrategyTester: React.FC<StrategyTesterProps> = ({ isLight, winColor, lossColor, onSaveSystem }) => {
  const [saved] = useState(readStrategies);
  const [recipes, setRecipes] = useState<Recipe[]>(readRecipes);
  const [setup, setSetup] = useState<StrategySetup>(saved.setup);
  const [kept, setKept] = useState<KeptTest[]>(saved.kept);
  const [sentence, setSentence] = useState('');
  const [reading, setReading] = useState<Reading | null>(null);
  const [examples, setExamples] = useState<Example[]>(readExamples);
  /** The user is showing trades on the replay chart */
  const [isShowing, setIsShowing] = useState(false);
  const [isEditing, setIsEditing] = useState(false);
  const [progress, setProgress] = useState<string | null>(null);
  const [error, setError] = useState<PriceError | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  /** The figures wait for the chart to reach the end */
  const [isWatched, setIsWatched] = useState(false);
  const showFigures = useCallback(() => setIsWatched(true), []);
  const [making, setMaking] = useState<Candle[] | null>(null);
  const [key, setKey] = useState(readPriceKey);
  const [hasKey, setHasKey] = useState(() => readPriceKey() !== '');
  const results = useRef<HTMLDivElement>(null);
  const runs = useRef(0);

  const source = findStrategy(setup.recipeId, recipes);
  const codePart = codePartOf(source);
  const [way, setWay] = useState<Way>(codePart ? 'code' : 'words');
  const [found, setFound] = useState<{ id: string; text: string; candles: number } | null>(null);
  /** The indicator whose test starts as soon as its settings are there */
  const wanted = useRef<string | null>(null);
  const recipe = useMemo(() => withSignals(source, setup.signals), [source, setup.signals]);
  const market = findMarket(setup.marketId);
  const timeframe = findTimeframe(setup.timeframeId);
  const needsKey = market.source === 'twelvedata' && (!hasKey || Boolean(error?.needsKey));
  const isSuggested = setup.signals === null && source.signals.buy.length + source.signals.sell.length === 0;
  const hasRules = recipe.signals.buy.length + recipe.signals.sell.length > 0;
  const isBusy = progress !== null;
  const fitted = useMemo(() => fitSetup(setup, recipe), [setup, recipe]);
  // The user's own drawings on this market, which rules can trade on
  const store = useChartStore();
  const drawnCharts = chartsOf(store, market.id).filter(c => c.drawings.length > 0);
  const drawnOn = drawnChart(store, market.id, setup.chartId);
  const kinds = drawnOn ? drawnKinds(drawnOn.drawings) : [];
  const drawnRefs = drawnIn(fitted, recipe);
  const ruleKinds = drawnMenu(drawnOn?.drawings);
  const stopLines = useMemo(() => {
    const lines = refsOf(recipe).filter(r => isOnPrice(recipe, r) && !['open', 'high', 'low', 'close'].includes(r));
    // A stop that was described can be on a level that is no line of the indicator
    return setup.stopRef && !setup.stopRef.startsWith('drawn-') && !lines.includes(setup.stopRef) ? [...lines, setup.stopRef] : lines;
  }, [recipe, setup.stopRef]);
  const isOutdated = run !== null && (run.setup !== setup || run.recipe !== recipe);

  const change = (next: Partial<StrategySetup>) => {
    const changed = { ...setup, ...next };
    const nextMarket = findMarket(changed.marketId);
    const nextTimeframe = fitTimeframe(nextMarket, findTimeframe(changed.timeframeId));
    changed.timeframeId = nextTimeframe.id;
    if (next.costPct === undefined && nextMarket.id !== market.id && setup.costPct === defaultCost(market)) changed.costPct = defaultCost(nextMarket);
    // The trades of a strategy in code are its own, until the user wants to trade its signals another way
    if (next.recipeId !== undefined && !('isOwnTrades' in next)) changed.isOwnTrades = codePartOf(findStrategy(next.recipeId, recipes))?.code.isStrategy || undefined;
    changed.days = nearestPeriod(changed.days, nextMarket, nextTimeframe);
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
    change({ recipeId: made.id, signals: null, exits: NO_RULES });
  };
  /** The quickest way to trade what was drawn: buy where price bounces up from it, sell where it turns down */
  const tradeDrawings = () => {
    setReading(null);
    addRecipe({ ...emptyRecipe('My drawings'), id: 'my-drawings', signals: { buy: [{ left: 'drawn-bounce-up.any', test: 'appears', right: 0 }], sell: [{ left: 'drawn-bounce-down.any', test: 'appears', right: 0 }] } });
    change({ recipeId: 'my-drawings', signals: null, exits: NO_RULES, stopKind: 'line', stopRef: 'drawn-stop.any', targetR: 2, targetKind: 'R', exitsOnOpposite: false });
  };
  const readCode = ({ source: code, result, candles }: ReadCode) => {
    // Changed code is the same strategy, unless a kept test needs it as it was
    const before = codePart && isSameWork(codePart.code.text, code.text) && !kept.some(k => k.setup.recipeId === source.id) ? source : null;
    const own = recipeOfCode(code, result, candles, before);
    const { key, code: part } = codePartOf(own)!;
    setReading(null);
    setFound({ id: own.id, text: foundIn(result), candles: candles.length });
    addRecipe(own);
    change({ recipeId: own.id, signals: null, exits: exitsOf(part, key), isOwnTrades: part.isStrategy || undefined, ...(part.isStrategy ? {} : { exitsOnOpposite: true }) });
    wanted.current = own.id;
  };
  const keepExamples = (next: Example[]) => { setExamples(next); saveExamples(next); };
  /** Takes over what the example trades showed. Other rules on other lines go in a copy, so the user's own indicator stays as it is. */
  const adjust = (made: Recipe | null, next: Partial<StrategySetup>) => {
    if (!made) { change(next); return; }
    const own = source.id.endsWith('-shown') ? { ...made, id: source.id, name: source.name } : { ...made, id: `${source.id}-shown`, name: `${source.name}, as I trade it` };
    const list = recipes.some(r => r.id === own.id) ? recipes.map(r => (r.id === own.id ? own : r)) : [...recipes, own];
    setRecipes(list);
    saveRecipes(list);
    change({ ...next, recipeId: own.id, signals: null });
  };
  const describe = () => {
    const { recipe: made, setup: said, assumed, ...rest } = readStrategy(sentence, market, ownZone(), kinds);
    if (made.signals.buy.length + made.signals.sell.length === 0) { setReading({ ...rest, recipeId: null, assumed: [] }); return; }
    // Trying other words changes the same strategy, unless a kept test needs it as it was
    const previous = reading?.recipeId && !kept.some(k => k.setup.recipeId === reading.recipeId) ? recipes.find(r => r.id === reading.recipeId) : undefined;
    const own = previous ? { ...made, id: previous.id } : made;
    const next = describedSetup(setup, own.id, said);
    setReading({ ...rest, recipeId: own.id, assumed: [...assumed, ...next.assumed] });
    addRecipe(own);
    change(next.setup);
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
      if (e instanceof CodeError) { setError(new PriceError(`Your code could not be tested. ${e.message}`)); return; }
      if (!(e instanceof PriceError)) console.error('The strategy test failed', e);
      setError(e instanceof PriceError ? e : new PriceError('The test could not be run with these settings. Change the indicator and try again.'));
    } finally {
      setProgress(null);
    }
  };

  const showTrades = () => { saveKey(); setRun(null); setIsShowing(true); };
  const openMaker = () => void attempt(async () => {
    saveKey();
    setProgress('Opening…');
    const candles = await loadBefore(market, timeframe, Math.floor(Date.now() / 1000));
    if (candles.length === 0) throw new PriceError('There are no recent prices for this market. Try a longer candle size.');
    setMaking(candles);
  });

  const start = () => void attempt(async () => {
    saveKey();
    if (market.source !== 'binance' && usesFlow(fitted, recipe)) throw new PriceError(`What was bought and sold is not known for ${market.pair}. Pick a crypto market such as BTC/USD to test order flow.`);
    setProgress('Loading prices…');
    const now = Date.now() / 1000;
    const from = Math.max(now - setup.days * 86400, Date.parse(market.since) / 1000);
    const warmUp = warmUpCandles(recipe, market, timeframe, fitted) * timeframe.seconds;
    const candles = await loadRange(market, timeframe, Math.floor(from - warmUp), share => setProgress(`Loading prices… ${Math.round(share * 100)}%`));
    if (candles.filter(c => c.time >= from).length < 50) throw new PriceError('There are not enough prices for this test. Pick a longer period.');
    setProgress('Testing…');
    await nextFrame();
    const drawn = drawnOn ? piecesOf(drawnOn.drawings, candles, timeframe.seconds, setup.isDrawnAlways) : [];
    const used = piecesFor(drawnRefs, drawn);
    if (drawnRefs.length > 0) {
      const missing = drawnRefs.find(ref => piecesFor([ref], drawn).length === 0);
      if (missing && hasDrawn(missing, kinds)) throw new PriceError(`Price never came to ${drawnNoun(missing)} in this period, or there are no prices from when you drew it. Try a longer period.`);
      if (missing) throw new PriceError(`These rules need ${drawnNoun(missing)}, and ${drawnOn ? `“${drawnOn.name}” has none` : `you have no saved drawings on ${market.pair}`}. Draw it in Chart replay or on the live chart first.`);
    }
    const countsFrom = candles[Math.min(candles.length - 1, Math.min(...used.map(p => p.from)))]?.time;
    const isLate = used.length > 0 && countsFrom > from + (now - from) * 0.1;
    const context = indicatorContext(market, timeframe, candles);
    const calculated = await calculateRecipe(recipe, candles, timeframe.seconds, context, loadIndicator, drawn);
    const own = setup.isOwnTrades && codePart ? await runPart(codePart.code, codePart.inputs, candles, timeframe.seconds, context) : null;
    setIsWatched(false);
    runs.current++;
    setRun({
      drawn, chartId: drawnOn?.id ?? null, note: isLate ? `Your drawings only count from ${day(countsFrom)}, when the first of them could have been drawn. To use them before that too, choose “The whole test” under Your drawings.` : null,
      setup, drawing: calculated, recipe, market, timeframe, candles, result: own ? resultOfTrades(setup, candles, own.trades, from, timeframe.seconds) : runStrategy(fitted, candles, signalsFor(fitted, candles, calculated, drawn, recipe), from, timeframe, market.digits),
      leftOut: reading?.recipeId === recipe.id ? [...reading.untestable, ...reading.skipped.map(s => `“${s}”`)] : [],
    });
  });

  useEffect(() => {
    if (wanted.current !== setup.recipeId || isBusy) return;
    wanted.current = null;
    if (hasRules) start();
  }, [setup, recipes]);
  /** A sample is loaded and tested at once. The test starts once its settings are in place. */
  const [isStarting, setIsStarting] = useState(false);
  const runSample = (sample: Sample) => {
    setReading(null);
    setIsEditing(false);
    if (!sentence.trim() || SAMPLES.some(s => s.text === sentence)) setSentence(sample.text); // never over the user's own words
    change(sampleSetup(sample, setup.balance));
    setIsStarting(true);
  };
  useEffect(() => {
    if (!isStarting) return;
    setIsStarting(false);
    start();
  }, [isStarting]);

  // The button is at the end of the form, where the results can be out of view
  useEffect(() => {
    if (!run || !results.current) return;
    const { top } = results.current.getBoundingClientRect();
    if (top < 0 || top > window.innerHeight * 0.4) results.current.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [run]);

  /** Fills in the settings that a search found. Other lengths go in a copy, so the user's own indicator stays as it is. */
  const takeBest = ({ recipe: tuned, setup: best }: { recipe: Recipe; setup: StrategySetup }) => {
    const base = recipe.id.replace(/-best\w*$/, '');
    // A kept test needs its own copy as it was
    const id = kept.some(k => k.setup.recipeId === `${base}-best`) ? `${base}-best${Date.now().toString(36)}` : `${base}-best`;
    // "EMA 9 + EMA 21" is no longer right once the lengths are others
    const name = recipe.parts.reduce((text, part, i) => text.replace(partName(part), () => partName(tuned.parts[i])), recipe.name);
    const own = { ...tuned, id, name: name.endsWith(', best settings') ? name : `${name}, best settings` };
    const list = [...recipes.filter(r => r.id !== id), own];
    setRecipes(list);
    saveRecipes(list);
    setReading(null);
    change({ ...best, recipeId: id, signals: null, isOwnTrades: best.isOwnTrades });
  };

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
    const rules = [...(['buy', 'sell'] as const).filter(s => tested.signals[s].length > 0).map(s => sideText(tested, s)), ...setupLines(fitSetup(run.setup, tested), tested)].map(line => `${line}.`);
    onSaveSystem({
      id: `system-${Date.now()}`, name: `${tested.name} (${run.market.pair} ${run.timeframe.label})`, description: rules.join(' '),
      notes: `From a strategy test on ${run.market.pair}, ${day(result.from)} to ${day(result.to)}, ${run.timeframe.label} candles. Results are after ${run.setup.costPct}% fees each way.`,
      images: [], backtests: toBacktests(result.trades.slice(-LOG_LIMIT), run.market, run.timeframe), createdAt: new Date().toISOString(), plan: makePlan(tested, run.setup),
    });
  };

  if (isShowing) {
    return (
      <ChartReplay
        systems={NO_SYSTEMS} activeSystemId="" isLight={isLight} winColor={winColor} lossColor={lossColor} onLogTrade={ignore} onUpdateTrade={ignore} onRemoveTrade={ignore}
        lesson={{
          market, timeframe, examples, onExample: e => keepExamples([...examples, e]), onDelete: id => keepExamples(examples.filter(e => e.id !== id)),
          onClose: () => { setRecipes(readRecipes()); setIsShowing(false); },
        }}
      />
    );
  }

  return (
    <div className="strategy">
      <section className="panel strategy-form" aria-label="Strategy">
        <div className="space-y-6">
          <div>
            <h2 className="text-base font-semibold text-zinc-100">Test a strategy</h2>
            <WaySwitch way={way} onChange={setWay} />
            {way === 'code' && <>
              <CodeForm
                key={codePart ? source.id : 'new'} initial={codePart && sourceOf(codePart.code, codePart.inputs)} onRead={readCode} runLabel="Run and test it" isDisabled={isBusy || (needsKey && !key.trim())}
                env={envOf({ tickerid: market.pair, mintick: 1 / 10 ** market.digits }, timeframe.seconds)}
                load={async () => { saveKey(); return loadBefore(market, timeframe, Math.floor(Date.now() / 1000)); }}
              />
              {codePart && <div className="mt-3"><CodeReport code={codePart.code} found={found?.id === source.id ? found : null} /></div>}
            </>}
            {way === 'words' && <><form className="maker-ask" onSubmit={e => { e.preventDefault(); if (sentence.trim()) describe(); }}>
              <textarea
                rows={5} value={sentence} aria-label="Describe a strategy" placeholder="Explain your system in your own words. For example: Buy when the 9 EMA crosses above the 21 EMA and RSI is above 50. Stop below the last swing low, target 1:2. Only London session."
                onChange={e => setSentence(e.target.value)}
                onKeyDown={e => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }}
              />
              <button type="submit" disabled={!sentence.trim()} className="replay-button" aria-label="Build the strategy"><Wand2 className="w-4 h-4" /> Build</button>
            </form>
            {reading && <ReadingNotes reading={reading} />}</>}

            {way === 'words' && <SampleSystems chosenId={setup.recipeId} isBusy={isBusy} onRun={runSample} />}

            <label htmlFor="strategy-indicator" className="strategy-label mt-4">Or pick an indicator</label>
            <div className="flex gap-2">
              <select id="strategy-indicator" value={source.id} onChange={e => { const sample = SAMPLES.find(s => s.id === e.target.value); if (sample) { runSample(sample); return; } setIsEditing(false); setReading(null); change({ recipeId: e.target.value, signals: null, exits: NO_RULES }); }} className="maker-select">
                {recipes.length > 0 && <optgroup label="Made by you">{recipes.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}</optgroup>}
                <optgroup label="Samples">{SAMPLES.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}</optgroup>
                <optgroup label="Ready-made">{TEMPLATES.map(t => <option key={t.recipe.id} value={t.recipe.id}>{t.recipe.name}</option>)}</optgroup>
                {Object.entries(SINGLES).map(([label, list]) => <optgroup key={label} label={label}>{list.map(i => <option key={i.id} value={`one-${i.id}`}>{i.name}</option>)}</optgroup>)}
              </select>
              <button type="button" onClick={openMaker} disabled={isBusy} className="replay-button">Create</button>
            </div>

            {isEditing ? (
              <div className="mt-4">
                <Signals recipe={recipe} title="Rules" hint="These changes are for this test only. Your indicator stays as it is." headings={{ buy: 'Buy when', sell: 'Sell when' }} drawn={ruleKinds} onChange={next => change({ signals: next.signals })} />
                <div className="mt-5"><Signals recipe={{ ...recipe, signals: fitted.exits }} title="Closing rules" hint="Optional. These close a trade before its stop or target." headings={EXIT_HEADINGS} drawn={ruleKinds} onChange={next => change({ exits: next.signals })} /></div>
                <div className="flex gap-2 mt-3">
                  <button type="button" onClick={() => setIsEditing(false)} className="replay-button">Done</button>
                  {setup.signals && <button type="button" onClick={() => change({ signals: null })} className="maker-link">Undo my changes</button>}
                </div>
              </div>
            ) : (
              <div className="strategy-rules">
                <RuleLines recipe={recipe} />
                <p className="text-xs text-zinc-500">{setupLines(fitted, recipe).join('. ')}.</p>
                {isSuggested && hasRules && <p className="text-xs text-zinc-500">{source.parts.some(p => p.indicator && !isPattern(p) && eventsOf(p.indicator).length > 0) || source.parts.every(isPattern) ? 'These are its own signals. You can change them.' : `${source.name} has no signals of its own, so these are suggested.`}</p>}
                {!setup.isOwnTrades && <button type="button" onClick={() => setIsEditing(true)} className="maker-link"><Pencil className="w-3.5 h-3.5" /> Change the rules</button>}
              </div>
            )}
          </div>

          <div className="strategy-show">
            <h3 className="text-sm font-semibold text-zinc-100">Show how you trade</h3>
            <p className="text-xs text-zinc-500">{examples.length === 0
              ? `Words can miss things. Make ${EXAMPLES_NEEDED} trades on the ${market.pair} ${timeframe.label} chart, with your own indicators and lines, and I compare them with your rules.`
              : examples.length < EXAMPLES_NEEDED ? `${examples.length} of ${EXAMPLES_NEEDED} trades done.` : `${examples.length} trades shown. See how they compare with your rules.`}</p>
            <div className="flex flex-wrap items-center gap-3">
              <button type="button" onClick={showTrades} disabled={isBusy || (needsKey && !key.trim())} className="replay-button"><CandlestickChart className="w-4 h-4" /> {examples.length === 0 ? `Show ${EXAMPLES_NEEDED} trades` : 'Show more trades'}</button>
              {examples.length > 0 && <button type="button" onClick={() => keepExamples([])} className="maker-link">Start over</button>}
            </div>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-zinc-100">Your drawings</h3>
            {drawnOn && kinds.length > 0 ? (
              <>
                <p className="text-xs text-zinc-500">{drawnRefs.length > 0 ? `This strategy trades on your drawings on ${market.pair}.` : `The test can trade on what you drew on ${market.pair}.`}</p>
                <div className="maker-option">
                  <span className="mr-auto">Drawn on</span>
                  <select aria-label="Chart with your drawings" value={drawnOn.id} onChange={e => change({ chartId: e.target.value })} className="maker-select strategy-unit">{drawnCharts.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>
                </div>
                <div className="maker-option">
                  <span className="mr-auto">They count</span>
                  <select aria-label="When your drawings count" value={setup.isDrawnAlways ? 'always' : 'known'} onChange={e => change({ isDrawnAlways: e.target.value === 'always' })} className="maker-select strategy-unit">
                    <option value="known">After they form</option><option value="always">The whole test</option>
                  </select>
                </div>
                {setup.isDrawnAlways && <p className="text-xs text-amber-400">The test then knows your levels before price made them, so the result looks better than it would have been.</p>}
                {kinds.includes('trade') && <p className="text-xs text-zinc-500">A long or short position that you drew is traded with its own stop and target. A forecast is traded with its end as the target.</p>}
                {drawnRefs.length === 0 && <button type="button" onClick={tradeDrawings} className="replay-button"><Pencil className="w-4 h-4" /> Trade my drawings</button>}
              </>
            ) : <p className="text-xs text-zinc-500">Draw lines, levels, boxes, Fib levels, pitchforks, chart patterns, trades or anything else on {market.pair} in Chart replay or on the live chart, and the test can trade on them.</p>}
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-zinc-100">Past prices</h3>
            <MarketPicker market={market} onPick={marketId => change({ marketId })} isWide />
            {market.note && <p className="text-xs text-zinc-500">{market.note}</p>}
            {needsKey && <PriceKeyField value={key} onChange={setKey} />}
            <div className="replay-segment is-compact is-wrapping" role="group" aria-label="Candle size">
              {timeframesOf(market).map(t => <button key={t.id} type="button" aria-pressed={timeframe.id === t.id} onClick={() => change({ timeframeId: t.id })}>{t.label}</button>)}
            </div>
            <div className="flex flex-wrap gap-2" role="group" aria-label="Period">
              {periodsFor(market, timeframe).map(p => (
                <button key={p.days} type="button" aria-pressed={setup.days === p.days} onClick={() => change({ days: p.days })} className={`replay-chip is-small ${setup.days === p.days ? 'is-selected' : ''}`}>{p.label}</button>
              ))}
            </div>
            {timeframe.seconds < 60 && setup.costPct > 0 && <p className="text-xs text-amber-400">On candles this short, fees can cost more than a trade earns. Use a wider stop, or enter the fees that you pay.</p>}
          </div>

          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Getting in and out</h3>
            {codePart?.code.isStrategy && <div className="maker-option"><span>Use the trades of the code</span><Toggle label="Use the trades of the code" checked={Boolean(setup.isOwnTrades)} onChange={isOn => change({ isOwnTrades: isOn || undefined })} /></div>}
            {setup.isOwnTrades && <p className="mb-2 text-xs text-zinc-500">Entries, stops and exits are those of your code. Turn this off to trade its signals with your own stop and target.</p>}
            <div className="maker-option">
              <span>Trade</span>
              <select aria-label="Which signals to trade" value={setup.side} onChange={e => change({ side: e.target.value as StrategySetup['side'] })} className="maker-select is-short">
                <option value="both">Buys and sells</option><option value="buy">Buys only</option><option value="sell">Sells only</option>
              </select>
            </div>
            {!setup.isOwnTrades && <><div className="maker-option">
              <span className="mr-auto whitespace-nowrap">Stop loss</span>
              {fitted.stopKind !== 'line' && <NumberField label="Stop size" className="maker-number" value={fitted.stopSize} min={fitted.stopKind === 'swing' ? 1 : 0.05} max={fitted.stopKind === 'pips' ? 100_000 : fitted.stopKind === 'swing' ? 200 : 50} isWhole={fitted.stopKind === 'swing'} onChange={stopSize => change({ stopSize })} />}
              <select
                aria-label="Stop measured in" value={fitted.stopKind === 'line' ? fitted.stopRef! : fitted.stopKind} className="maker-select strategy-unit"
                onChange={e => {
                  const kind = e.target.value as StrategySetup['stopKind'];
                  if (!(kind in STOP_SIZES)) change({ stopKind: 'line', stopRef: e.target.value });
                  else change({ stopKind: kind, stopSize: STOP_SIZES[kind as keyof typeof STOP_SIZES], stopRef: null });
                }}
              >
                <option value="range">× average candle</option><option value="percent">% from entry</option><option value="pips">pips or points</option><option value="swing">candles’ low or high</option>
                {(kinds.length > 0 || fitted.stopRef?.startsWith('drawn-')) && <optgroup label="Your drawings">{[...new Set(['drawn-stop.any', ...(fitted.stopRef?.startsWith('drawn-') ? [fitted.stopRef] : [])])].map(r => <option key={r} value={r}>{r.endsWith('.any') ? 'my drawing' : `my ${r.split('.').slice(1).join('.').replace('fib', 'Fib ').trim()}`}</option>)}</optgroup>}
                {stopLines.length > 0 && <optgroup label="On a line">{stopLines.map(r => <option key={r} value={r}>{r.startsWith('stop-of') ? 'past what gave the signal' : refName(recipe, r)}</option>)}</optgroup>}
              </select>
            </div>
            <div className="maker-option">
              <span className="mr-auto">Take profit</span>
              {setup.targetR !== null && (
                <>
                  <NumberField label="Take profit size" className="maker-number" value={setup.targetR} min={0.05} max={100_000} isWhole={false} onChange={targetR => change({ targetR })} />
                  <select aria-label="Take profit measured in" value={setup.targetKind} onChange={e => { const targetKind = e.target.value as StrategySetup['targetKind']; change({ targetKind, targetR: TARGET_SIZES[targetKind] }); }} className="maker-select strategy-short">
                    <option value="R">R</option><option value="percent">%</option><option value="pips">pips</option>
                  </select>
                </>
              )}
              <Toggle label="Use a take profit" checked={setup.targetR !== null} onChange={isOn => change(isOn ? { targetR: 2, targetKind: 'R' } : { targetR: null })} />
            </div>
            <Parts parts={fitted.parts} lines={stopLines.filter(r => !r.startsWith('stop-of'))} recipe={recipe} isEvenAfterPart={setup.isEvenAfterPart} onChange={change} />
            <OptionalR label="Move stop to break even at" value={setup.breakEvenR} fallback={1} onChange={breakEvenR => change({ breakEvenR })} />
            <MovingStopRow setup={setup} onChange={change} />
            <div className="maker-option"><span>Close on the opposite signal</span><Toggle label="Close on the opposite signal" checked={setup.exitsOnOpposite} onChange={exitsOnOpposite => change({ exitsOnOpposite })} /></div></>}
          </div>

          {!setup.isOwnTrades && <div>
            <h3 className="text-sm font-semibold text-zinc-100">When to trade</h3>
            <TimeOfDay hours={setup.hours} onChange={hours => change({ hours })} />
            <div className="flex flex-wrap gap-1.5 my-2" role="group" aria-label="Days to trade">
              {WEEK.map(([name, id]) => {
                const isOn = !setup.daysOff.includes(id);
                return <button key={id} type="button" aria-pressed={isOn} onClick={() => change({ daysOff: isOn ? [...setup.daysOff, id].sort() : setup.daysOff.filter(d => d !== id) })} className={`replay-chip is-small ${isOn ? 'is-selected' : ''}`}>{name}</button>;
              })}
            </div>
            <OptionalR label="Most trades a day" unit="" isWhole value={setup.maxPerDay} fallback={2} onChange={maxPerDay => change({ maxPerDay })} />
            <OptionalR label="Close after" unit="candles" isWhole value={setup.maxCandles} fallback={20} onChange={maxCandles => change({ maxCandles })} />
          </div>}

          <div>
            <h3 className="text-sm font-semibold text-zinc-100">Money</h3>
            <div className="maker-option"><span>Starting balance, $</span><NumberField label="Starting balance" className="maker-number strategy-wide" value={setup.balance} min={1} max={1e9} isWhole={false} onChange={balance => change({ balance })} /></div>
            <div className="maker-option"><span>Risk per trade, %</span><NumberField label="Risk per trade in percent" className="maker-number" value={setup.riskPct} min={0.01} max={100} isWhole={false} onChange={riskPct => change({ riskPct })} /></div>
            <SizeBetweenTrades sizing={setup.sizing} onChange={sizing => change({ sizing })} />
            <div className="maker-option"><span>Risk the same amount each time</span><Toggle label="Risk the same amount each time" checked={setup.isRiskFixed} onChange={isRiskFixed => change({ isRiskFixed })} /></div>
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

      <div className="strategy-results">
        {examples.length >= EXAMPLES_NEEDED && <ExampleCheck examples={examples} recipe={recipe} recipes={recipes} setup={fitted} onShowMore={showTrades} onChange={adjust} />}
        {run
          ? (
            <div key={runs.current} ref={results} className="strategy-results">
              {run.note && <p className="strategy-reading" role="status">{run.note}</p>}
              {run.result.trades.length > 0 && <TestPlayer run={run} isLight={isLight} winColor={winColor} lossColor={lossColor} onFinish={showFigures} />}
              {(isWatched || run.result.trades.length === 0) && <Results run={run} isOutdated={isOutdated} onKeep={keepTest} onSaveAsSystem={saveAsSystem} />}
              {(isWatched || run.result.trades.length === 0) && <BestSettings run={run} drawings={run.chartId ? drawnCharts.find(c => c.id === run.chartId)?.drawings : undefined} isOutdated={isOutdated} onUse={takeBest} />}
            </div>
          )
          : (
            <section className="panel strategy-empty">
              <div>
                <FlaskConical className="w-7 h-7 mx-auto text-zinc-500" />
                <h3 className="mt-3 text-sm font-semibold text-zinc-100">See how your rules would have done</h3>
                <p className="mt-1 mx-auto max-w-sm text-[13px] text-zinc-400">Watch every signal being traded on the chart, as slow or as fast as you like, with fees taken off.</p>
              </div>
            </section>
          )}
        {kept.length > 0 && <KeptTests kept={kept} onOpen={test => { setReading(null); setIsEditing(false); change(test.setup); }} onDelete={id => keep(kept.filter(k => k.id !== id))} />}
      </div>

      {making && (
        <IndicatorMaker
          initial={null} active={NO_INDICATORS} drawings={drawnOn?.drawings} candles={making} digits={market.digits} seconds={timeframe.seconds} pair={market.pair} isLight={isLight} winColor={winColor} lossColor={lossColor}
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

/** What was made of the description: what is missing first, as that decides how far the result can be trusted. */
const ReadingNotes: React.FC<{ reading: Reading }> = ({ reading: { recipeId, skipped, untestable, assumed, fixes } }) => (
  <div className="strategy-reading" role="status">
    {recipeId === null
      ? <p className="is-missing"><strong>I found no rule to trade.</strong> Say what has to happen before you buy or sell, such as “buy when price closes above the 50 EMA”.</p>
      : skipped.length + untestable.length === 0 && <p className="is-good"><strong>I understood all of it.</strong> Check it below before you run the test.</p>}
    {skipped.length > 0 && <p className="is-missing"><strong>Not understood:</strong> {skipped.map(s => `“${s}”`).join(', ')}. Try it in other words.</p>}
    {untestable.length > 0 && <p className="is-missing"><strong>Can’t be tested yet:</strong> {joined(untestable)}. {recipeId !== null && 'The test leaves that out.'}</p>}
    {assumed.length > 0 && <div><strong>What I filled in</strong><ul>{assumed.map(a => <li key={a}>{a}</li>)}</ul></div>}
    {fixes.length > 0 && <p><strong>Spelling I read as:</strong> {fixes.map(f => `${f.from} → ${f.to}`).join(', ')}</p>}
  </div>
);

const STOP_SIZES = { range: 2, percent: 2, pips: 20, swing: 10 };
const TARGET_SIZES = { R: 2, percent: 4, pips: 40 };

const toClock = (minutes: number) => `${String(Math.floor(minutes / 60) % 24).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;
const fromClock = (text: string) => { const [h, m] = text.split(':').map(Number); return h * 60 + m; };

/** Any time, a session, or hours of the user's own. */
const TimeOfDay: React.FC<{ hours: TradingHours | null; onChange: (hours: TradingHours | null) => void }> = ({ hours, onChange }) => {
  const session = hours && SESSIONS.find(s => s.name === hours.name);
  return (
    <>
      <div className="maker-option">
        <span className="mr-auto">Time of day</span>
        <select
          aria-label="Time of day" value={!hours ? 'any' : session ? session.name : 'own'} className="maker-select strategy-unit"
          onChange={e => onChange(e.target.value === 'any' ? null : SESSIONS.find(s => s.name === e.target.value) ?? { from: hours?.from ?? 540, to: hours?.to ?? 1020, zone: hours && !session ? hours.zone : ownZone(), name: '' })}
        >
          <option value="any">Any time</option>
          {SESSIONS.map(s => <option key={s.name} value={s.name}>{s.name} session</option>)}
          <option value="own">My own hours</option>
        </select>
      </div>
      {hours && !session && (
        <div className="maker-option justify-start!">
          <input type="time" aria-label="Trade from" value={toClock(hours.from)} onChange={e => e.target.value && onChange({ ...hours, from: fromClock(e.target.value), name: '' })} className="maker-select strategy-time" />
          <span>to</span>
          <input type="time" aria-label="Trade until" value={toClock(hours.to)} onChange={e => e.target.value && onChange({ ...hours, to: fromClock(e.target.value), name: '' })} className="maker-select strategy-time" />
        </div>
      )}
      {hours && <p className="text-xs text-zinc-500">{hoursText(hours)}. Trades open only in these hours, and can close at any time.</p>}
    </>
  );
};

const MOST_IN_USE = 100;

/** Closing a trade in parts: how much, and how far from the entry or on which line. */
const Parts: React.FC<{ parts: Part[]; lines: string[]; recipe: Recipe; isEvenAfterPart: boolean; onChange: (next: Partial<StrategySetup>) => void }> = ({ parts, lines, recipe, isEvenAfterPart, onChange }) => {
  const total = parts.reduce((sum, p) => sum + p.pct, 0);
  const put = (i: number, next: Part) => onChange({ parts: parts.map((p, k) => (k === i ? next : p)) });
  const last = parts[parts.length - 1];
  const add = () => onChange({ parts: [...parts, { pct: Math.max(1, Math.min(last?.pct ?? 50, MOST_IN_USE - total)), kind: 'R', size: last?.kind === 'R' ? last.size + 1 : 1 }] });
  return (
    <>
      <div className="maker-option">
        <span className="mr-auto">Close in parts</span>
        <Toggle label="Close in parts" checked={parts.length > 0} onChange={isOn => (isOn ? add() : onChange({ parts: [], isEvenAfterPart: false }))} />
      </div>
      {parts.map((part, i) => {
        const units = [...(part.kind === 'line' && !lines.includes(part.ref) ? [part.ref] : []), ...lines];
        return (
          <div key={i} className="maker-option strategy-part" role="group" aria-label={`Part ${i + 1}`}>
            <NumberField label={`Part ${i + 1}, percent to close`} className="maker-number" value={Number(part.pct.toFixed(1))} min={1} max={100} isWhole={false} onChange={pct => put(i, { ...part, pct })} /><span className="whitespace-nowrap">% at</span>
            {part.kind !== 'line' && <NumberField label={`Part ${i + 1}, distance`} className="maker-number" value={part.size} min={0.05} max={100_000} isWhole={false} onChange={size => put(i, { ...part, size })} />}
            <select
              aria-label={`Part ${i + 1} measured in`} value={part.kind === 'line' ? part.ref : part.kind} className={`maker-select ${part.kind === 'line' ? 'strategy-line' : 'strategy-short'}`}
              onChange={e => { const kind = e.target.value; put(i, kind in TARGET_SIZES ? { pct: part.pct, kind: kind as keyof typeof TARGET_SIZES, size: TARGET_SIZES[kind as keyof typeof TARGET_SIZES] / 2 } : { pct: part.pct, kind: 'line', ref: kind }); }}
            >
              <option value="R">R</option><option value="percent">%</option><option value="pips">pips</option>
              {units.length > 0 && <optgroup label="On a line">{units.map(r => <option key={r} value={r}>{refName(recipe, r)}</option>)}</optgroup>}
            </select>
            <button type="button" onClick={() => onChange(parts.length === 1 ? { parts: [], isEvenAfterPart: false } : { parts: parts.filter((_, k) => k !== i) })} className="maker-icon ml-auto" aria-label={`Remove part ${i + 1}`}><Trash2 className="w-4 h-4" /></button>
          </div>
        );
      })}
      {parts.length > 0 && (
        <>
          {parts.length < MOST_PARTS && total < MOST_IN_USE && <button type="button" onClick={add} className="maker-link"><Plus className="w-3.5 h-3.5" /> Add a part</button>}
          <p className={`text-xs ${total > 100.5 ? 'text-amber-400' : 'text-zinc-500'}`}>{total > 100.5 ? `These parts are ${Math.round(total)}% together. The trade is closed once 100% is.` : total > 99 ? 'The last part closes the trade.' : `The other ${Number((100 - total).toFixed(1))}% stays open until your target, stop or closing rules.`}</p>
          <div className="maker-option"><span>Stop to break even after the first part</span><Toggle label="Stop to break even after the first part" checked={isEvenAfterPart} onChange={isOn => onChange({ isEvenAfterPart: isOn })} /></div>
        </>
      )}
    </>
  );
};

/** Another size after losses or wins in a row. */
const SizeBetweenTrades: React.FC<{ sizing: Sizing | null; onChange: (sizing: Sizing | null) => void }> = ({ sizing, onChange }) => (
  <>
    <div className="maker-option">
      <span className="mr-auto">Change the size</span>
      <select
        aria-label="Change the size after" value={sizing ? sizing.after : 'never'} className="maker-select strategy-unit"
        onChange={e => onChange(e.target.value === 'never' ? null : { ...(sizing ?? { count: 1, kind: 'times', by: 2, steps: 3 }), after: e.target.value as Sizing['after'] })}
      >
        <option value="never">Never</option><option value="loss">After losses</option><option value="win">After wins</option>
      </select>
    </div>
    {sizing && (
      <>
        <div className="maker-option">
          <span className="mr-auto">{sizing.after === 'loss' ? 'Losses' : 'Wins'} in a row</span>
          <NumberField label="How many in a row" className="maker-number" value={sizing.count} min={1} max={100} isWhole onChange={count => onChange({ ...sizing, count })} />
        </div>
        <div className="maker-option">
          <span className="mr-auto">{sizing.kind === 'times' ? 'Multiply the risk by' : 'Add to the risk, %'}</span>
          <NumberField label="Change of the risk" className="maker-number" value={sizing.by} min={sizing.kind === 'times' ? 0.05 : -100} max={100} isWhole={false} onChange={by => onChange({ ...sizing, by })} />
          <select aria-label="How the risk changes" value={sizing.kind} onChange={e => onChange({ ...sizing, kind: e.target.value as Sizing['kind'], by: e.target.value === 'times' ? 2 : 1 })} className="maker-select strategy-short"><option value="times">×</option><option value="add">+ %</option></select>
        </div>
        <OptionalR label="Most steps" unit="" isWhole value={sizing.steps} fallback={3} onChange={steps => onChange({ ...sizing, steps })} />
        <p className="text-xs text-zinc-500">{sizingText(sizing)}.</p>
        {sizing.after === 'loss' && (sizing.kind === 'times' ? sizing.by > 1 : sizing.by > 0) && <p className="text-xs text-amber-400">Risking more after losses can empty an account in one bad row, even with rules that win often.</p>}
      </>
    )}
  </>
);

/** A setting with a number that can be switched off. */
const OptionalR: React.FC<{ label: string; value: number | null; fallback: number; unit?: string; isWhole?: boolean; onChange: (value: number | null) => void }> = ({ label, value, fallback, unit = 'R', isWhole = false, onChange }) => (
  <div className="maker-option">
    <span className="mr-auto">{label}</span>
    {value !== null && <><NumberField label={unit ? `${label}, ${unit}` : label} className="maker-number" value={value} min={isWhole ? 1 : 0.05} max={isWhole ? 10_000 : 100} isWhole={isWhole} onChange={onChange} />{unit && <span>{unit}</span>}</>}
    <Toggle label={label} checked={value !== null} onChange={isOn => onChange(isOn ? fallback : null)} />
  </div>
);

/** The same ways to move a stop as a trade has, on the candles of the test. */
const MovingStopRow: React.FC<{ setup: StrategySetup; onChange: (next: Partial<StrategySetup>) => void }> = ({ setup: { trailR, trail, isStopToSignals }, onChange }) => {
  const way = isStopToSignals ? 'signals' : trail?.kind ?? 'R';
  const limits = trail ? TRAIL_SIZES[trail.kind] : { min: 0.05, max: 100, isWhole: false };
  const isOn = isStopToSignals || isTrailing({ trailR, trail });
  return (
    <>
      <div className="maker-option">
        <span className="mr-auto">Trailing stop</span>
        <Toggle label="Trailing stop" checked={isOn} onChange={on => onChange({ trailR: on ? 1 : null, trail: null, isStopToSignals: false })} />
      </div>
      {isOn && (
        <>
          <div className="maker-option">
            <select
              aria-label="How the stop moves" value={way} className="maker-select"
              onChange={e => {
                const kind = e.target.value as TrailKind | 'R' | 'signals';
                if (kind === 'signals') onChange({ trailR: null, trail: null, isStopToSignals: true });
                else onChange({ isStopToSignals: false, ...(kind === 'R' ? { trailR: 1, trail: null } : { trailR: null, trail: { kind, size: TRAIL_SIZES[kind].usual } }) });
              }}
            >
              {WAYS.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
              <option value="signals">To each new signal candle</option>
            </select>
            {!isStopToSignals && (
              <>
                <NumberField key={way} label="Size of the moving stop" className="maker-number" value={trail?.size ?? trailR ?? 1} min={limits.min} max={limits.max} isWhole={limits.isWhole} onChange={size => onChange(trail ? { trail: { ...trail, size } } : { trailR: size })} />
                <span className="whitespace-nowrap">{WAYS.find(([kind]) => kind === way)![2]}</span>
              </>
            )}
          </div>
          <p className="pb-2 text-xs leading-relaxed text-zinc-500">{isStopToSignals ? 'Goes beyond the low or high of each new candle that gives the same signal as the open trade.' : wayText(trail, null)} Moves after each candle, and never back.</p>
        </>
      )}
    </>
  );
};

const Tile: React.FC<{ label: string; value: string; detail: string; tone?: string }> = ({ label, value, detail, tone = 'text-zinc-100' }) => (
  <div className="strategy-tile"><span>{label}</span><strong className={`figure ${tone}`}>{value}</strong><small>{detail}</small></div>
);

interface ResultsProps {
  run: Run;
  isOutdated: boolean;
  onKeep: () => void;
  onSaveAsSystem: () => void;
}

const Results: React.FC<ResultsProps> = ({ run, isOutdated, onKeep, onSaveAsSystem }) => {
  const { result, setup, recipe, market, timeframe, leftOut } = run;
  const { trades } = result;
  const [isKept, setIsKept] = useState(false);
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
          {isOutdated && <p className="maker-note"><span>You changed the settings. These results are from before that, so test again.</span></p>}
          {leftOut.length > 0 && <p className="maker-note"><span>This tests only part of what you described. Left out: {joined(leftOut)}.</span></p>}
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

      <p className="replay-credit">
        {setup.isOwnTrades ? 'Trades open and close where your code does it. Each risks the share of the balance that you chose, up to the stop of the code, or 2 average candles when it sets none.' : 'A trade opens at the next candle’s opening price after its signal, and one trade is open at a time.'} If a candle touches both the stop and the target, the stop counts. Overnight interest is not included.
        Past results do not predict future ones. Prices: {market.source === 'binance'
          ? <a href="https://data.binance.vision" target="_blank" rel="noreferrer">Binance Vision (CC BY-NC-SA 4.0)</a>
          : <a href="https://twelvedata.com" target="_blank" rel="noreferrer">Data provided by Twelve Data</a>}.
      </p>
    </>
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
