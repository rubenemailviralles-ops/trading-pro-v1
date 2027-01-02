import React, { useEffect, useRef, useState } from 'react';
import type { Drawing, DrawingKind, DrawingStyle, LevelDef } from 'lightweight-charts-drawing';
import {
  ArrowDownToLine, ArrowRightCircle, ArrowUpToLine, Baseline, BellPlus, BellRing, Brush, CandlestickChart, Check, ChevronRight, Copy, Eraser, Eye, EyeOff, GitFork, Lock, LockOpen, Magnet,
  MousePointer2, PenLine, Redo2, Settings2, Shapes, Target, Trash2, TrendingUp, Type, Undo2, X,
} from 'lucide-react';
import { ICONS, PlacedTool, TOOL_GROUPS, TOOL_KEYS, TOOL_NAMES, toolName } from '../../replay/drawingTools';
import type { ChartAlerts } from '../../alerts/useChartAlerts';
import { Drawings, tradeOf, withTarget } from '../../replay/useDrawings';
import { ReplayDialog } from './IndicatorPicker';
import { findPreset, presetOf } from '../../replay/presets';
import { ColorField, NumberField, Toggle } from './IndicatorSettings';
import { ToolIcon } from './ToolIcon';

export type DrawnTrade = NonNullable<ReturnType<typeof tradeOf>>;

const GROUP_ICONS: Record<string, React.FC<{ className?: string }>> = { lines: TrendingUp, fib: Baseline, trades: CandlestickChart, shapes: Brush, patterns: GitFork, text: Type };
const KEY_OF = Object.fromEntries(Object.values(TOOL_KEYS).map(({ tool, label }) => [tool, label])) as Partial<Record<PlacedTool, string>>;
const MAGNETS = { off: 'Magnet off', weak: 'Magnet: near prices', strong: 'Magnet: always' } as const;
const NEXT_MAGNET = { off: 'weak', weak: 'strong', strong: 'off' } as const;

/** The bar with every drawing tool. It stands beside the chart, and lies above it on phones. */
export const DrawingBar: React.FC<{ drawings: Drawings }> = ({ drawings }) => {
  const { tool, setTool, prefs, setPref } = drawings;
  const [openGroup, setOpenGroup] = useState<string | null>(null);
  const [isConfirming, setIsConfirming] = useState(false);
  const frame = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!openGroup) return;
    const close = (e: PointerEvent) => { if (!frame.current?.contains(e.target as Node)) setOpenGroup(null); };
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape') { setOpenGroup(null); e.stopImmediatePropagation(); } };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [openGroup]);

  useEffect(() => {
    if (!isConfirming) return;
    const timer = setTimeout(() => setIsConfirming(false), 4000);
    return () => clearTimeout(timer);
  }, [isConfirming]);

  const start = (kind: PlacedTool, groupId: string, glyph?: string) => {
    setPref({ recent: { ...prefs.recent, [groupId]: kind } });
    setTool(kind, glyph);
    setOpenGroup(null);
  };
  const group = TOOL_GROUPS.find(g => g.id === openGroup);

  return (
    <div className="draw-frame" ref={frame}>
      <div className="draw-bar" role="toolbar" aria-label="Drawing tools">
        <button type="button" aria-pressed={tool === null} onClick={() => setTool(null)} title="Pointer (Esc)" aria-label="Pointer"><MousePointer2 /></button>
        {TOOL_GROUPS.map(g => {
          const Icon = GROUP_ICONS[g.id];
          const isOn = g.sections.some(s => s.tools.some(([kind]) => kind === tool));
          return (
            <button
              key={g.id} type="button" aria-pressed={isOn} aria-expanded={openGroup === g.id} aria-label={g.name}
              title={isOn ? `${g.name}: ${TOOL_NAMES[tool as PlacedTool]}` : g.name} onClick={() => setOpenGroup(openGroup === g.id ? null : g.id)}
            >
              <Icon /><ChevronRight className="draw-more" />
            </button>
          );
        })}
        <button type="button" aria-pressed={tool === 'eraser'} onClick={() => setTool(tool === 'eraser' ? null : 'eraser')} title="Eraser: tap a drawing to delete it" aria-label="Eraser"><Eraser /></button>
        <hr />
        <button type="button" disabled={!drawings.canUndo} onClick={drawings.undo} title="Undo (Ctrl Z)" aria-label="Undo"><Undo2 /></button>
        <button type="button" disabled={!drawings.canRedo} onClick={drawings.redo} title="Redo (Ctrl Y)" aria-label="Redo"><Redo2 /></button>
        <hr />
        <button type="button" aria-pressed={prefs.magnet !== 'off'} className={prefs.magnet === 'strong' ? 'is-strong' : ''} onClick={() => setPref({ magnet: NEXT_MAGNET[prefs.magnet] })} title={`${MAGNETS[prefs.magnet]}. Snaps to the open, high, low and close.`} aria-label={MAGNETS[prefs.magnet]}><Magnet /></button>
        <button type="button" aria-pressed={prefs.keepsTool} onClick={() => setPref({ keepsTool: !prefs.keepsTool })} title="Keep drawing with the same tool" aria-label="Keep drawing with the same tool"><PenLine /></button>
        <button type="button" aria-pressed={drawings.isLocked} disabled={drawings.count === 0} onClick={drawings.toggleLocked} title={drawings.isLocked ? 'Unlock all drawings' : 'Lock all drawings'} aria-label={drawings.isLocked ? 'Unlock all drawings' : 'Lock all drawings'}>{drawings.isLocked ? <Lock /> : <LockOpen />}</button>
        <button type="button" aria-pressed={!drawings.isVisible} onClick={drawings.toggleVisible} title={drawings.isVisible ? 'Hide all drawings' : 'Show all drawings'} aria-label={drawings.isVisible ? 'Hide all drawings' : 'Show all drawings'}>{drawings.isVisible ? <Eye /> : <EyeOff />}</button>
        <button
          type="button" disabled={drawings.count === 0} className={isConfirming ? 'is-danger' : ''} title={isConfirming ? 'Tap again to delete every drawing' : 'Delete all drawings'} aria-label={isConfirming ? 'Tap again to delete every drawing' : 'Delete all drawings'}
          onClick={() => { if (isConfirming) drawings.clear(); setIsConfirming(!isConfirming); }}
        >
          <Trash2 />
        </button>
      </div>

      {group && (
        <div className="draw-menu" role="menu" aria-label={group.name}>
          {group.sections.map(section => (
            <section key={section.name}>
              <h5>{section.name}</h5>
              {section.name === 'Icons' ? (
                <div className="draw-icons">
                  {ICONS.map(icon => <button key={icon} type="button" role="menuitem" aria-label={`Icon ${icon}`} onClick={() => start('font-icon', group.id, icon)}>{icon}</button>)}
                </div>
              ) : section.tools.map(([kind, name]) => (
                <button key={kind} type="button" role="menuitem" className={tool === kind || prefs.recent[group.id] === kind ? 'is-recent' : ''} onClick={() => start(kind, group.id)}>
                  <ToolIcon kind={kind} /><span>{name}</span>{KEY_OF[kind] && <kbd>{KEY_OF[kind]}</kbd>}
                </button>
              ))}
            </section>
          ))}
        </div>
      )}
    </div>
  );
};

/** Keys for drawing, while no field or other window has the focus. */
export const useDrawingKeys = (drawings: Drawings, isPaused: boolean) => {
  const latest = useRef(drawings);
  latest.current = drawings;
  useEffect(() => {
    if (isPaused) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes((e.target as HTMLElement).tagName) || document.querySelector('.replay-dialog')) return;
      const isCommand = e.ctrlKey || e.metaKey;
      const tool = e.altKey && !isCommand ? TOOL_KEYS[e.code]?.tool : undefined;
      if (tool) latest.current.setTool(tool);
      else if (isCommand && !e.altKey && e.key.toLowerCase() === 'z') (e.shiftKey ? latest.current.redo : latest.current.undo)();
      else if (isCommand && !e.altKey && e.key.toLowerCase() === 'y') latest.current.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isPaused]);
};

const TextEditor: React.FC<{ drawings: Drawings }> = ({ drawings: { editing, finishText } }) => {
  const [text, setText] = useState(editing?.text ?? '');
  const field = useRef<HTMLTextAreaElement>(null);
  const isDone = useRef(false);
  useEffect(() => {
    // After the press that placed the text has ended, as that one takes the focus
    const timer = setTimeout(() => { field.current?.focus(); field.current?.select(); }, 30);
    return () => clearTimeout(timer);
  }, []);
  if (!editing) return null;
  const finish = (value: string | null) => { if (!isDone.current) { isDone.current = true; finishText(value); } };
  const style = editing.cell ? { left: editing.x, top: editing.y, width: Math.max(80, editing.cell.width), height: editing.cell.height } : { left: `clamp(8px, ${editing.x}px, calc(100% - 260px))`, top: `min(${editing.y}px, calc(100% - 110px))` };
  return (
    <textarea
      ref={field} className={`draw-text ${editing.cell ? 'is-cell' : ''}`} style={style} aria-label="Text" placeholder="Type your text" value={text} rows={3}
      onChange={e => setText(e.target.value)} onBlur={() => finish(text)}
      onKeyDown={e => {
        e.stopPropagation();
        if (e.key === 'Escape') finish(null);
        if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); finish(text); }
      }}
    />
  );
};

const LINE_KINDS = ['trend-line', 'ray', 'info-line', 'extended-line', 'trend-angle', 'arrow'];
const TEXT_KINDS = ['text', 'note', 'price-note', 'pin', 'callout', 'comment', 'signpost'];
const FILL_ONLY = ['long-position', 'short-position', 'font-icon', 'table'];
const LINE_STYLES = { solid: 'Solid', dashed: 'Dashed', dotted: 'Dotted' };

/** What can be done with the selected drawing, floating over the chart. */
const SelectedBar: React.FC<{ drawings: Drawings; onOpenSettings: () => void; onTrade?: (trade: DrawnTrade) => void; onRecord?: (trade: DrawnTrade) => void; alerts?: ChartAlerts }> = ({ drawings, onOpenSettings, onTrade, onRecord, alerts }) => {
  const { selected, change } = drawings;
  if (selected.length === 0) return null;
  const [d] = selected;
  const ids = selected.map(s => s.id);
  const setStyle = (style: Partial<DrawingStyle>) => selected.forEach(s => change({ ...s, style: { ...s.style, ...style } }));
  const isLocked = selected.every(s => s.locked);
  const trade = selected.length === 1 ? tradeOf(d) : null;
  const hasAlert = alerts !== undefined && selected.length === 1 && alerts.canAlert(d);
  const isAlertOn = hasAlert && alerts.isOnFor(d);
  return (
    <div className="draw-selected" role="toolbar" aria-label="Selected drawing">
      {trade && onRecord && <button type="button" className={`is-record ${trade.direction === 'long' ? 'is-buy' : 'is-sell'}`} onClick={() => onRecord(trade)} title="Save this as a live trade in your journal"><Check /> Save {trade.direction === 'long' ? 'buy' : 'sell'}</button>}
      {trade && onTrade && <button type="button" className={onRecord ? 'is-form' : 'is-trade'} onClick={() => onTrade(trade)} title="Fill in the trade form with these prices"><ArrowRightCircle /> {onRecord ? <><span className="sm:hidden">Form</span><span className="hidden sm:inline">Fill in form</span></> : 'Use for trade'}</button>}
      {trade && (
        <button type="button" aria-pressed={trade.target !== null} disabled={isLocked} onClick={() => change(withTarget(d, trade.target === null))} title={trade.target === null ? 'Add a take profit' : 'Remove the take profit. You can also right-click it, or hold it on a phone.'} aria-label="Take profit"><Target /></button>
      )}
      {hasAlert && (
        <button type="button" className="is-alert" aria-pressed={isAlertOn} onClick={() => alerts.toggleFor(d)} title={isAlertOn ? 'Remove the alert' : 'Alert me when price touches this'} aria-label={isAlertOn ? 'Remove the alert' : 'Alert me when price touches this'}>
          {isAlertOn ? <BellRing /> : <BellPlus />}
        </button>
      )}
      {!FILL_ONLY.includes(d.kind) && (
        <>
          <ColorField label="Colour" value={d.style.color} onChange={color => setStyle({ color, ...(d.style.textColor === d.style.color ? { textColor: color } : {}), ...(d.style.backgroundColor === d.style.color ? { backgroundColor: color } : {}) })} />
          {!TEXT_KINDS.includes(d.kind) && (
            <button type="button" onClick={() => setStyle({ width: d.style.width >= 4 ? 1 : d.style.width + 1 })} disabled={d.kind === 'highlighter'} title="Thickness" aria-label={`Thickness ${d.style.width}`}><span className="tabular-nums">{d.style.width}px</span></button>
          )}
        </>
      )}
      {TEXT_KINDS.includes(d.kind) && selected.length === 1 && <button type="button" onClick={() => drawings.startText(d)} title="Edit text" aria-label="Edit text"><Type /></button>}
      {selected.length === 1 && <button type="button" onClick={onOpenSettings} title="Settings" aria-label="Drawing settings"><Settings2 /></button>}
      {selected.length === 1 && <button type="button" onClick={() => drawings.clone(d)} title="Copy" aria-label="Copy this drawing"><Copy /></button>}
      <button type="button" aria-pressed={isLocked} onClick={() => selected.forEach(s => change({ ...s, locked: !isLocked }))} title={isLocked ? 'Unlock' : 'Lock'} aria-label={isLocked ? 'Unlock this drawing' : 'Lock this drawing'}>{isLocked ? <Lock /> : <LockOpen />}</button>
      <button type="button" onClick={() => drawings.remove(ids)} title="Delete (Del)" aria-label="Delete this drawing"><Trash2 /></button>
    </div>
  );
};

type StyleKey = keyof DrawingStyle;
const COLORS: [StyleKey, string][] = [
  ['color', 'Line'], ['textColor', 'Text'], ['backgroundColor', 'Fill'], ['borderColor', 'Border'], ['targetColor', 'Profit area'], ['stopColor', 'Loss area'],
  ['sectorColor1', 'Fill, first colour'], ['sectorColor2', 'Fill, second colour'], ['priceLabelBackgroundColor', 'Price label'], ['priceLabelTextColor', 'Price label text'],
  ['sourceBackColor', 'Start label'], ['targetBackColor', 'End label'], ['customTextColor', 'Own text'],
];
const NUMBERS: [StyleKey, string, { min?: number; max?: number; step?: number; isWhole?: boolean }][] = [
  ['width', 'Thickness', { min: 1, max: 40, isWhole: true }], ['fontSize', 'Text size', { min: 8, max: 96, isWhole: true }], ['transparency', 'Fill transparency, %', { min: 0, max: 100, isWhole: true }],
  ['accountSize', 'Account size', { min: 1 }], ['riskPercent', 'Risk, % of account', { min: 0.01, max: 100, step: 0.25 }], ['lotSize', 'Lot size', { min: 0.0001 }],
  ['upperDeviation', 'Upper deviation', { min: -50, max: 50, step: 0.5 }], ['lowerDeviation', 'Lower deviation', { min: -50, max: 50, step: 0.5 }], ['variance', 'Randomness, %', { min: 0, max: 100, isWhole: true }],
];
const SWITCHES: [StyleKey, string][] = [
  ['fillBackground', 'Fill'], ['extendLeft', 'Extend left'], ['extendRight', 'Extend right'], ['showMiddlePoint', 'Middle point'], ['showPriceLabels', 'Price on the scale'], ['showTime', 'Time on the scale'],
  ['showStats', 'Statistics'], ['showPriceRange', 'Price change'], ['showPercentPriceRange', 'Change in percent'], ['showPipsPriceRange', 'Change in ticks'], ['showBarsRange', 'Number of candles'],
  ['showDateTimeRange', 'Time between'], ['showDistance', 'Distance'], ['showAngle', 'Angle'], ['reverse', 'Reverse'], ['fibLevelsAsPercents', 'Levels as percents'], ['showPrices', 'Prices'], ['showCoeffs', 'Level numbers'],
  ['showLabels', 'Labels'], ['showPearsons', 'Pearson’s R'], ['bold', 'Bold'], ['italic', 'Italic'], ['drawBorder', 'Border'], ['wordWrap', 'Wrap long text'], ['showWave', 'Wave lines'], ['mirrored', 'Mirrored'], ['flipped', 'Flipped'],
];
/** Settings that a tool has although its first look leaves them out */
const EXTRA: Partial<Record<DrawingKind, StyleKey[]>> = {
  ...Object.fromEntries(LINE_KINDS.map(kind => [kind, ['extendLeft', 'extendRight', 'showMiddlePoint', 'showPriceLabels', 'showStats', 'showPriceRange', 'showPercentPriceRange', 'showBarsRange', 'showDateTimeRange', 'showAngle', 'bold']])),
  'fib-retracement': ['extendLeft', 'extendRight', 'reverse', 'fibLevelsAsPercents', 'showPrices', 'showCoeffs'],
  'trend-based-fib-extension': ['extendLeft', 'extendRight', 'reverse', 'fibLevelsAsPercents', 'showPrices', 'showCoeffs'],
  rectangle: ['extendLeft', 'extendRight'], 'parallel-channel': ['extendLeft', 'extendRight'],
  'elliott-impulse': ['showWave'], 'elliott-correction': ['showWave'], 'elliott-triangle': ['showWave'], 'bar-pattern': ['mirrored', 'flipped'],
};

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex items-center gap-3 min-h-11 py-1"><span className="mr-auto text-[13px] text-zinc-300">{label}</span>{children}</div>
);
const Heading: React.FC<{ children: React.ReactNode }> = ({ children }) => <h4 className="pt-4 pb-1 text-xs font-semibold text-zinc-500">{children}</h4>;

/** All settings of one drawing. */
const DrawingSettings: React.FC<{ drawing: Drawing; digits: number; drawings: Drawings; onClose: () => void }> = ({ drawing: d, digits, drawings, onClose }) => {
  const { style } = d;
  const [isKept, setIsKept] = useState(false);
  const step = 1 / 10 ** digits;
  const set = (change: Partial<DrawingStyle>) => { setIsKept(false); drawings.change({ ...d, style: { ...style, ...change } }); };
  const has = (key: StyleKey) => style[key] !== undefined || Boolean(EXTRA[d.kind]?.includes(key));
  const trade = tradeOf(d);
  const colors = COLORS.filter(([key]) => typeof style[key] === 'string' && !(key === 'color' && FILL_ONLY.includes(d.kind) && d.kind !== 'table'));
  const numbers = NUMBERS.filter(([key]) => typeof style[key] === 'number' && !(key === 'width' && TEXT_KINDS.includes(d.kind)));
  const switches = SWITCHES.filter(([key]) => has(key) && (!['showPriceRange', 'showPercentPriceRange', 'showPipsPriceRange', 'showBarsRange', 'showDateTimeRange', 'showDistance', 'showAngle'].includes(key) || !LINE_KINDS.includes(d.kind) || style.showStats));
  const setPoint = (index: number, price: number) => drawings.change({ ...d, points: d.points.map((p, i) => (i === index ? { ...p, price } : p)) } as Drawing);
  const setLevel = (index: number, change: Partial<LevelDef>) => set({ levels: style.levels!.map((l, i) => (i === index ? { ...l, ...change } : l)) });
  const setEntry = (entry: number) => drawings.change({ ...d, points: d.points.map(p => ({ ...p, price: entry })) } as unknown as Drawing);
  const isFreehand = d.kind === 'brush' || d.kind === 'highlighter';
  const FIELD = 'look-select';
  return (
    <ReplayDialog title={toolName(d) ?? 'Drawing'} onClose={onClose} className="sm:max-w-md">
      <div className="flex-1 overflow-y-auto overscroll-contain px-5 py-3">
        {TEXT_KINDS.includes(d.kind) && (
          <textarea aria-label="Text" rows={3} value={d.text ?? ''} onChange={e => drawings.change({ ...d, text: e.target.value })} className="draw-field" />
        )}
        {presetOf(d)?.text !== undefined && (
          <Row label="Text"><input aria-label="Text" value={d.text ?? ''} onChange={e => drawings.change({ ...d, text: e.target.value })} className="look-select draw-wide" /></Row>
        )}
        {(LINE_KINDS.includes(d.kind) || style.text !== undefined) && (
          <Row label="Text on the line"><input aria-label="Text on the line" value={style.text ?? ''} onChange={e => set({ text: e.target.value })} className="look-select draw-wide" /></Row>
        )}

        {trade && (
          <>
            <Heading>Prices</Heading>
            <Row label="Entry"><NumberField label="Entry" className={FIELD} value={Number(trade.entry.toFixed(digits))} min={step} step={step} isWhole={false} onChange={setEntry} /></Row>
            <Row label="Take profit">
              {trade.target !== null && <NumberField label="Take profit" className={FIELD} value={Number(trade.target.toFixed(digits))} min={step} step={step} isWhole={false} onChange={price => { const level = (price - trade.entry) * (trade.direction === 'long' ? 1 : -1); if (level > 0) set({ profitLevel: level }); }} />}
              <Toggle label="Use a take profit" checked={trade.target !== null} onChange={isOn => { setIsKept(false); drawings.change(withTarget(d, isOn)); }} />
            </Row>
            <Row label="Stop"><NumberField label="Stop" className={FIELD} value={Number(trade.stop.toFixed(digits))} min={step} step={step} isWhole={false} onChange={price => { const level = (trade.entry - price) * (trade.direction === 'long' ? 1 : -1); if (level > 0) set({ stopLevel: level }); }} /></Row>
          </>
        )}

        <Heading>Style</Heading>
        {colors.map(([key, label]) => <Row key={key} label={d.kind === 'table' && key === 'color' ? 'Border' : TEXT_KINDS.includes(d.kind) && key === 'color' ? 'Main colour' : label}><ColorField label={`${label} colour`} value={style[key] as string} onChange={value => set({ [key]: value })} /></Row>)}
        {!FILL_ONLY.includes(d.kind) && !TEXT_KINDS.includes(d.kind) && !isFreehand && (
          <Row label="Line type">
            <select aria-label="Line type" value={style.lineStyle} onChange={e => set({ lineStyle: e.target.value as DrawingStyle['lineStyle'] })} className={FIELD}>
              {Object.entries(LINE_STYLES).map(([id, name]) => <option key={id} value={id}>{name}</option>)}
            </select>
          </Row>
        )}
        {numbers.map(([key, label, limits]) => <Row key={key} label={label}><NumberField label={label} className={FIELD} value={style[key] as number} min={limits.min} max={limits.max} step={limits.step} isWhole={Boolean(limits.isWhole)} onChange={value => set({ [key]: value })} /></Row>)}
        {switches.map(([key, label]) => {
          const usual = key === 'showPrices' || key === 'showCoeffs' || key === 'showWave' || (key === 'extendRight' && (d.kind === 'ray' || d.kind === 'extended-line')) || (key === 'extendLeft' && d.kind === 'extended-line');
          return <Row key={key} label={label}><Toggle label={label} checked={(style[key] as boolean | undefined) ?? usual} onChange={value => set({ [key]: value })} /></Row>;
        })}

        {style.levels && (
          <>
            <Heading>Levels</Heading>
            {style.levels.map((level, i) => (
              <div key={i} className="flex items-center gap-3 min-h-11 py-1">
                <Toggle label={`Show level ${level.coeff}`} checked={level.visible} onChange={visible => setLevel(i, { visible })} />
                <NumberField label={`Level ${i + 1}`} className={`${FIELD} mr-auto`} value={level.coeff} isWhole={false} onChange={coeff => setLevel(i, { coeff })} />
                <ColorField label={`Colour of level ${level.coeff}`} value={level.color ?? style.color} onChange={color => setLevel(i, { color })} />
              </div>
            ))}
          </>
        )}

        {!trade && !isFreehand && d.points.length <= 7 && d.kind !== 'vertical-line' && (
          <>
            <Heading>Position</Heading>
            {d.points.map((p, i) => <Row key={i} label={d.points.length === 1 ? 'Price' : `Price of point ${i + 1}`}><NumberField label={`Price of point ${i + 1}`} className={FIELD} value={Number(p.price.toFixed(digits))} step={step} isWhole={false} onChange={price => setPoint(i, price)} /></Row>)}
          </>
        )}
        <div className="flex gap-2 pt-4">
          <button type="button" onClick={() => drawings.toFront(d.id)} className="replay-button flex-1"><ArrowUpToLine className="w-4 h-4" /> To front</button>
          <button type="button" onClick={() => drawings.toBack(d.id)} className="replay-button flex-1"><ArrowDownToLine className="w-4 h-4" /> To back</button>
        </div>
      </div>
      <div className="flex gap-2 p-4 border-t border-zinc-800">
        <button type="button" onClick={() => drawings.resetStyle(d)} className="replay-button">Reset</button>
        <button type="button" onClick={() => { drawings.keepStyle(d); setIsKept(true); }} disabled={isKept} className="replay-button">{isKept ? 'Kept for new ones' : 'Use for new ones'}</button>
        <button type="button" onClick={onClose} className="replay-button is-strong ml-auto">Done</button>
      </div>
    </ReplayDialog>
  );
};

/** What lies over the chart for drawing: the selected drawing's buttons, its settings and the text field. */
export const DrawingLayer: React.FC<{ drawings: Drawings; digits: number; onTrade?: (trade: DrawnTrade) => void; onRecord?: (trade: DrawnTrade) => void; alerts?: ChartAlerts }> = ({ drawings, digits, onTrade, onRecord, alerts }) => {
  const [settingsId, setSettingsId] = useState<string | null>(null);
  const { tool, selected, editing } = drawings;
  const edited = selected.length === 1 && selected[0].id === settingsId ? selected[0] : null;
  return (
    <>
      {tool && !editing && (
        <p className="draw-hint" role="status">
          {tool === 'eraser' ? 'Eraser: tap a drawing to delete it' : `${TOOL_NAMES[tool]}: ${tool === 'brush' || tool === 'highlighter' ? 'press and draw' : ['path', 'polyline', 'ghost-feed'].includes(tool) ? 'tap each point, double-tap to finish' : findPreset(tool)?.stamp ? 'drag over where it is, then move its points' : 'tap the chart to place it'}`}
          <button type="button" onClick={() => drawings.setTool(null)} aria-label="Stop drawing"><X className="w-3.5 h-3.5" /></button>
        </p>
      )}
      {!tool && !editing && <SelectedBar drawings={drawings} onOpenSettings={() => setSettingsId(selected[0].id)} onTrade={onTrade} onRecord={onRecord} alerts={alerts} />}
      {editing && <TextEditor key={`${editing.id}-${editing.cell?.ref.join() ?? ''}`} drawings={drawings} />}
      {edited && <DrawingSettings drawing={edited} digits={digits} drawings={drawings} onClose={() => setSettingsId(null)} />}
    </>
  );
};

/** Shows or hides the bar with drawing tools. */
export const DrawButton: React.FC<{ drawings: Drawings }> = ({ drawings: { prefs, setPref, setTool } }) => (
  <button type="button" aria-pressed={prefs.isBarShown} onClick={() => { if (prefs.isBarShown) setTool(null); setPref({ isBarShown: !prefs.isBarShown }); }} className="replay-button is-tool" aria-label="Drawing tools" title={prefs.isBarShown ? 'Hide the drawing tools' : 'Show the drawing tools'}>
    <Shapes className="w-4 h-4" /><span className="hidden sm:inline">Draw</span>
  </button>
);
