import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { IChartApi, ISeriesApi, Logical, SeriesType } from 'lightweight-charts';
import { Drawing, DrawingManager, DrawingKind, DrawingStyle, factoryStyleFor, MagnetMode, setDefaultStyleOverride, TableCellRef } from 'lightweight-charts-drawing';
import { saveSetting } from '../storage';
import { Candle } from './engine';
import { PlacedTool, ToolId } from './drawingTools';
import { finished, previewOf, styleOf, toolOf } from './placing';
import { findPreset, type Preset, presetOf } from './presets';
import { chartsOf, freeName, newChartId, openChart, Place, readCharts, SavedChart, saveCharts, useChartStore, withChart, withOpen, withoutChart } from './savedCharts';
import { zoneOf } from './timezone';

const PREFS_SETTING = 'drawing_prefs';
const STYLES_SETTING = 'drawing_styles';
const SAVE_MS = 300;
const UNDO_STEPS = 60;
const HOLD_MS = 500; // a finger that rests this long on a take profit removes it
const STEADY = 10; // pixels

interface Prefs {
  isBarShown: boolean;
  magnet: MagnetMode;
  keepsTool: boolean;
  /** The last tool used of each group, which its button starts again */
  recent: Record<string, PlacedTool>;
}

const readJson = <T,>(key: string, usual: T): T => {
  try {
    const saved = JSON.parse(localStorage.getItem(key) ?? 'null');
    return saved && typeof saved === 'object' ? { ...usual, ...saved } : usual;
  } catch {
    return usual;
  }
};

const readStyles = () => readJson<Partial<Record<string, DrawingStyle>>>(STYLES_SETTING, {});

/** The ready-made drawing that is being placed, whose look the preview has */
let placing: Preset | undefined;
const lookOf = (preset: Preset): DrawingStyle => { const own = readStyles()[preset.id]; return own ? { ...styleOf(preset), ...own } : styleOf(preset); };

/** New drawings look as the user last set for that tool. Trade drawings start from the user's own account and risk. */
setDefaultStyleOverride(kind => {
  if (placing && toolOf(placing.id) === kind) return placing.stamp ? previewOf(placing) : lookOf(placing);
  const own = readStyles()[kind];
  const isTrade = kind === 'long-position' || kind === 'short-position';
  if (!isTrade) return own;
  const number = (key: string, usual: number) => { const value = Number(localStorage.getItem(key)); return value > 0 ? value : usual; };
  return own ?? {
    ...factoryStyleFor(kind), accountSize: number('account_balance', 10_000), riskPercent: number('live_risk_per_trade', 1),
    // The size in units, such as 0.1274 bitcoin, and what the trade makes or loses in money
    lotSize: 1, qtyPrecision: '4', positionStats: { tpTickOffset: false, slTickOffset: false, tpAmount: false, slAmount: false, tpPL: true, slPL: true },
  };
});

/** Charts that are on screen together share these choices, so the one set of buttons always tells the truth. */
const prefListeners = new Set<(prefs: Prefs) => void>();

export interface TextEdit {
  id: string;
  x: number;
  y: number;
  isNew: boolean;
  text: string;
  /** Set for a cell of a table */
  cell?: { ref: TableCellRef; width: number; height: number };
}

/** The drawings on a chart: the tools, undo, and the saved chart that they belong to. */
export const useDrawings = ({ place, marketId, pair, candles, timezone, isIntraday }: {
  place: Place; marketId: string; pair: string; candles: Candle[]; timezone: string; isIntraday: boolean;
}) => {
  const store = useChartStore();
  const chart = openChart(store, place, marketId);
  const manager = useRef<DrawingManager | null>(null);
  const [tool, setToolState] = useState<ToolId | null>(null);
  const [selected, setSelected] = useState<Drawing[]>([]);
  const [count, setCount] = useState(0);
  const [isVisible, setIsVisible] = useState(true);
  const [isLocked, setIsLocked] = useState(false);
  const [editing, setEditing] = useState<TextEdit | null>(null);
  const [prefs, setPrefs] = useState<Prefs>(() => readJson<Prefs>(PREFS_SETTING, { isBarShown: window.matchMedia('(min-width: 640px)').matches, magnet: 'off', keepsTool: false, recent: {} }));
  const [steps, setSteps] = useState({ canUndo: false, canRedo: false });

  const data = useRef({ candles, timezone, isIntraday, place, marketId, pair, prefs });
  data.current = { candles, timezone, isIntraday, place, marketId, pair, prefs };
  /** Which chart the drawings on screen belong to */
  const loaded = useRef<{ marketId: string; chartId: string | null }>({ marketId, chartId: chart?.id ?? null });
  const history = useRef<{ states: string[]; at: number }>({ states: ['[]'], at: 0 });
  /** The drawings as they were last saved or read */
  const known = useRef('');
  const isLoading = useRef(false);
  const isErasing = useRef(false);
  const preset = useRef<Preset | undefined>(undefined);
  /** A text is one step together with its words, not an empty one first */
  const isPlacingText = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const showSteps = () => setSteps({ canUndo: history.current.at > 0, canRedo: history.current.at < history.current.states.length - 1 });

  /** Saves the drawings to their chart. A chart gets its name and place in the list with its first drawing. */
  const write = (json: string) => {
    const drawings = JSON.parse(json) as unknown[];
    const { chartId, marketId: home } = loaded.current;
    known.current = JSON.stringify(drawings);
    let next = readCharts();
    let target = next.charts.find(c => c.id === chartId);
    if (!target) {
      if (drawings.length === 0) return;
      target = { id: newChartId(), name: freeName(next, home, `${data.current.pair} chart`), marketId: home, drawings, updatedAt: Date.now() };
      loaded.current = { marketId: home, chartId: target.id };
      next = withOpen(next, data.current.place, home, target.id);
    }
    saveCharts(withChart(next, { ...target, drawings, updatedAt: Date.now() }));
  };

  /** Keeps what is on screen as one step to undo, and saves it. */
  const flush = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = undefined;
    if (!manager.current || isPlacingText.current) return;
    const json = manager.current.exportJSON();
    const { states, at } = history.current;
    if (json === states[at]) return;
    history.current = { states: [...states.slice(0, at + 1), json].slice(-UNDO_STEPS), at: Math.min(at + 1, UNDO_STEPS - 1) };
    showSteps();
    write(json);
  }, []);

  const load = useCallback((json: string) => {
    if (!manager.current) return;
    isLoading.current = true;
    manager.current.importJSON(json);
    isLoading.current = false;
    const all = manager.current.drawings();
    setCount(all.length);
    setIsLocked(all.length > 0 && all.every(d => d.locked));
    setSelected([]);
    setEditing(null);
    isPlacingText.current = false;
  }, []);

  /** Puts the drawings of the open chart on screen. */
  const loadOpen = useCallback(() => {
    const { place: at, marketId: home } = data.current;
    const open = openChart(readCharts(), at, home);
    const isSame = loaded.current.marketId === home && loaded.current.chartId === (open?.id ?? null);
    loaded.current = { marketId: home, chartId: open?.id ?? null };
    known.current = JSON.stringify(open?.drawings ?? []);
    load(known.current);
    const json = manager.current?.exportJSON() ?? '[]';
    // The chart on screen is made anew for another candle size, which must not end what can be undone
    if (!isSame || json !== history.current.states[history.current.at]) history.current = { states: [json], at: 0 };
    showSteps();
  }, [load]);

  /** Called with each new chart on screen. */
  const attach = useCallback((api: IChartApi, series: ISeriesApi<SeriesType>) => {
    const created = new DrawingManager(api, series, {
      bars: () => data.current.candles as unknown as ReturnType<NonNullable<ConstructorParameters<typeof DrawingManager>[2]>['bars'] & {}>,
      magnet: data.current.prefs.magnet,
      stayInDrawingMode: data.current.prefs.keepsTool,
      timeInfo: () => ({ timeZone: data.current.isIntraday ? zoneOf(data.current.timezone) : 'UTC', intraday: data.current.isIntraday }),
      dragToPlace: true, clampToPane: true, touchHitTolerance: 18,
    });
    manager.current = created;
    created.on('change', drawings => {
      setCount(drawings.length);
      setSelected(created.selection().flatMap(id => created.get(id) ?? []));
      if (isLoading.current) return;
      clearTimeout(timer.current);
      timer.current = setTimeout(flush, SAVE_MS);
    });
    created.on('gestureEnd', () => { if (timer.current) flush(); });
    created.on('selection', ids => {
      if (isErasing.current && ids.length > 0) {
        ids.filter(id => !created.get(id)?.locked).forEach(id => created.remove(id));
        return;
      }
      setSelected(ids.flatMap(id => created.get(id) ?? []));
    });
    created.on('tool', kind => { 
      if (!kind) preset.current = placing = undefined;
      if (!isErasing.current) setToolState(preset.current?.id ?? kind);
    });
    created.on('visibility', setIsVisible);
    let lastAdded = '';
    created.on('add', d => {
      lastAdded = d.id;
      if (preset.current && created.tool() === d.kind) created.update(finished(d, preset.current, data.current.candles, lookOf(preset.current)));
    });
    created.on('textEdit', (d, at) => {
      const isNew = d.id === lastAdded && !d.text;
      isPlacingText.current = isNew;
      setEditing({ id: d.id, x: at.x, y: at.y, isNew, text: d.text ?? '' });
      lastAdded = '';
    });
    created.on('tableEdit', (d, cell, box) => setEditing({
      id: d.id, x: box.left, y: box.top, isNew: false, text: d.style.tableCells?.[cell[0]]?.[cell[1]] ?? '', cell: { ref: cell, width: box.width, height: box.height },
    }));
    /** The long or short position whose take profit is at this point of the screen */
    const targetAt = ({ clientX, clientY }: MouseEvent): Drawing | undefined => {
      const box = api.chartElement().getBoundingClientRect();
      const [x, y] = [clientX - box.left, clientY - box.top];
      const bars = data.current.candles;
      const last = bars.length - 1;
      const placeOf = (time: number) => {
        const size = bars[last].time - bars[last - 1].time;
        const at = time > bars[last].time ? last + (time - bars[last].time) / size : bars.findIndex(c => c.time >= time);
        return api.timeScale().logicalToCoordinate(at as Logical) ?? NaN;
      };
      if (last < 1 || created.tool() !== null || !created.drawingsVisible()) return undefined;
      return created.drawings().slice().reverse().find(d => {
        const trade = tradeOf(d);
        if (!trade || trade.target === null || d.locked || d.hidden || d.points.length < 2) return false;
        const [from, to] = d.points.slice(0, 2).map(p => placeOf(Number(p.time)));
        const [entry, target] = [trade.entry, trade.target].map(price => Number(series.priceToCoordinate(price)));
        const up = Math.sign(entry - target);
        // Its words are just past the line
        return x >= Math.min(from, to) - 6 && x <= Math.max(from, to) + 6 && (entry - y) * up > 6 && (y - target) * up > -26;
      });
    };
    const dropTarget = (id: string) => {
      const drawing = created.get(id);
      if (!drawing || !tradeOf(drawing)?.target) return;
      created.update(withTarget(drawing, false));
      created.select([id]);
    };
    const gestures = new AbortController();
    let hold: { id: string; x: number; y: number; isDone: boolean; timer: ReturnType<typeof setTimeout> } | null = null;
    const endHold = () => {
      if (!hold) return;
      const { id, isDone, timer } = hold;
      clearTimeout(timer);
      hold = null;
      // The finger may have moved a little, which puts the drawing back as it was when it was touched
      if (isDone) setTimeout(() => dropTarget(id));
    };
    const listen = <K extends keyof WindowEventMap>(on: Window | HTMLElement, name: K, tell: (e: WindowEventMap[K]) => void) =>
      on.addEventListener(name, tell as EventListener, { capture: true, signal: gestures.signal });
    listen(api.chartElement(), 'contextmenu', e => {
      const drawing = targetAt(e);
      if (!drawing && !hold) return;
      e.preventDefault();
      if (drawing && !hold) dropTarget(drawing.id);
    });
    listen(api.chartElement(), 'pointerdown', e => {
      endHold();
      const drawing = e.pointerType !== 'mouse' && e.isPrimary ? targetAt(e) : undefined;
      if (!drawing) return;
      const { id } = drawing;
      hold = { id, x: e.clientX, y: e.clientY, isDone: false, timer: setTimeout(() => { if (hold) hold.isDone = true; dropTarget(id); }, HOLD_MS) };
    });
    listen(window, 'pointermove', e => { if (hold && !hold.isDone && Math.hypot(e.clientX - hold.x, e.clientY - hold.y) > STEADY) endHold(); });
    listen(window, 'pointerup', endHold);
    listen(window, 'pointercancel', endHold);
    setIsVisible(true);
    setToolState(null);
    isErasing.current = false;
    loadOpen();
    return () => {
      gestures.abort();
      clearTimeout(hold?.timer);
      flush();
      created.destroy();
      if (manager.current === created) manager.current = null;
    };
  }, [flush, loadOpen]);

  // Another market or another saved chart
  useEffect(() => {
    if (loaded.current.marketId === marketId && loaded.current.chartId === (chart?.id ?? null)) return;
    flush();
    loadOpen();
  }, [marketId, chart?.id, flush, loadOpen]);

  // The same saved chart was drawn on in the chart beside this one, which shows at once here and is one step to undo
  useEffect(() => {
    if (!chart || !manager.current || loaded.current.chartId !== chart.id) return;
    const json = JSON.stringify(chart.drawings);
    if (json === known.current) return;
    known.current = json;
    clearTimeout(timer.current);
    timer.current = undefined;
    load(json);
    const { states, at } = history.current;
    history.current = { states: [...states.slice(0, at + 1), manager.current.exportJSON()].slice(-UNDO_STEPS), at: Math.min(at + 1, UNDO_STEPS - 1) };
    showSteps();
  }, [chart, load]);

  useEffect(() => {
    // Phones can end an app that is out of view without saying so
    const onHide = () => { if (document.visibilityState === 'hidden') flush(); };
    window.addEventListener('pagehide', flush);
    document.addEventListener('visibilitychange', onHide);
    return () => {
      window.removeEventListener('pagehide', flush);
      document.removeEventListener('visibilitychange', onHide);
    };
  }, [flush]);

  useEffect(() => {
    const show = (next: Prefs) => {
      setPrefs(next);
      manager.current?.setMagnet(next.magnet);
      manager.current?.setStayInDrawingMode(next.keepsTool);
    };
    prefListeners.add(show);
    return () => { prefListeners.delete(show); };
  }, []);

  const setPref = (change: Partial<Prefs>) => {
    const next = { ...prefs, ...change };
    saveSetting(PREFS_SETTING, JSON.stringify(next));
    prefListeners.forEach(tell => tell(next));
  };

  const setTool = (next: ToolId | null, glyph?: string) => {
    if (!manager.current) return;
    isErasing.current = false;
    manager.current.select([]);
    isErasing.current = next === 'eraser';
    const wanted = next ? findPreset(next) : undefined;
    preset.current = placing = wanted;
    manager.current.setTool(!next || next === 'eraser' ? null : toolOf(next), glyph ? { glyph } : undefined);
    setToolState(next);
  };

  const go = (by: -1 | 1) => {
    flush();
    const { states, at } = history.current;
    if (!states[at + by]) return;
    history.current = { states, at: at + by };
    load(states[at + by]);
    write(states[at + by]);
    showSteps();
  };

  const change = (next: Drawing) => { manager.current?.update(next); };
  const each = (change: (d: Drawing) => Drawing) => manager.current?.drawings().slice().forEach(d => manager.current?.update(change(d)));

  // --- Saved charts ---
  const open = (id: string | null) => {
    flush();
    saveCharts(withOpen(readCharts(), place, marketId, id));
  };

  return useMemo(() => ({
    attach, tool, setTool, selected, change, count, prefs, setPref, isVisible, isLocked, editing, ...steps,
    /** Whether Escape has something to stop before it closes the full screen */
    isBusy: tool !== null || selected.length > 0 || editing !== null,
    /** Saves what is on screen at once. Gives the id of its chart, or null while that is empty. */
    saveNow: () => { flush(); return loaded.current.chartId; },
    /** Everything drawn on the chart now */
    all: () => manager.current?.drawings() ?? [],
    undo: () => go(-1),
    redo: () => go(1),
    remove: (ids: string[]) => ids.forEach(id => manager.current?.remove(id)),
    restore: (d: Drawing) => { manager.current?.add(d); },
    clear: () => { manager.current?.clear(); setSelected([]); },
    clone: (d: Drawing) => {
      const step = (data.current.candles[data.current.candles.length - 1]?.time ?? 0) - (data.current.candles[data.current.candles.length - 4]?.time ?? 0);
      const points = d.points.map(p => ({ ...p, time: (p.time as number) + step }));
      const id = manager.current?.add({ ...d, id: `dw_${newChartId()}`, points } as unknown as Drawing);
      if (id) manager.current?.select([id]);
    },
    toFront: (id: string) => manager.current?.bringToFront(id),
    toBack: (id: string) => manager.current?.sendToBack(id),
    toggleVisible: () => manager.current?.setDrawingsVisible(!isVisible),
    toggleLocked: () => { each(d => ({ ...d, locked: !isLocked })); setIsLocked(!isLocked); },
    /** Uses this look for every new drawing of its kind. */
    keepStyle: (d: Drawing) => {
      const made = presetOf(d);
      const { text, stopLevel: _stop, profitLevel: _target, tableCells: _cells, angle: _angle, ...style } = d.style.profitLevel === 0 ? withTarget(d, true).style : d.style;
      saveSetting(STYLES_SETTING, JSON.stringify({ ...readStyles(), [made?.id ?? d.kind]: made ? { ...style, text } : style }));
    },
    resetStyle: (d: Drawing) => {
      const made = presetOf(d);
      const { [made?.id ?? d.kind]: _own, ...rest } = readStyles();
      saveSetting(STYLES_SETTING, JSON.stringify(rest));
      if (made) { change({ ...d, style: styleOf(made) }); return; }
      const { text, stopLevel, profitLevel, tableCells, angle } = d.style;
      const next = { ...d, style: { ...factoryStyleFor(d.kind), ...JSON.parse(JSON.stringify({ text, stopLevel, profitLevel, tableCells, angle })) } };
      change(profitLevel === 0 ? withTarget(next, false) : next);
    },
    startText: (d: Drawing) => setEditing({ id: d.id, x: 40, y: 60, isNew: false, text: d.text ?? '' }),
    finishText: (text: string | null) => {
      const drawing = editing && manager.current?.get(editing.id);
      setEditing(null);
      isPlacingText.current = false;
      if (!drawing || !editing) return;
      if (editing.cell) {
        if (text !== null) manager.current?.setTableCellText(drawing.id, editing.cell.ref, text);
        manager.current?.endTableEdit();
      } else if (editing.isNew && !text?.trim()) manager.current?.remove(drawing.id);
      else if (text !== null) change({ ...drawing, text });
    },
    chart, charts: chartsOf(store, marketId),
    open,
    /** An empty chart of the same market. The one that was open stays in the list. */
    startEmpty: () => open(null),
    rename: (target: SavedChart, name: string) => { flush(); const fresh = readCharts().charts.find(c => c.id === target.id); if (fresh && name.trim()) saveCharts(withChart(readCharts(), { ...fresh, name: name.trim() })); },
    duplicate: (target: SavedChart) => {
      flush();
      const now = readCharts();
      const source = now.charts.find(c => c.id === target.id);
      if (!source) return;
      const copy = { ...source, id: newChartId(), name: freeName(now, marketId, `${source.name} copy`), updatedAt: Date.now() };
      saveCharts(withOpen(withChart(now, copy), place, marketId, copy.id));
    },
    deleteChart: (target: SavedChart) => {
      flush();
      saveCharts(withoutChart(readCharts(), target.id));
    },
  }), [attach, tool, selected, count, prefs, isVisible, isLocked, editing, steps, store, chart, marketId, place]);
};

export type Drawings = ReturnType<typeof useDrawings>;

const isTrade = (d: Drawing) => d.kind === 'long-position' || d.kind === 'short-position';

/** What the drawing says about its take profit, which means nothing once that is gone */
const TARGET_STATS = ['tpPriceOffset', 'tpPercentOffset', 'tpTickOffset', 'tpAmount', 'tpPL', 'openClosePL', 'riskRewardRatio'] as const;

/** A long or short position with or without its take profit. Without one, its profit area has no height. */
export const withTarget = (d: Drawing, isOn: boolean): Drawing => {
  const { profitLevel: _old, positionStats, ...style } = d.style;
  const stats = Object.fromEntries(Object.entries(positionStats ?? {}).filter(([name]) => !(TARGET_STATS as readonly string[]).includes(name)));
  const own = isOn ? { ...stats, tpTickOffset: false, tpAmount: false, tpPL: true } : { ...stats, ...Object.fromEntries(TARGET_STATS.map(name => [name, false])) };
  return { ...d, style: { ...style, positionStats: own, profitLevel: isOn ? (style.stopLevel ?? 0) * 2 : 0 } } as Drawing;
};

/** The prices of a long or short position drawing, to trade it as drawn. The target is null once it was taken away. */
export const tradeOf = (d: Drawing): { direction: 'long' | 'short'; entry: number; stop: number; target: number | null; drawing: Drawing } | null => {
  if (!isTrade(d)) return null;
  const { stopLevel, profitLevel } = d.style;
  if (!stopLevel || profitLevel === undefined) return null;
  const entry = d.points[0].price;
  const side = d.kind === 'long-position' ? 1 : -1;
  return { direction: side === 1 ? 'long' : 'short', entry, stop: entry - side * stopLevel, target: profitLevel > 0 ? entry + side * profitLevel : null, drawing: d };
};

/**
 * A trade of the journal as a long or short position drawing, from the candle it was entered on to `until`.
 * Null without a stop and a target, as it then has no area to show.
 */
export const positionOf = (
  trade: { direction: 'long' | 'short'; entry: number; stop?: number; target?: number }, from: number, until: number, colors: { win: string; loss: string },
): Drawing | null => {
  const { direction, entry, stop, target } = trade;
  const side = direction === 'long' ? 1 : -1;
  const stopLevel = stop ? Math.max(0, (entry - stop) * side) : 0;
  const profitLevel = target ? Math.max(0, (target - entry) * side) : 0;
  if (stopLevel === 0 && profitLevel === 0) return null;
  const kind: DrawingKind = side === 1 ? 'long-position' : 'short-position';
  const stats = Object.fromEntries([...TARGET_STATS, 'qty', 'slPriceOffset', 'slPercentOffset', 'slTickOffset', 'slAmount', 'slPL'].map(name => [name, false]));
  return {
    id: 'trade', kind, points: [{ time: from, price: entry }, { time: until, price: entry }],
    style: {
      ...factoryStyleFor(kind), stopLevel, profitLevel, stopColor: colors.loss, targetColor: colors.win, stopTransparency: 72, targetTransparency: 72,
      // Only how far each level is, without words, as those of the drawing are always English
      showStats: true, compactStats: true,
      positionStats: { ...stats, tpPriceOffset: profitLevel > 0, tpPercentOffset: profitLevel > 0, slPriceOffset: stopLevel > 0, slPercentOffset: stopLevel > 0 },
    },
  } as unknown as Drawing;
};
