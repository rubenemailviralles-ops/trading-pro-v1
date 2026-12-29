import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Maximize2, Minimize2, Pause, Play, Settings2, SkipForward, Sigma, Trash2, Wand2, X } from 'lucide-react';
import { BacktestTrade, TradingSystem } from '../../types';
import { averageRange, checkLevels, DEFAULT_PLAN, Direction, ExitPlan, groupCandles, rMultiple, trailAfterMove } from '../../replay/engine';
import { ActiveIndicator, findIndicator, findRecipe, inputSummary, newIndicator, readIndicators, readRecipes, saveIndicators, saveRecipes } from '../../replay/indicators';
import { copyRecipe, MICHAELS_BANDS, partName, Recipe } from '../../replay/recipe';
import { TIMEFRAMES } from '../../replay/markets';
import { readExitPlans, saveExitPlans } from '../../replay/exitPlans';
import { useReplay } from '../../replay/useReplay';
import { signedR, toneOf } from '../shell/Today';
import { IndicatorMaker } from './IndicatorMaker';
import { IndicatorPicker } from './IndicatorPicker';
import { IndicatorSettings } from './IndicatorSettings';
import { ChartMarker, Level, LevelName, ReplayChart } from './ReplayChart';
import { ReplayStart } from './ReplayStart';
import { Draft, TradeTicket } from './TradeTicket';

const SPEEDS = [1, 2, 5, 10];

interface ChartReplayProps {
  systems: TradingSystem[];
  activeSystemId: string;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onLogTrade: (systemId: string, trade: BacktestTrade) => void;
  onRemoveTrade: (systemId: string, tradeId: string) => void;
}

const formatMoment = (seconds: number, hasTime: boolean) => new Date(seconds * 1000).toLocaleString('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', year: 'numeric', ...(hasTime ? { hour: '2-digit', minute: '2-digit' } : {}), timeZone: 'UTC',
});

export const ChartReplay: React.FC<ChartReplayProps> = ({ systems, activeSystemId, isLight, winColor, lossColor, onLogTrade, onRemoveTrade }) => {
  const replay = useReplay(onLogTrade);
  const { session, isPlaying, setIsPlaying, speed, setSpeed, step, error, loadMore } = replay;
  const [draft, setDraft] = useState<Draft | null>(null);
  const [viewSeconds, setViewSeconds] = useState<number | null>(null);
  const [recipes, setRecipes] = useState<Recipe[]>(readRecipes);
  const [indicators, setIndicators] = useState<ActiveIndicator[]>(() => readIndicators(recipes));
  const [failed, setFailed] = useState<string[]>([]);
  const [isPicking, setIsPicking] = useState(false);
  const [editedKey, setEditedKey] = useState<string | null>(null);
  /** The indicator maker: a recipe to change, or null to start a new one. Closed while undefined. */
  const [making, setMaking] = useState<Recipe | null>();
  const [isFocused, setIsFocused] = useState(false);

  useEffect(() => saveIndicators(indicators), [indicators]);
  useEffect(() => saveRecipes(recipes), [recipes]);

  const openMaker = (recipe: Recipe | null) => { setIsPlaying(false); setIsPicking(false); setMaking(recipe); };
  const saveRecipe = (recipe: Recipe) => {
    setRecipes(list => (list.some(r => r.id === recipe.id) ? list.map(r => (r.id === recipe.id ? recipe : r)) : [...list, recipe]));
    setIndicators(list => (list.some(i => i.id === recipe.id) ? list : [...list, newIndicator(recipe.id)]));
    setMaking(undefined);
  };
  const deleteRecipe = (id: string) => {
    setIndicators(list => list.filter(i => i.id !== id));
    setRecipes(list => list.filter(r => r.id !== id));
  };

  const market = session?.market;
  const seconds = session?.timeframe.seconds ?? 0;
  const view = Math.max(viewSeconds ?? seconds, seconds);
  const candles = useMemo(() => {
    const shown = session?.candles.slice(0, session.shown) ?? [];
    return view > seconds ? groupCandles(shown, view) : shown;
  }, [session?.candles, session?.shown, view, seconds]);

  const trades = useMemo(() => {
    if (!session) return [];
    const log = systems.find(s => s.id === session.systemId)?.backtests ?? [];
    return session.tradeIds.flatMap(id => log.find(t => t.id === id) ?? []);
  }, [systems, session?.systemId, session?.tradeIds]);

  const price = session ? session.candles[session.shown - 1].close : 0;
  const digits = market?.digits ?? 2;
  const position = session?.position ?? null;

  const [plans, setPlans] = useState(readExitPlans);
  const plan = plans[session?.systemId ?? ''] ?? DEFAULT_PLAN;
  const savePlan = (next: ExitPlan) => {
    if (!session) return;
    const all = { ...plans, [session.systemId]: next };
    setPlans(all);
    saveExitPlans(all);
  };

  const pick = useCallback((direction: Direction) => {
    if (!session || session.position) return;
    setIsPlaying(false);
    const revealed = session.candles.slice(0, session.shown);
    const entry = revealed[revealed.length - 1].close;
    const side = direction === 'long' ? 1 : -1;
    const risk = Math.max(averageRange(revealed) * 1.5, 2 / 10 ** digits);
    setDraft({ direction, stop: (entry - side * risk).toFixed(digits), target: plan.targetR === null ? '' : (entry + side * risk * plan.targetR).toFixed(digits), trailR: plan.trailR });
  }, [session, digits, plan, setIsPlaying]);

  const place = () => {
    if (!draft) return;
    replay.openTrade(draft.direction, parseFloat(draft.stop), draft.target.trim() === '' ? null : parseFloat(draft.target), draft.trailR);
    setDraft(null);
  };

  const levels = useMemo((): Level[] => {
    if (position) {
      const levelR = (value: number) => signedR(rMultiple(position, value));
      return [
        { name: 'entry', price: position.entry, label: position.direction === 'long' ? 'Bought' : 'Sold', isDraggable: false },
        { name: 'stop', price: position.stop, label: `${position.trailR === null ? 'Stop' : 'Trailing stop'} ${levelR(position.stop)}`, isDraggable: true },
        ...(position.target === null ? [] : [{ name: 'target' as const, price: position.target, label: `Target ${levelR(position.target)}`, isDraggable: true, canRemove: true }]),
      ];
    }
    if (!draft) return [];
    const stop = parseFloat(draft.stop);
    const target = parseFloat(draft.target);
    const reward = signedR(rMultiple({ direction: draft.direction, entry: price, initialStop: stop }, target));
    return [
      ...(stop > 0 ? [{ name: 'stop' as const, price: stop, label: draft.trailR === null ? 'Stop -1.00R' : 'Trailing stop -1.00R', isDraggable: true }] : []),
      ...(target > 0 ? [{ name: 'target' as const, price: target, label: stop > 0 ? `Target ${reward}` : 'Target', isDraggable: true, canRemove: true }] : []),
    ];
  }, [position, draft, price]);

  const moveLevel = (name: LevelName, value: number) => {
    if (position) {
      const next = { stop: position.stop, target: position.target, [name]: value };
      if (checkLevels(position.direction, price, next.stop, next.target) === null) {
        replay.moveLevels({ [name]: value, ...(name === 'stop' ? { trailR: trailAfterMove(position, price, value) } : {}) });
      }
    } else {
      setDraft(current => current && { ...current, [name]: value.toFixed(digits) });
    }
  };

  const removeLevel = (name: LevelName) => {
    if (name !== 'target') return;
    if (position) replay.moveLevels({ target: null });
    else setDraft(current => current && { ...current, target: '' });
  };

  const markers = useMemo((): ChartMarker[] => {
    // Trades happen as a candle closes, so they belong to the candle before that moment
    const candleOf = (moment: number) => Math.floor((moment - seconds) / view) * view;
    const list = trades.flatMap((t): ChartMarker[] => {
      if (!t.date || !t.time || !t.direction) return [];
      const opened = Date.parse(`${t.date}T${t.time}:00Z`) / 1000;
      return [
        { time: candleOf(opened), direction: t.direction, text: '' },
        { time: candleOf(opened + Number(t.duration || 0) * 60), direction: t.direction, text: signedR(Number(t.rMultiple)), isExit: true },
      ];
    });
    if (position) list.push({ time: candleOf(position.openedAt), direction: position.direction, text: '' });
    return list;
  }, [trades, position?.openedAt, position?.direction, seconds, view]);

  const markFailed = useCallback((key: string, hasFailed: boolean) => {
    setFailed(current => (current.includes(key) === hasFailed ? current : hasFailed ? [...current, key] : current.filter(k => k !== key)));
  }, []);

  const isDialogOpen = isPicking || editedKey !== null || making !== undefined;
  useEffect(() => {
    if (!session || isDialogOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement;
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName) || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('.fixed.inset-0:not(.replay-session)')) return; // another window is open
      if (e.key === 'ArrowRight') { setIsPlaying(false); step(); }
      else if (e.key === ' ') setIsPlaying(playing => !playing);
      else if (e.key.toLowerCase() === 'b') pick('long');
      else if (e.key.toLowerCase() === 's') pick('short');
      else if (e.key === 'Escape') setIsFocused(false);
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [session !== null, isDialogOpen, pick, step, setIsPlaying]);

  if (!session || !market) return <ReplayStart replay={replay} systems={systems} activeSystemId={activeSystemId} />;

  const lastCandle = session.candles[session.shown - 1];
  const isFinished = session.isAtEnd && session.shown >= session.candles.length;
  const totalR = trades.reduce((sum, t) => sum + Number(t.rMultiple || 0), 0);
  const wins = trades.filter(t => t.outcome === 'win').length;
  const system = systems.find(s => s.id === session.systemId);
  const edited = indicators.find(i => i.key === editedKey);
  const views = TIMEFRAMES.filter(t => t.seconds >= seconds && t.seconds <= seconds * 48);

  return (
    <div className={`replay-session ${isFocused ? 'is-focused fixed inset-0 z-50' : ''}`}>
      <section className="panel replay-main" aria-label="Replay chart">
        <div className="replay-layout">
          <header className="replay-toolbar">
            <button type="button" onClick={() => { setDraft(null); setViewSeconds(null); setIsFocused(false); replay.leave(); }} className="replay-icon" title="Choose another market or day" aria-label="Choose another market or day"><X className="w-4 h-4" /></button>
            <div className="mr-auto min-w-0 flex-1">
              <h2 className="text-[15px] font-semibold leading-tight text-zinc-100">{market.pair}</h2>
              <p className="text-xs tabular-nums text-zinc-500 truncate">{formatMoment(lastCandle.time + seconds, seconds < 86400)} UTC</p>
            </div>
            {views.length > 1 && (
              <div className="replay-segment is-compact replay-views" role="group" aria-label="View candles as">
                {views.map(t => <button key={t.id} type="button" aria-pressed={view === t.seconds} onClick={() => setViewSeconds(t.seconds)}>{t.label}</button>)}
              </div>
            )}
            <button type="button" onClick={() => setIsPicking(true)} className="replay-button is-tool" aria-label="Indicators"><Sigma className="w-4 h-4" /><span className="hidden sm:inline">Indicators</span></button>
            <button type="button" onClick={() => openMaker(null)} className="replay-button is-tool" aria-label="Create an indicator" title="Create your own indicator"><Wand2 className="w-4 h-4" /><span className="hidden sm:inline">Create</span></button>
            <button type="button" onClick={() => setIsFocused(!isFocused)} className="replay-icon" aria-label={isFocused ? 'Leave full screen' : 'Full screen'} title={isFocused ? 'Leave full screen (Esc)' : 'Full screen'}>
              {isFocused ? <Minimize2 className="w-4 h-4" /> : <Maximize2 className="w-4 h-4" />}
            </button>
          </header>

          {indicators.length > 0 && (
            <ul className="replay-active" aria-label="Indicators on the chart">
              {indicators.map(i => {
                const recipe = findRecipe(i.id, recipes);
                if (recipe) {
                  return (
                    <li key={i.key} className={failed.includes(i.key) ? 'has-failed' : ''}>
                      <button type="button" onClick={() => openMaker(recipe.id === MICHAELS_BANDS.recipe.id ? copyRecipe(recipe, 'My bands') : recipe)} title={failed.includes(i.key) ? 'Could not be drawn' : recipe.parts.map(partName).join(', ')}>
                        <i style={{ background: recipe.bands[0]?.up ?? 'var(--color-zinc-500)' }} />
                        {recipe.name}
                        <Settings2 className="w-3 h-3 text-zinc-500" />
                      </button>
                      <button type="button" aria-label={`Remove ${recipe.name}`} onClick={() => setIndicators(list => list.filter(x => x.key !== i.key))}><X className="w-3 h-3" /></button>
                    </li>
                  );
                }
                const entry = findIndicator(i.id);
                if (!entry) return null;
                const color = i.plots[entry.plotConfig[0]?.id]?.color ?? entry.plotConfig[0]?.color;
                const summary = inputSummary(entry, i.inputs);
                return (
                  <li key={i.key} className={failed.includes(i.key) ? 'has-failed' : ''}>
                    <button type="button" onClick={() => setEditedKey(i.key)} title={failed.includes(i.key) ? 'Could not be drawn with these settings' : `${entry.name} settings`}>
                      <i style={{ background: color && color !== 'transparent' ? color : 'var(--color-zinc-500)' }} />
                      {entry.shortName}{summary && <span className="text-zinc-500 tabular-nums">{summary}</span>}
                      <Settings2 className="w-3 h-3 text-zinc-500" />
                    </button>
                    <button type="button" aria-label={`Remove ${entry.name}`} onClick={() => setIndicators(list => list.filter(x => x.key !== i.key))}><X className="w-3 h-3" /></button>
                  </li>
                );
              })}
            </ul>
          )}

          <div className="replay-canvas">
            <ReplayChart
              viewKey={`${market.id}-${view}-${session.candles[0].time}`}
              candles={candles} digits={digits} seconds={view} pair={market.pair} levels={levels} markers={markers} indicators={indicators} recipes={recipes}
              isLight={isLight} winColor={winColor} lossColor={lossColor} onMoveLevel={moveLevel} onRemoveLevel={removeLevel} onIndicatorFailed={markFailed}
            />
          </div>

          <div className="replay-transport">
            <button type="button" onClick={() => setIsPlaying(!isPlaying)} disabled={isFinished} className="replay-play" aria-label={isPlaying ? 'Pause' : 'Play'} title={`${isPlaying ? 'Pause' : 'Play'} (Space)`}>
              {isPlaying ? <Pause className="w-5 h-5" /> : <Play className="w-5 h-5 translate-x-px" />}
            </button>
            <button type="button" onClick={() => { setIsPlaying(false); step(); }} disabled={isFinished} className="replay-button" title="Next candle (right arrow)"><SkipForward className="w-4 h-4" /> Next<span className="hidden sm:inline -ml-1">candle</span></button>
            <div className="replay-segment is-compact ml-auto" role="group" aria-label="Speed">
              {SPEEDS.map(s => <button key={s} type="button" aria-pressed={speed === s} onClick={() => setSpeed(s)} title={`${s} candle${s > 1 ? 's' : ''} a second`}>{s}×</button>)}
            </div>
          </div>
          {(error || isFinished) && (
            <p role="alert" className="px-4 pb-3 text-xs text-rose-400">
              {error ? <>{error.message} <button type="button" onClick={() => void loadMore()} className="underline cursor-pointer">Try again</button></> : 'You have reached today. There are no more candles to replay.'}
            </p>
          )}
        </div>
      </section>

      <aside className="replay-side">
        <section className="panel" aria-label="Trade">
          <TradeTicket
            price={price} digits={digits} draft={draft} position={position} plan={plan} systemName={system?.name} onSavePlan={savePlan}
            onDraft={setDraft} onPick={pick} onPlace={place} onMoveLevels={replay.moveLevels} onClose={replay.closeTrade}
          />
        </section>

        <section className="panel" aria-label="This session">
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-2">
              <div><span className="block text-xs text-zinc-500">Session</span><span className={`text-lg font-semibold tabular-nums ${toneOf(totalR)}`}>{signedR(totalR)}</span></div>
              <div><span className="block text-xs text-zinc-500">Win rate</span><span className="text-lg font-semibold tabular-nums text-zinc-100">{trades.length ? `${Math.round((wins / trades.length) * 100)}%` : '–'}</span></div>
              <div><span className="block text-xs text-zinc-500">Trades</span><span className="text-lg font-semibold tabular-nums text-zinc-100">{trades.length}</span></div>
            </div>
            {trades.length > 0 && (
              <ul className="max-h-64 overflow-y-auto -mx-2">
                {[...trades].reverse().map(t => (
                  <li key={t.id} className="group flex items-center gap-3 px-2 py-1.5 rounded-lg text-xs tabular-nums">
                    <span className={t.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}>{t.direction === 'long' ? 'Buy' : 'Sell'}</span>
                    <span className="mr-auto text-zinc-400">{t.date} {t.time}</span>
                    <span className={`font-semibold ${toneOf(Number(t.rMultiple))}`}>{signedR(Number(t.rMultiple))}</span>
                    <button type="button" aria-label="Delete this practice trade" title="Delete from the log" onClick={() => onRemoveTrade(session.systemId, t.id)} className="replay-delete"><Trash2 className="w-3.5 h-3.5" /></button>
                  </li>
                ))}
              </ul>
            )}
            <p className="text-xs text-zinc-500">{system ? `Finished trades are saved to ${system.name}, tagged Replay.` : 'The system these trades belong to was deleted, so new ones are not saved.'}</p>
          </div>
        </section>

        <p className="replay-credit">
          Prices: {market.source === 'binance'
            ? <a href="https://data.binance.vision" target="_blank" rel="noreferrer">Binance Vision (CC BY-NC-SA 4.0)</a>
            : <a href="https://twelvedata.com" target="_blank" rel="noreferrer">Data provided by Twelve Data</a>}.
          If a candle touches both your stop and target, the stop counts.
        </p>
      </aside>

      {isPicking && <IndicatorPicker active={indicators} onAdd={id => setIndicators(list => [...list, newIndicator(id)])} onClose={() => setIsPicking(false)} own={{ recipes, onEdit: openMaker, onDelete: deleteRecipe }} />}
      {making !== undefined && (
        <IndicatorMaker
          initial={making} active={indicators} candles={candles} digits={digits} seconds={view} pair={market.pair}
          isLight={isLight} winColor={winColor} lossColor={lossColor} onSave={saveRecipe} onClose={() => setMaking(undefined)}
        />
      )}
      {edited && (
        <IndicatorSettings
          key={edited.key} indicator={edited}
          onChange={next => setIndicators(list => list.map(i => (i.key === next.key ? next : i)))}
          onRemove={() => { setIndicators(list => list.filter(i => i.key !== edited.key)); setEditedKey(null); }}
          onClose={() => setEditedKey(null)}
        />
      )}
    </div>
  );
};
