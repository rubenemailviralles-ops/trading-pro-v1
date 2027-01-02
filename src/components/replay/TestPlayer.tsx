import React, { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, Rewind, RotateCcw, SkipForward, X } from 'lucide-react';
import { useChartLook } from '../../replay/chartLook';
import { Piece, piecesOf } from '../../replay/drawn';
import { Candle } from '../../replay/engine';
import { sizesOf, viewsOf } from '../../replay/frames';
import { Market, Timeframe, TIMEFRAMES } from '../../replay/markets';
import { partName, Recipe, RecipeDrawing } from '../../replay/recipe';
import { chartsOf, useChartStore } from '../../replay/savedCharts';
import { storyTeller, Teller } from '../../replay/story';
import { fitSetup, reasonText, StrategyResult, StrategySetup } from '../../replay/strategy';
import { offsetText, zonedText } from '../../replay/timezone';
import { saveSetting } from '../../storage';
import { signedR, toneOf } from '../shell/Today';
import { useFullScreen } from '../../hooks/useFullScreen';
import { SpeedSlider } from './SpeedSlider';
import { createPicker, endBeside } from './rewind';
import { RewindBar } from './RewindBar';
import { lastUpTo } from '../../replay/compare';
import { drawnAt, Sketch, TestChart, TestChartHandle } from './TestChart';
import { Toggle } from './IndicatorSettings';
import { closedBy, indexAt, newestTrade, PlacedTrade, placeTrades } from './tradeZones';
import { localeOr } from '../../i18n';

const SPEED_SETTING = 'strategy_speed';
const PAUSES_SETTING = 'strategy_pauses';
const STORY_MS = 500; // long enough to read a line of it
const [SLOWEST, FASTEST, USUAL] = [0.5, 50_000, 100]; // candles a second
const NUMBERS_MS = 250; // the numbers and the list may trail behind the chart, which must never wait for them
const LIST_STEP = 25;

const readSpeed = () => {
  const saved = Number(localStorage.getItem(SPEED_SETTING));
  return saved >= SLOWEST && saved <= FASTEST ? saved : USUAL;
};

interface TestPlayerProps {
  run: { setup: StrategySetup; recipe: Recipe; market: Market; timeframe: Timeframe; candles: Candle[]; result: StrategyResult; drawing: RecipeDrawing; drawn: Piece[]; chartId: string | null };
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onFinish: () => void;
}

/** Plays a test on the chart, candle by candle, at the speed that the user sets. */
export const TestPlayer: React.FC<TestPlayerProps> = ({ run, isLight, winColor, lossColor, onFinish }) => {
  const { setup, recipe, market, timeframe, candles, result, drawing, drawn, chartId } = run;
  const { timezone } = useChartLook();
  const seconds: Intl.DateTimeFormatOptions = timeframe.seconds < 60 ? { second: '2-digit' } : {};
  const placed = useMemo(() => placeTrades(result.trades, candles, timeframe.seconds), [result, candles, timeframe]);
  const first = useMemo(() => Math.max(1, indexAt(candles, result.from)), [candles, result.from]);
  const fitted = useMemo(() => fitSetup(setup, recipe), [setup, recipe]);
  const tell = useMemo(() => storyTeller({ setup: fitted, recipe, market, timeframe, candles, values: drawing.values, drawn }), [fitted, recipe, market, timeframe, candles, drawing, drawn]);
  /** Every candle size that the strategy looks at, at the same moment */
  const [sizes, setSizes] = useState<Timeframe[]>(() => sizesOf(recipe, [...recipe.signals.buy, ...recipe.signals.sell, ...fitted.exits.buy, ...fitted.exits.sell], timeframe));
  const views = useMemo(() => viewsOf(recipe, drawing, candles, sizes), [recipe, drawing, candles, sizes]);
  const addable = TIMEFRAMES.filter(t => t.seconds > timeframe.seconds && !sizes.some(s => s.id === t.id) && candles.length * timeframe.seconds > t.seconds * 10);
  const store = useChartStore();
  const saved = chartsOf(store, market.id).filter(c => c.drawings.length > 0);
  const [sketchId, setSketchId] = useState(chartId ?? '');
  const sketched = saved.find(c => c.id === sketchId)?.drawings ?? null;
  const sketches = useMemo((): Sketch[] | null => {
    if (!sketched) return null;
    const known = new Map<string, number>();
    piecesOf(sketched, candles, timeframe.seconds, setup.isDrawnAlways).forEach(p => known.set(p.id, Math.min(known.get(p.id) ?? Infinity, p.from)));
    return sketched.map(drawing => {
      const from = known.get((drawing as { id: string }).id);
      return { drawing, from: from === undefined ? drawnAt(drawing) : from >= candles.length ? Infinity : candles[from].time };
    });
  }, [sketched, candles, timeframe, setup.isDrawnAlways]);
  const charts = useRef<(TestChartHandle | null)[]>([]);
  const drawAll = useCallback((known: number, playing: boolean) => charts.current.forEach(c => c?.draw(known, playing)), []);
  const [pauses, setPauses] = useState(() => localStorage.getItem(PAUSES_SETTING) === '1');
  const pausesNow = useRef(pauses);
  /** How many candles are known when a trade gets its signal, and when it has closed */
  const moments = useMemo(() => [...new Set<number>(placed.flatMap(t => [t.opened, t.closed + 1]))].sort((a, b) => a - b), [placed]);
  const clock = useRef<HTMLParagraphElement>(null);
  const panel = useRef<HTMLElement>(null);
  const full = useFullScreen(panel);
  const bar = useRef<HTMLDivElement>(null);
  /** How many candles have been played. It changes far more often than React should draw. */
  const count = useRef(first);
  const [speed, setSpeed] = useState(readSpeed);
  const speedNow = useRef(speed);
  const [isPlaying, setIsPlaying] = useState(true);
  const [isFinished, setIsFinished] = useState(false);
  const [chosen, setChosen] = useState<PlacedTrade | null>(null);

  const showTime = useCallback(() => {
    const time = candles[count.current - 1].time;
    if (clock.current) clock.current.textContent = `${zonedText(time, timezone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', ...seconds })} ${offsetText(timezone, time)}`;
    if (bar.current) bar.current.style.transform = `scaleX(${(count.current - first) / Math.max(1, candles.length - first)})`;
  }, [candles, first, timezone]);

  const finish = useCallback(() => {
    count.current = candles.length;
    drawAll(candles.length, false);
    showTime();
    setChosen(null);
    setIsPlaying(false);
    setIsFinished(true);
    onFinish();
  }, [candles, showTime, onFinish, drawAll]);

  useEffect(() => {
    showTime();
    if (!isPlaying) return;
    drawAll(count.current, true);
    let frame = 0;
    let before = performance.now();
    let toldAt = 0;
    let owed = 0;
    const next = (now: number) => {
      // A hidden page gets no frames, and must not catch up all at once
      owed += (speedNow.current * Math.min(250, now - before)) / 1000;
      before = now;
      const by = Math.floor(owed);
      if (by > 0) {
        owed -= by;
        const stop = pausesNow.current ? moments.find(m => m > count.current) ?? Infinity : Infinity;
        count.current = Math.min(candles.length, count.current + by, stop);
        if (count.current === candles.length) { finish(); return; }
        drawAll(count.current, true);
        if (count.current === stop) { drawAll(count.current, true); showTime(); setIsPlaying(false); return; }
        if (now - toldAt > 100) { toldAt = now; showTime(); }
      }
      frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, candles, finish, showTime, moments, drawAll]);

  // Another chart starts at the moment of the others
  const chosenNow = useRef(chosen);
  chosenNow.current = chosen;
  useEffect(() => {
    charts.current.length = views.length;
    if (chosenNow.current) charts.current.forEach(c => c?.focus(chosenNow.current!, count.current));
    else drawAll(count.current, false);
  }, [views, drawAll]);

  const { isFull, leave } = full;
  useEffect(() => {
    if (!isFull) return;
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') leave(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isFull, leave]);

  const changeSpeed = (next: number) => {
    speedNow.current = next;
    setSpeed(next);
    saveSetting(SPEED_SETTING, String(next));
  };
  const toggle = () => {
    setChosen(null);
    if (isFinished) { count.current = first; setIsFinished(false); }
    if (isPlaying) drawAll(count.current, false);
    setIsPlaying(!isPlaying);
  };
  const choose = useCallback((item: PlacedTrade) => {
    setIsPlaying(false);
    setChosen(item);
    charts.current.forEach(c => c?.focus(item, count.current));
    // The list can be far below the chart
    if ((panel.current?.getBoundingClientRect().top ?? 0) < 0) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
  const [picker] = useState(createPicker);
  const [isPicking, setIsPicking] = useState(false);
  /** Changes when the test went back, so that the trades and totals are counted again */
  const [jumps, setJumps] = useState(0);
  const startPicking = () => {
    if (isPlaying) drawAll(count.current, false);
    setIsPlaying(false);
    setChosen(null);
    picker.put(null);
    setIsPicking(true);
  };
  const played = () => candles[count.current - 1].time + timeframe.seconds;
  const rewindTo = (at: number) => {
    setIsPicking(false);
    if (at >= played()) return;
    count.current = Math.max(first, lastUpTo(candles, at - timeframe.seconds) + 1);
    drawAll(count.current, false);
    showTime();
    setIsFinished(false);
    setJumps(n => n + 1);
  };
  /** As on the clock above the chart, which names the newest candle by when it began */
  const formatAt = (end: number) => {
    const at = end - timeframe.seconds;
    return `${zonedText(at, timezone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit', ...seconds })} ${offsetText(timezone, at)}`;
  };
  const name = isPlaying ? 'Pause' : isFinished ? 'Watch again' : 'Play';

  return (
    <>
      <section ref={panel} className={`panel replay-main test-player ${full.isFull ? 'is-focused' : ''}`} aria-label="The test on the chart">
        <div>
          <header>
            <div className="mr-auto min-w-0">
              <h3 className="text-[15px] font-semibold leading-tight text-zinc-100">{market.pair} <span className="font-normal text-zinc-500">{timeframe.label}</span></h3>
              <p ref={clock} className="text-xs tabular-nums text-zinc-500" />
            </div>
            {chosen && <p className="text-xs text-zinc-400"><span className={chosen.trade.position.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{chosen.trade.position.direction === 'long' ? 'Buy' : 'Sell'}</span> at <span className="figure">{chosen.trade.position.entry.toFixed(market.digits)}</span>, closed at <span className="figure">{chosen.trade.exit.price.toFixed(market.digits)}</span></p>}
          </header>
          <div className={`test-stages has-${views.length} ${views.length > 4 ? 'is-many' : ''}`}>
            {views.map(({ timeframe: size, frame, recipe: own, drawing: lines }, i) => (
              <section key={size.id} className="test-pane" aria-label={`${market.pair} ${size.label}`}>
                {views.length > 1 && (
                  <div className="test-pane-head">
                    <h4>{size.label}</h4>
                    <p>{i === 0 ? 'Trades on this one' : own.parts.length > 0 ? own.parts.map(partName).join(', ') : ''}</p>
                    {i > 0 && <button type="button" onClick={() => setSizes(sizes.filter(s => s.id !== size.id))} className="replay-icon" aria-label={`Close the ${size.label} chart`} title="Close this chart"><X className="w-4 h-4" /></button>}
                  </div>
                )}
                <div className="test-stage">
                  <TestChart
                    ref={handle => { charts.current[i] = handle; }} base={candles} baseSeconds={timeframe.seconds} frame={frame} drawing={lines} recipe={own} placed={placed} tell={tell} sketches={sketches}
                    digits={market.digits} isLight={isLight} winColor={winColor} lossColor={lossColor} full={i === 0 ? full : undefined} picking={isPicking ? { picker, onPick: rewindTo } : undefined}
                  />
                </div>
              </section>
            ))}
          </div>
          <div className="test-progress" aria-hidden="true"><div ref={bar} /></div>
          {isPicking ? (
            <RewindBar picker={picker} format={formatAt} onPick={rewindTo} onCancel={() => setIsPicking(false)} beside={(at, by) => endBeside(candles, at ?? played(), timeframe.seconds, by, played())} />
          ) : <div className="replay-transport test-transport">
            <button type="button" onClick={startPicking} className="replay-button rewind-button" aria-label="Rewind" title="Pick an earlier candle on the chart and go on from there"><Rewind className="w-4 h-4" /><span className="hidden sm:inline">Rewind</span></button>
            <button type="button" onClick={toggle} className="replay-play" aria-label={name} title={name}>
              {isPlaying ? <Pause className="w-5 h-5" /> : isFinished ? <RotateCcw className="w-5 h-5" /> : <Play className="w-5 h-5 translate-x-px" />}
            </button>
            <SpeedSlider speed={speed} min={SLOWEST} max={FASTEST} onChange={changeSpeed} />
            <button type="button" onClick={finish} disabled={isFinished} className="replay-button"><SkipForward className="w-4 h-4" /> Skip to the end</button>
          </div>}
          <div className="test-options">
            <span><span>Pause at each trade</span><Toggle label="Pause at each trade" checked={pauses} onChange={isOn => { pausesNow.current = isOn; setPauses(isOn); saveSetting(PAUSES_SETTING, isOn ? '1' : ''); }} /></span>
            {addable.length > 0 && (
              <select aria-label="Add a chart" value="" onChange={e => { const size = TIMEFRAMES.find(t => t.id === e.target.value); if (size) setSizes([...sizes, size]); }} className="pane-size">
                <option value="">Add a chart</option>{addable.map(t => <option key={t.id} value={t.id}>{t.label}</option>)}
              </select>
            )}
            {saved.length > 0 && (
              <select aria-label="Drawings to show" value={sketches ? sketchId : ''} onChange={e => setSketchId(e.target.value)} className="pane-size">
                <option value="">Without my drawings</option>{saved.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            )}
          </div>
          <TradeStory placed={placed} count={count} jumps={jumps} isPlaying={isPlaying} chosen={chosen} tell={tell} digits={market.digits} />
        </div>
      </section>
      <Numbers placed={placed} count={count} jumps={jumps} isPlaying={isPlaying} chosen={chosen} onChoose={choose} />
    </>
  );
};

/** Why the trade on the chart was opened, where it can end and what closed it. It says no more than what has been played. */
const TradeStory: React.FC<{ placed: PlacedTrade[]; count: React.RefObject<number>; jumps: number; isPlaying: boolean; chosen: PlacedTrade | null; tell: Teller; digits: number }> = memo(({ placed, count, jumps, isPlaying, chosen, tell, digits }) => {
  const [known, setKnown] = useState(count.current);
  useEffect(() => {
    const look = () => startTransition(() => setKnown(count.current));
    look();
    if (!isPlaying) return;
    const timer = setInterval(look, STORY_MS);
    return () => clearInterval(timer);
  }, [count, jumps, isPlaying]);
  const item = chosen ?? newestTrade(placed, known);
  if (!item) return <section className="test-story" aria-label="About this trade"><p className="text-[13px] text-zinc-500">Waiting for the first signal.</p></section>;
  const { trade, opened, closed } = item;
  const story = tell(trade, opened, closed);
  const isLong = trade.position.direction === 'long';
  const isOpen = opened < known;
  const isClosed = closed < known;
  return (
    <section className="test-story" aria-label="About this trade">
      <div>
        <h4>Setup</h4>
        {story.setup.length > 0 ? <ul>{story.setup.map(line => <li key={line}>{line}</li>)}</ul> : <p>The rules for a {isLong ? 'buy' : 'sell'} were met</p>}
      </div>
      <div>
        <h4>Entry</h4>
        {isOpen ? <p><strong className={isLong ? 'text-emerald-400' : 'text-rose-400'}>{isLong ? 'Buy' : 'Sell'}</strong> at {trade.position.entry.toFixed(digits)}, when the next candle opened</p> : <p>{isLong ? 'Buys' : 'Sells'} when the next candle opens</p>}
      </div>
      <div>
        <h4>Stop and target</h4>
        {isOpen && <><p>Stop {story.stop}</p>{story.target && <p>Target {story.target}</p>}</>}
      </div>
      <div>
        <h4>Close</h4>
        {isClosed ? <p><strong className={toneOf(trade.r)}>{signedR(trade.r)}</strong> {story.exit}</p> : isOpen && <p>Still open</p>}
      </div>
    </section>
  );
});

interface NumbersProps {
  placed: PlacedTrade[];
  count: React.RefObject<number>; jumps: number;
  isPlaying: boolean;
  chosen: PlacedTrade | null;
  onChoose: (trade: PlacedTrade) => void;
}

/** The pie and the trades recorded so far. They look at the chart's place a few times a second, and give way to it. */
const Numbers: React.FC<NumbersProps> = memo(({ placed, count, jumps, isPlaying, chosen, onChoose }) => {
  const [closed, setClosed] = useState(() => closedBy(placed, count.current));
  const [listed, setListed] = useState(LIST_STEP);

  useEffect(() => {
    const look = () => startTransition(() => setClosed(closedBy(placed, count.current)));
    look();
    if (!isPlaying) return;
    const timer = setInterval(look, NUMBERS_MS);
    return () => clearInterval(timer);
  }, [placed, count, jumps, isPlaying]);

  // Totals up to each trade, so that a long test takes no longer to add up at the end than at the start
  const totals = useMemo(() => {
    const sum = { wins: 0, losses: 0, even: 0, r: 0 };
    return [{ ...sum }, ...placed.map(({ trade }) => {
      const r = Number(trade.r.toFixed(2));
      if (r > 0) sum.wins++; else if (r < 0) sum.losses++; else sum.even++;
      sum.r += trade.r;
      return { ...sum };
    })];
  }, [placed]);

  return (
    <>
      <OutcomePie {...totals[Math.min(closed, placed.length)]} />
      <section className="panel" aria-label="Trades">
        <div>
          <header className="flex items-baseline gap-2">
            <h3 className="text-sm font-semibold text-zinc-100">Backtest trades</h3>
            <span className="figure text-xs text-zinc-500">{closed}</span>
            {closed > 0 && <span className="ml-auto text-xs text-zinc-500">Pick one to see it on the chart</span>}
          </header>
          {closed === 0
            ? <p className="mt-3 text-[13px] text-zinc-500">Trades appear here as soon as they close.</p>
            : (
              <ul className="mt-2 -mx-2">
                {placed.slice(Math.max(0, closed - listed), closed).reverse().map((item, i) => (
                  <TradeRow key={item.trade.position.openedAt} item={item} number={closed - i} isChosen={chosen === item} onChoose={onChoose} />
                ))}
              </ul>
            )}
          {closed > listed && !isPlaying && <button type="button" onClick={() => setListed(listed + LIST_STEP * 4)} className="replay-button mt-3">Show more</button>}
        </div>
      </section>
    </>
  );
});

const moment = (seconds: number) => new Date(seconds * 1000).toLocaleString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', ...(seconds % 60 ? { second: '2-digit' } : {}), timeZone: 'UTC' });

const TradeRow: React.FC<{ item: PlacedTrade; number: number; isChosen: boolean; onChoose: (trade: PlacedTrade) => void }> = memo(({ item, number, isChosen, onChoose }) => {
  const { trade } = item;
  const isLong = trade.position.direction === 'long';
  return (
    <li>
      <button type="button" aria-pressed={isChosen} onClick={() => onChoose(item)} className="strategy-trade test-trade">
        <span className="figure text-zinc-500">{number}</span>
        <span className={isLong ? 'text-emerald-400' : 'text-rose-400'}>{isLong ? 'Buy' : 'Sell'}</span>
        <span>{moment(trade.position.openedAt)} UTC</span>
        <span className="max-sm:hidden">{reasonText(trade)}</span>
        <span className={`figure font-semibold ${toneOf(trade.r)}`}>{signedR(trade.r)}</span>
      </button>
    </li>
  );
});

const RADIUS = 42;
const AROUND = 2 * Math.PI * RADIUS;

/** Wins against losses, with what they came to after costs. */
const OutcomePie: React.FC<{ wins: number; losses: number; even: number; r: number }> = memo(({ wins, losses, even, r }) => {
  const total = wins + losses + even;
  const share = (n: number) => (total === 0 ? 0 : n / total);
  const slices = [
    { name: 'Wins', count: wins, color: 'var(--win-color)', from: 0 },
    { name: 'Losses', count: losses, color: 'var(--loss-color)', from: share(wins) },
    ...(even > 0 ? [{ name: 'Break even', count: even, color: '#71717a', from: share(wins + losses) }] : []),
  ];
  return (
    <section className="panel" aria-label="Wins and losses">
      <div className="test-pie">
        <div className="relative shrink-0">
          <svg viewBox="0 0 100 100" className="w-40 h-40 -rotate-90" role="img" aria-label={`${wins} wins and ${losses} losses, ${signedR(r)} in total`}>
            <circle cx="50" cy="50" r={RADIUS} fill="none" stroke="var(--grid-line)" strokeWidth="11" />
            {slices.filter(s => s.count > 0).map(s => (
              <circle key={s.name} cx="50" cy="50" r={RADIUS} fill="none" stroke={s.color} strokeWidth="11" strokeDasharray={`${share(s.count) * AROUND} ${AROUND}`} strokeDashoffset={-s.from * AROUND} />
            ))}
          </svg>
          <div className="absolute inset-0 grid place-content-center text-center">
            <strong className={`figure text-xl font-semibold ${toneOf(r)}`}>{signedR(r)}</strong>
            <span className="text-xs text-zinc-500">True R</span>
          </div>
        </div>
        <dl>
          {slices.map(s => (
            <div key={s.name}><dt><i style={{ background: s.color }} />{s.name}</dt><dd className="figure">{s.count}<small>{Math.round(share(s.count) * 100)}%</small></dd></div>
          ))}
          <div><dt>Average per trade</dt><dd className={`figure ${toneOf(r)}`}>{signedR(total === 0 ? 0 : r / total)}</dd></div>
          <p className="text-xs text-zinc-500">True R is what is left after fees and spread.</p>
        </dl>
      </div>
    </section>
  );
});
