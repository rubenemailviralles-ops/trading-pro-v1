import React, { memo, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Pause, Play, RotateCcw, SkipForward } from 'lucide-react';
import { useChartLook } from '../../replay/chartLook';
import { Candle } from '../../replay/engine';
import { Market, Timeframe } from '../../replay/markets';
import { Recipe, RecipeDrawing } from '../../replay/recipe';
import { reasonText, StrategyResult } from '../../replay/strategy';
import { offsetText, zonedText } from '../../replay/timezone';
import { saveSetting } from '../../storage';
import { signedR, toneOf } from '../shell/Today';
import { useFullScreen } from '../../hooks/useFullScreen';
import { SpeedSlider } from './SpeedSlider';
import { TestChart, TestChartHandle } from './TestChart';
import { closedBy, indexAt, PlacedTrade, placeTrades } from './tradeZones';

const SPEED_SETTING = 'strategy_speed';
const [SLOWEST, FASTEST, USUAL] = [0.5, 50_000, 100]; // candles a second
const NUMBERS_MS = 250; // the numbers and the list may trail behind the chart, which must never wait for them
const LIST_STEP = 25;

const readSpeed = () => {
  const saved = Number(localStorage.getItem(SPEED_SETTING));
  return saved >= SLOWEST && saved <= FASTEST ? saved : USUAL;
};

interface TestPlayerProps {
  run: { recipe: Recipe; market: Market; timeframe: Timeframe; candles: Candle[]; result: StrategyResult; drawing: RecipeDrawing };
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onFinish: () => void;
}

/** Plays a test on the chart, candle by candle, at the speed that the user sets. */
export const TestPlayer: React.FC<TestPlayerProps> = ({ run, isLight, winColor, lossColor, onFinish }) => {
  const { recipe, market, timeframe, candles, result, drawing } = run;
  const { timezone } = useChartLook();
  const placed = useMemo(() => placeTrades(result.trades, candles, timeframe.seconds), [result, candles, timeframe]);
  const first = useMemo(() => Math.max(1, indexAt(candles, result.from)), [candles, result.from]);
  const chart = useRef<TestChartHandle>(null);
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

  const tell = useCallback(() => {
    const time = candles[count.current - 1].time;
    if (clock.current) clock.current.textContent = `${zonedText(time, timezone, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' })} ${offsetText(timezone, time)}`;
    if (bar.current) bar.current.style.transform = `scaleX(${(count.current - first) / Math.max(1, candles.length - first)})`;
  }, [candles, first, timezone]);

  const finish = useCallback(() => {
    count.current = candles.length;
    chart.current?.draw(candles.length, false);
    tell();
    setChosen(null);
    setIsPlaying(false);
    setIsFinished(true);
    onFinish();
  }, [candles, tell, onFinish]);

  useEffect(() => {
    tell();
    if (!isPlaying) return;
    chart.current?.draw(count.current, true);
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
        count.current = Math.min(candles.length, count.current + by);
        if (count.current === candles.length) { finish(); return; }
        chart.current?.draw(count.current, true);
        if (now - toldAt > 100) { toldAt = now; tell(); }
      }
      frame = requestAnimationFrame(next);
    };
    frame = requestAnimationFrame(next);
    return () => cancelAnimationFrame(frame);
  }, [isPlaying, candles, finish, tell]);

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
    if (isPlaying) chart.current?.draw(count.current, false);
    setIsPlaying(!isPlaying);
  };
  const choose = useCallback((item: PlacedTrade) => {
    setIsPlaying(false);
    setChosen(item);
    chart.current?.focus(item, count.current);
    // The list can be far below the chart
    if ((panel.current?.getBoundingClientRect().top ?? 0) < 0) panel.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, []);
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
          <div className="test-stage">
            <TestChart ref={chart} candles={candles} drawing={drawing} recipe={recipe} placed={placed} digits={market.digits} seconds={timeframe.seconds} isLight={isLight} winColor={winColor} lossColor={lossColor} full={full} />
          </div>
          <div className="test-progress" aria-hidden="true"><div ref={bar} /></div>
          <div className="replay-transport test-transport">
            <button type="button" onClick={toggle} className="replay-play" aria-label={name} title={name}>
              {isPlaying ? <Pause className="w-5 h-5" /> : isFinished ? <RotateCcw className="w-5 h-5" /> : <Play className="w-5 h-5 translate-x-px" />}
            </button>
            <SpeedSlider speed={speed} min={SLOWEST} max={FASTEST} onChange={changeSpeed} />
            <button type="button" onClick={finish} disabled={isFinished} className="replay-button"><SkipForward className="w-4 h-4" /> Skip to the end</button>
          </div>
        </div>
      </section>
      <Numbers placed={placed} count={count} isPlaying={isPlaying} chosen={chosen} onChoose={choose} />
    </>
  );
};

interface NumbersProps {
  placed: PlacedTrade[];
  count: React.RefObject<number>;
  isPlaying: boolean;
  chosen: PlacedTrade | null;
  onChoose: (trade: PlacedTrade) => void;
}

/** The pie and the trades recorded so far. They look at the chart's place a few times a second, and give way to it. */
const Numbers: React.FC<NumbersProps> = memo(({ placed, count, isPlaying, chosen, onChoose }) => {
  const [closed, setClosed] = useState(() => closedBy(placed, count.current));
  const [listed, setListed] = useState(LIST_STEP);

  useEffect(() => {
    const look = () => startTransition(() => setClosed(closedBy(placed, count.current)));
    look();
    if (!isPlaying) return;
    const timer = setInterval(look, NUMBERS_MS);
    return () => clearInterval(timer);
  }, [placed, count, isPlaying]);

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

const moment = (seconds: number) => new Date(seconds * 1000).toLocaleString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', hour: '2-digit', minute: '2-digit', timeZone: 'UTC' });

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
