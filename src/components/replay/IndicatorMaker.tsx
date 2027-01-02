import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, ChevronLeft, Eye, EyeOff, Layers, Plus, Trash2, Wand2, X } from 'lucide-react';
import { describeToRecipe } from '../../replay/describe';
import { DRAWN_ACTIONS, drawnKinds, isDrawn } from '../../replay/drawn';
import { ModalPortal } from '../ModalPortal';
import { Candle } from '../../replay/engine';
import { ActiveIndicator } from '../../replay/indicators';
import { TIMEFRAMES } from '../../replay/markets';
import { isHappening as isFoundEvent, MENU_SHAPES } from '../../replay/found';
import {
  addMix, addPart, EXTRAS, eventsOf, isExtra, isHiddenLine, isSayingRef, isSignal, linesOf, keepRules, clashingParts, copyRecipe, DOWN, emptyRecipe, isHiddenInput, isOnPrice, isPattern, Mix, MIXES, MixKind, needsRight, outputsOf, Part, PART_INDICATORS, partEntry,
  partName, partOf, PRICES, Recipe, RecipeDrawing, Ref, refName, refsOf, removePiece, Rule, Side, TEMPLATES, Test, TESTS, UP, drawnRefs,
} from '../../replay/recipe';
import { codePartOf, recipeOfCode } from '../../code/recipeOf';
import { sourceOf } from '../../code/calculate';
import { envOf } from '../../code/run';
import { CodeForm, ReadCode, Way, WaySwitch } from '../code/CodeForm';
import { CodeReport, foundIn } from '../code/CodeReport';
import { IndicatorPicker } from './IndicatorPicker';
import { ColorField, InputField, NumberField, Toggle } from './IndicatorSettings';
import { ReplayChart } from './ReplayChart';

const EXAMPLES = ['12 and 21 EMA bands', '4h 50 EMA and daily 200 EMA', 'Buy and sell when the 9 EMA crosses the 21 EMA', 'Bollinger Bands, buy when RSI crosses above 30'];
const PREVIEW_KEY = 'preview';
const NONE: never[] = [];
const ignore = () => {};

interface IndicatorMakerProps {
  /** The indicator to change, or null to make a new one */
  initial: Recipe | null;
  active: ActiveIndicator[];
  /** The drawings on its chart, which signals can use */
  drawings?: unknown[];
  candles: Candle[];
  digits: number;
  seconds: number;
  pair: string;
  isLight: boolean;
  winColor: string;
  lossColor: string;
  onSave: (recipe: Recipe) => void;
  onClose: () => void;
}

/** Makes an indicator out of others, with the result drawn on the replay's own candles while it is being changed. */
export const IndicatorMaker: React.FC<IndicatorMakerProps> = ({ initial, active, drawings, candles, digits, seconds, pair, isLight, winColor, lossColor, onSave, onClose }) => {
  const [recipe, setRecipe] = useState<Recipe | null>(initial);
  const [sentence, setSentence] = useState('');
  const [skipped, setSkipped] = useState<string[]>([]);
  const [isAdding, setIsAdding] = useState(false);
  const [openKey, setOpenKey] = useState<string | null>(null);
  const [isLeaving, setIsLeaving] = useState(false);
  const [drawing, setDrawing] = useState<RecipeDrawing | null>(null);
  const [hasFailed, setHasFailed] = useState(false);
  const [way, setWay] = useState<Way>('words');
  /** The code of an indicator that is already there is open */
  const [isCoding, setIsCoding] = useState(false);
  const [found, setFound] = useState<{ text: string; candles: number; inputs: unknown } | null>(null);

  const isChanged = recipe !== null && recipe !== initial && (recipe.parts.length + recipe.mixes.length > 0 || drawnRefs(recipe).length > 0);
  const leave = useCallback(() => { if (isChanged) setIsLeaving(true); else onClose(); }, [isChanged, onClose]);
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => { if (e.key === 'Escape' && !isAdding) leave(); };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leave, isAdding]);

  const start = (next: Recipe, unread: string[] = []) => { setRecipe(next); setSkipped(unread); setIsLeaving(false); };
  const describe = (text: string) => {
    const { recipe: made, skipped: unread } = describeToRecipe(text);
    if (made.parts.length === 0) { setSkipped(unread.length > 0 ? unread : [text]); return; }
    start(made, unread);
  };
  const codePart = recipe ? codePartOf(recipe) : undefined;
  const readCode = ({ source, result, candles: on }: ReadCode) => {
    const made = recipeOfCode(source, result, on, recipe);
    start(made);
    setFound({ text: foundIn(result), candles: on.length, inputs: codePartOf(made)!.inputs });
    setIsCoding(false);
  };
  const codeForm = (
    <CodeForm
      initial={codePart && sourceOf(codePart.code, codePart.inputs)} load={async () => candles} onRead={readCode}
      env={envOf({ tickerid: pair, mintick: 1 / 10 ** digits }, seconds)}
    />
  );
  const onChart = active.filter(i => outputsOf(i.id).length > 0);
  const combine = () => start(onChart.reduce((made, { id, inputs }) => addPart(made, id, { inputs }), emptyRecipe('My mix')));

  const preview = useMemo((): ActiveIndicator[] => (recipe ? [{ key: PREVIEW_KEY, id: recipe.id, inputs: {}, plots: {} }] : []), [recipe?.id]);
  const previewRecipes = useMemo(() => (recipe ? [recipe] : []), [recipe]);
  const onFailed = useCallback((_: string, failed: boolean) => setHasFailed(failed), []);

  const isEmpty = !recipe || (recipe.parts.length + recipe.mixes.length === 0 && drawnRefs(recipe).length === 0);
  const name = recipe?.name.trim() ?? '';
  const count = drawing && { buys: drawing.buys.length, sells: drawing.sells.length };
  const noValues = !drawing || !recipe ? [] : recipe.parts.filter(p => !isPattern(p)
    && linesOf(p.indicator).every(o => { const v = drawing.values[`${p.key}:${o.id}`]; return v && !v.some(Number.isFinite); }));

  return (
    <ModalPortal><div className="replay-dialog fixed inset-0 z-[60] flex items-center justify-center bg-black/60 sm:p-4">
      <div role="dialog" aria-modal="true" aria-label="Create an indicator" className="maker">
        <header className="maker-header">
          {recipe && !initial && <button type="button" onClick={() => { setRecipe(null); setDrawing(null); setSkipped([]); setIsCoding(false); setFound(null); }} className="replay-icon" aria-label="Start again" title="Start again"><ChevronLeft className="w-4 h-4" /></button>}
          {recipe
            ? <input type="text" value={recipe.name} maxLength={40} onChange={e => setRecipe({ ...recipe, name: e.target.value })} placeholder="Name your indicator" aria-label="Name of your indicator" className="maker-name" />
            : <h3 className="mr-auto pl-2 text-[15px] font-semibold text-zinc-100">Create an indicator</h3>}
          {recipe && <button type="button" disabled={isEmpty || name === ''} onClick={() => onSave({ ...recipe, name })} className="replay-button is-strong">Save</button>}
          <button type="button" onClick={leave} aria-label="Close" className="replay-icon"><X className="w-4 h-4" /></button>
        </header>
        {isLeaving && (
          <div role="alert" className="maker-alert">
            <span className="mr-auto">Close without saving your changes?</span>
            <button type="button" onClick={onClose} className="replay-button is-danger">Discard</button>
            <button type="button" onClick={() => setIsLeaving(false)} className="replay-button">Keep editing</button>
          </div>
        )}

        {recipe && isCoding ? (
          <div className="maker-start">
            <button type="button" onClick={() => setIsCoding(false)} className="maker-link"><ChevronLeft className="w-3.5 h-3.5" /> Back without changes</button>
            {codeForm}
          </div>
        ) : !recipe ? (
          <div className="maker-start">
            <WaySwitch way={way} onChange={setWay} />
            {way === 'code' ? codeForm : <>
            <form className="mt-5" onSubmit={e => { e.preventDefault(); if (sentence.trim()) describe(sentence); }}>
              <label htmlFor="maker-sentence" className="block text-lg font-semibold text-zinc-100">Say what you want to see</label>
              <div className="maker-ask">
                <textarea
                  id="maker-sentence" rows={2} value={sentence} placeholder="12 and 21 EMA bands, buy when RSI crosses above 30"
                  onChange={e => { setSentence(e.target.value); setSkipped([]); }}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); e.currentTarget.form!.requestSubmit(); } }}
                />
                <button type="submit" disabled={!sentence.trim()} className="replay-button is-strong"><Wand2 className="w-4 h-4" /> Build it</button>
              </div>
              {skipped.length > 0 && <p role="alert" className="mt-2 text-[13px] text-amber-400">I couldn’t find an indicator in that. Name one, such as EMA, RSI, MACD or Bollinger Bands.</p>}
              <div className="flex flex-wrap gap-2 mt-3">
                {EXAMPLES.map(text => <button key={text} type="button" onClick={() => { setSentence(text); describe(text); }} className="replay-chip is-small">{text}</button>)}
              </div>
            </form>

            <h4 className="mt-8 mb-3 text-[13px] font-semibold text-zinc-400">Or start from one of these</h4>
            <div className="maker-templates">
              {TEMPLATES.map(({ recipe: template, about }) => (
                <button key={template.id} type="button" onClick={() => start(copyRecipe(template, template.name === 'Michael’s bands' ? 'My bands' : template.name))} className="maker-template">
                  <Sketch recipe={template} />
                  <span className="block mt-3 text-sm font-semibold text-zinc-100">{template.name}</span>
                  <span className="block mt-1 text-xs leading-relaxed text-zinc-400">{about}</span>
                </button>
              ))}
              {onChart.length > 1 && (
                <button type="button" onClick={combine} className="maker-template">
                  <Layers className="w-6 h-6 text-zinc-400" />
                  <span className="block mt-3 text-sm font-semibold text-zinc-100">Combine what’s on my chart</span>
                  <span className="block mt-1 text-xs leading-relaxed text-zinc-400">Turns your {onChart.length} indicators into one.</span>
                </button>
              )}
              <button type="button" onClick={() => { start(emptyRecipe('My indicator')); setIsAdding(true); }} className="maker-template">
                <Plus className="w-6 h-6 text-zinc-400" />
                <span className="block mt-3 text-sm font-semibold text-zinc-100">Start empty</span>
                <span className="block mt-1 text-xs leading-relaxed text-zinc-400">Pick from {PART_INDICATORS.length} indicators and candle patterns.</span>
              </button>
            </div>
            </>}
          </div>
        ) : (
          <div className="maker-body">
            <section className="maker-preview" aria-label="Preview">
              <div className="maker-canvas">
                <ReplayChart
                  viewKey={`maker-${recipe.id}`} candles={candles} digits={digits} seconds={seconds} pair={pair} levels={NONE} markers={NONE} indicators={preview} recipes={previewRecipes} drawings={drawings}
                  isLight={isLight} winColor={winColor} lossColor={lossColor} onMoveLevel={ignore} onIndicatorFailed={onFailed} onRecipeDrawn={setDrawing}
                />
              </div>
              <p className="maker-status" role="status">
                {hasFailed ? <span className="text-rose-400">This can’t be drawn with these settings.</span>
                  : isEmpty ? 'Add an indicator to see it here.'
                    : recipe.signals.buy.length + recipe.signals.sell.length > 0 && count
                      ? <>On these {candles.length} candles: <b className="text-emerald-400">{count.buys} buy</b> and <b className="text-rose-400">{count.sells} sell</b> signals. They never move once a candle has closed.</>
                      : `Drawn on the ${candles.length} ${pair} candles of your replay.`}
              </p>
            </section>

            <div className="maker-steps">
              {codePart && <CodeReport code={codePart.code} found={found?.inputs === codePart.inputs ? found : null} onEdit={() => setIsCoding(true)} />}
              {skipped.length > 0 && (
                <p role="alert" className="maker-note">
                  <span>I didn’t understand {skipped.map(s => `“${s}”`).join(', ')}. The rest is below, and you can add what’s missing by hand.</span>
                  <button type="button" onClick={() => setSkipped([])} aria-label="Hide this"><X className="w-3.5 h-3.5" /></button>
                </p>
              )}
              {noValues.length > 0 && !hasFailed && (
                <p className="maker-note"><span>{noValues.map(partName).join(', ')} {noValues.length > 1 ? 'need' : 'needs'} more candles than your replay has shown so far. A shorter length or timeframe will show sooner.</span></p>
              )}
              <Lines recipe={recipe} seconds={seconds} drawing={drawing} openKey={openKey} setOpenKey={setOpenKey} onChange={setRecipe} onAdd={() => setIsAdding(true)} />
              <Bands recipe={recipe} onChange={setRecipe} />
              <Signals recipe={recipe} onChange={setRecipe} drawn={drawnMenu(drawings)} />
            </div>
          </div>
        )}
      </div>
      {isAdding && recipe && (
        <IndicatorPicker
          title="Add to your indicator" indicators={PART_INDICATORS} onClose={() => setIsAdding(false)}
          active={recipe.parts.map(p => ({ key: p.key, id: p.indicator, inputs: {}, plots: {} }))}
          onAdd={id => setRecipe(current => current && addPart(current, id))}
        />
      )}
    </div></ModalPortal>
  );
};

/** A small drawing of what a template looks like, made from its bands and signals. */
const Sketch: React.FC<{ recipe: Recipe }> = ({ recipe }) => {
  const hasSignals = recipe.signals.buy.length > 0;
  const ribbons = recipe.bands.filter(b => b.up !== b.down);
  const [first, second] = ['M0 30 C20 34 28 40 44 34', 'M0 24 C18 26 30 38 44 34'];
  return (
    <svg viewBox="0 0 120 48" className="maker-sketch" aria-hidden="true">
      {ribbons.length > 0 ? ribbons.map((b, i) => (
        <g key={i} transform={`translate(0 ${i * 6 - (ribbons.length - 1) * 3}) `} opacity={1 - i * 0.28}>
          <path d={`${first} L44 34 C30 38 18 26 0 24 Z`} fill={b.down} opacity="0.35" />
          <path d="M44 34 C64 24 84 8 120 6 L120 14 C88 16 68 32 44 34 Z" fill={b.up} opacity="0.35" />
          <path d={`${first} M0 24 ${second.slice(6)}`} fill="none" stroke={b.down} strokeWidth="1.6" />
          <path d="M44 34 C64 24 84 8 120 6 M44 34 C68 32 88 16 120 14" fill="none" stroke={b.up} strokeWidth="1.6" />
        </g>
      )) : (
        <>
          {recipe.bands.length > 0 && <path d="M0 10 C30 4 60 16 120 6 L120 38 C70 46 40 34 0 42 Z" fill={recipe.bands[0].up} opacity="0.14" />}
          <path d="M0 34 C14 36 20 40 28 38 S48 14 60 12 S80 30 92 28 S110 12 120 10" fill="none" stroke="#3b82f6" strokeWidth="1.8" />
          <path d="M0 28 C30 30 50 26 70 22 S104 20 120 18" fill="none" stroke="#f59e0b" strokeWidth="1.8" />
        </>
      )}
      {hasSignals && <><path d="M28 47 l-4 0 l4 -6 l4 6 Z" fill={UP} /><path d="M66 1 l-4 0 l4 6 l4 -6 Z" fill={DOWN} /></>}
    </svg>
  );
};

interface StepProps { recipe: Recipe; onChange: (recipe: Recipe) => void }

const Step: React.FC<{ title: string; hint?: string; children: React.ReactNode }> = ({ title, hint, children }) => (
  <section className="maker-step">
    <h4 className="text-sm font-semibold text-zinc-100">{title}</h4>
    {hint && <p className="mt-0.5 text-xs text-zinc-500">{hint}</p>}
    <div className="mt-3 space-y-2">{children}</div>
  </section>
);

const RefSelect: React.FC<{ recipe: Recipe; refs: Ref[]; value: Ref; label: string; onChange: (ref: Ref) => void; numberOption?: string; shapes?: Ref[] }> = ({ recipe, refs, value, label, onChange, numberOption, shapes }) => (
  <select aria-label={label} value={value} onChange={e => onChange(e.target.value)} className="maker-select">
    {numberOption !== undefined && <option value="number">{numberOption}</option>}
    {refs.map(ref => <option key={ref} value={ref}>{refName(recipe, ref)}</option>)}
    {shapes && <optgroup label="Found in the candles">{shapes.filter(ref => !refs.includes(ref)).map(ref => <option key={ref} value={ref}>{refName(recipe, ref)}</option>)}</optgroup>}
  </select>
);

const lineRefs = (recipe: Recipe) => refsOf(recipe).filter(ref => !isSignal(recipe, ref));

const Lines: React.FC<StepProps & { seconds: number; drawing: RecipeDrawing | null; openKey: string | null; setOpenKey: (key: string | null) => void; onAdd: () => void }> = ({
  recipe, seconds, drawing, openKey, setOpenKey, onChange, onAdd,
}) => {
  const setPart = (part: Part) => onChange({ ...recipe, parts: recipe.parts.map(p => (p.key === part.key ? part : p)) });
  const setMix = (mix: Mix) => onChange({ ...recipe, mixes: recipe.mixes.map(m => (m.key === mix.key ? mix : m)) });
  const clash = drawing ? clashingParts(recipe, drawing.values) : [];
  const timeframes = TIMEFRAMES.filter(t => t.seconds > seconds);
  const drawable = lineRefs(recipe).filter(r => !(r in PRICES));

  return (
    <Step title="What it’s made of" hint={recipe.parts.length === 0 ? 'Add one or more indicators or candle patterns.' : undefined}>
      {recipe.parts.map(part => {
        const entry = partEntry(part);
        const outputs = linesOf(part.indicator);
        const isOpen = openKey === part.key;
        const values: Record<string, unknown> = { ...entry.defaultInputs, ...part.inputs };
        const inputs = entry.inputConfig.filter(i => !isHiddenInput(i.id) && i.type !== 'timeframe' && i.type !== 'color' && i.display !== 'none');
        // The one number that people change most sits outside, so it needs no opening
        const main = inputs.find(i => i.type === 'int');
        const setStyle = (id: string, change: object) => setPart({ ...part, styles: { ...part.styles, [id]: { ...part.styles[id], ...change } } });
        // A line in a two-colour band is drawn in the band’s colours
        const isBanded = outputs.length === 1 && recipe.bands.find(b => b.up !== b.down && [b.left, b.right].includes(`${part.key}:${outputs[0].id}`));
        const isAllHidden = outputs.every(o => isHiddenLine(part, o));
        return (
          <article key={part.key} className="maker-card">
            <div className="flex items-center gap-2">
              {isPattern(part)
                ? <span className="w-9 text-center text-zinc-500">★</span>
                : isBanded
                  ? <span className="maker-swatch" style={{ background: `linear-gradient(135deg, ${isBanded.up} 50%, ${isBanded.down} 50%)` }} title="Takes the colours of its band" />
                  : <ColorField label={`${partName(part)} colour`} value={part.styles[outputs[0].id]?.color ?? outputs[0].color} onChange={color => setStyle(outputs[0].id, { color })} />}
              <button type="button" onClick={() => setOpenKey(isOpen ? null : part.key)} aria-expanded={isOpen} className="maker-title">
                <span className="truncate" title={entry.name}>{entry.name.length > 24 ? entry.shortName : entry.name}</span><ChevronDown className={`w-3.5 h-3.5 shrink-0 text-zinc-500 transition-transform ${isOpen ? 'rotate-180' : ''}`} />
              </button>
              {main && <NumberField label={`${entry.name} ${main.title || 'length'}`} className="maker-number" value={Number(values[main.id])} min={main.min ?? 1} max={main.max} isWhole onChange={n => setPart({ ...part, inputs: { ...part.inputs, [main.id]: n } })} />}
              {!isPattern(part) && (
                <button type="button" aria-pressed={!isAllHidden} onClick={() => setPart({ ...part, styles: Object.fromEntries(outputs.map(o => [o.id, { ...part.styles[o.id], isHidden: !isAllHidden }])) })} className="maker-icon" aria-label={isAllHidden ? `Show ${partName(part)}` : `Hide ${partName(part)}`} title={isAllHidden ? 'Hidden: only used in rules' : 'Hide the line and keep it for rules'}>
                  {isAllHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                </button>
              )}
              <button type="button" onClick={() => onChange(removePiece(recipe, part.key))} className="maker-icon" aria-label={`Remove ${partName(part)}`}><Trash2 className="w-4 h-4" /></button>
            </div>
            {isOpen && (
              <div className="maker-options">
                {inputs.filter(i => i !== main).map(input => (
                  <div key={input.id} className="maker-option" title={input.tooltip}><span>{input.title || input.id}</span><InputField input={input} values={values} onChange={value => setPart({ ...part, inputs: { ...part.inputs, [input.id]: value } })} /></div>
                ))}
                <div className="maker-option">
                  <span>Work it out on</span>
                  <select aria-label="Timeframe" value={part.timeframe > seconds ? part.timeframe : 0} onChange={e => setPart({ ...part, timeframe: Number(e.target.value) })} className="maker-select is-short">
                    <option value={0}>Chart’s candles</option>
                    {timeframes.map(t => <option key={t.id} value={t.seconds}>{t.label} candles</option>)}
                  </select>
                </div>
                {!isPattern(part) && (
                  <>
                    <div className="maker-option"><span>Smooth over candles <small>(0 is off)</small></span><NumberField label="Smooth over candles" className="maker-number" value={part.smooth} min={0} max={200} isWhole onChange={smooth => setPart({ ...part, smooth })} /></div>
                    <div className="maker-option"><span>Stretch to a 0 to 100 scale</span><Toggle label="Stretch to a 0 to 100 scale" checked={part.isFitted} onChange={isFitted => setPart({ ...part, isFitted })} /></div>
                    {outputs.length > 1 && outputs.map(o => (
                      <div key={o.id} className="maker-option">
                        <span className="mr-auto">{o.title}</span>
                        <ColorField label={`${o.title} colour`} value={part.styles[o.id]?.color ?? o.color} onChange={color => setStyle(o.id, { color })} />
                        <Toggle label={`Show ${o.title}`} checked={!isHiddenLine(part, o)} onChange={isShown => setStyle(o.id, { isHidden: !isShown })} />
                      </div>
                    ))}
                  </>
                )}
              </div>
            )}
          </article>
        );
      })}

      {recipe.mixes.map((mix, i) => {
        // A line can only use the ones above it
        const refs = lineRefs({ ...recipe, mixes: recipe.mixes.slice(0, i) });
        return (
          <article key={mix.key} className="maker-card">
            <div className="flex items-center gap-2">
              <ColorField label="Colour of the new line" value={mix.color} onChange={color => setMix({ ...mix, color })} />
              <select aria-label="How to work out the new line" value={mix.kind} onChange={e => setMix({ ...mix, kind: e.target.value as MixKind })} className="maker-select font-medium">
                {Object.entries(MIXES).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
              </select>
              <button type="button" aria-pressed={!mix.isHidden} onClick={() => setMix({ ...mix, isHidden: !mix.isHidden })} className="maker-icon" aria-label={mix.isHidden ? 'Show this line' : 'Hide this line'}>{mix.isHidden ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}</button>
              <button type="button" onClick={() => onChange(removePiece(recipe, mix.key))} className="maker-icon" aria-label="Remove this line"><Trash2 className="w-4 h-4" /></button>
            </div>
            <div className="maker-pair">
              <RefSelect recipe={recipe} refs={refs} value={mix.left} label="First line" onChange={left => setMix({ ...mix, left })} />
              <span>and</span>
              <RefSelect recipe={recipe} refs={refs} value={mix.right} label="Second line" onChange={right => setMix({ ...mix, right })} />
            </div>
          </article>
        );
      })}

      {clash.length > 0 && (
        <p className="maker-note">
          <span>{clash.map(p => partEntry(p).shortName).join(' and ')} use very different scales, so one looks flat.</span>
          <button type="button" onClick={() => onChange({ ...recipe, parts: recipe.parts.map(p => (clash.includes(p) ? { ...p, isFitted: true } : p)) })} className="underline whitespace-nowrap">Fit them together</button>
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={onAdd} className="replay-button"><Plus className="w-4 h-4" /> Add indicator</button>
        {drawable.length > 0 && <button type="button" onClick={() => onChange(addMix(recipe, drawable[0], drawable[1] ?? 'close'))} className="replay-button"><Plus className="w-4 h-4" /> New line from two others</button>}
      </div>
    </Step>
  );
};

const Bands: React.FC<StepProps> = ({ recipe, onChange }) => {
  const refs = lineRefs(recipe).filter(r => r !== 'volume' && !['open', 'high', 'low'].includes(r));
  const lines = refs.filter(r => r !== 'close');
  if (lines.length === 0) return null;
  const together = (ref: Ref) => refs.filter(r => r !== ref && isOnPrice(recipe, r) === isOnPrice(recipe, ref));
  const next = lines.flatMap((left, i) => lines.slice(i + 1).concat('close').map(right => ({ left, right })))
    .find(({ left, right }) => together(left).includes(right) && !recipe.bands.some(b => (b.left === left && b.right === right) || (b.left === right && b.right === left)));
  const set = (index: number, change: object) => onChange({ ...recipe, bands: recipe.bands.map((b, i) => (i === index ? { ...b, ...change } : b)) });

  return (
    <Step title="Colour between lines" hint="One colour while the first line is on top, another while it’s below.">
      {recipe.bands.map((band, i) => (
        <article key={i} className="maker-card">
          <div className="maker-pair is-first">
            <RefSelect recipe={recipe} refs={refs} value={band.left} label="First line of the band" onChange={left => set(i, { left, right: together(left).includes(band.right) ? band.right : together(left)[0] ?? band.right })} />
            <span>and</span>
            <RefSelect recipe={recipe} refs={[...new Set([...together(band.left), band.right])]} value={band.right} label="Second line of the band" onChange={right => set(i, { right })} />
          </div>
          <div className="flex items-center gap-2 mt-2.5 text-xs text-zinc-400">
            <ColorField label="Colour while the first line is on top" value={band.up} onChange={up => set(i, { up })} /> On top
            <ColorField label="Colour while the first line is below" value={band.down} onChange={down => set(i, { down })} /> Below
            <button type="button" onClick={() => onChange({ ...recipe, bands: recipe.bands.filter((_, k) => k !== i) })} className="maker-icon ml-auto" aria-label="Remove this band"><Trash2 className="w-4 h-4" /></button>
          </div>
        </article>
      ))}
      {next && <button type="button" onClick={() => onChange({ ...recipe, bands: [...recipe.bands, { ...next, up: UP, down: DOWN }] })} className="replay-button"><Plus className="w-4 h-4" /> Add a band</button>}
    </Step>
  );
};

const SIGNAL_HEADINGS = { buy: 'Buy when', sell: 'Sell when' };

/** The kinds of drawings to choose from in rules */
export const drawnMenu = (drawings: unknown[] = []): string[] => { const kinds = drawnKinds(drawings); return kinds.length > 0 ? ['any', ...(kinds.length > 1 ? kinds : [])] : []; };

export const Signals: React.FC<StepProps & { title?: string; hint?: string; headings?: typeof SIGNAL_HEADINGS; drawn?: string[] }> = ({ recipe, onChange, headings, drawn = [], title = 'Buy and sell signals', hint = 'An arrow appears on the candle where all of the rules come true.' }) => {
  // Price alone is enough for a strategy, but not for an indicator
  if (recipe.parts.length === 0 && !headings && drawn.length + drawnRefs(recipe).length === 0) return null;
  const used = [...recipe.signals.buy, ...recipe.signals.sell].flatMap(r => [r.left, r.right]).filter((r): r is Ref => typeof r === 'string' && isExtra(r));
  const refs = [...new Set([...refsOf(recipe), ...EXTRAS, ...drawn.flatMap(kind => (kind === 'trade' ? DRAWN_ACTIONS.slice(0, 2) : DRAWN_ACTIONS).map(action => `drawn-${action}.${kind}`)), ...used])];
  const isHappening = (ref: Ref) => isSignal(recipe, ref);
  const suggest = (side: Side): Rule => {
    const used = recipe.signals[side].map(r => r.left);
    const part = recipe.parts.find(p => !outputsOf(p.indicator).some(o => used.includes(`${p.key}:${o.id}`))) ?? recipe.parts[0];
    if (!part) return side === 'buy' ? { left: 'close', test: 'crosses-above', right: 'highest@20' } : { left: 'close', test: 'crosses-below', right: 'lowest@20' };
    const events = eventsOf(part.indicator);
    const event = events.find(o => /-down$/.test(o.id) === (side === 'sell')) ?? events[0];
    if (event) return { left: `${part.key}:${event.id}`, test: 'appears', right: 0 };
    const ref = `${part.key}:${linesOf(part.indicator)[0].id}`;
    if (isOnPrice(recipe, ref)) return { left: 'close', test: side === 'buy' ? 'crosses-above' : 'crosses-below', right: ref };
    return { left: ref, test: side === 'buy' ? 'rising' : 'falling', right: 0 };
  };
  const setRules = (side: Side, rules: Rule[]) => onChange({ ...recipe, signals: { ...recipe.signals, [side]: rules } });

  return (
    <Step title={title} hint={hint}>
      {(['buy', 'sell'] as const).map(side => {
        const rules = recipe.signals[side];
        const setRule = (index: number, rule: Rule) => setRules(side, rules.map((r, i) => (i === index ? rule : r)));
        return (
          <article key={side} className={`maker-card maker-signal is-${side}`}>
            <h5>{side === 'buy' ? <ArrowUp className="w-4 h-4" /> : <ArrowDown className="w-4 h-4" />}{(headings ?? SIGNAL_HEADINGS)[side]}</h5>
            {rules.map((rule, i) => {
              const isPatternRule = isHappening(rule.left);
              return (
                <div key={i} className="maker-rule">
                  {i > 0 && (
                    <span className="maker-and">
                      <button type="button" onClick={() => setRule(i, { ...rule, or: !rule.or })} title="Switch between and, or" aria-label={`Before ${side} rule ${i + 1}: ${rule.or ? 'or' : 'and'}. Press to switch`}>{rule.or ? 'or' : 'and'}</button>
                    </span>
                  )}
                  <RefSelect recipe={recipe} refs={refs} shapes={MENU_SHAPES} value={rule.left} label={`${side} rule ${i + 1}: line`} onChange={left => {
                    setRule(i, isHappening(left) ? { ...rule, left, test: 'appears', right: 0 } : { ...rule, left, test: rule.test === 'appears' ? 'rising' : rule.test });
                  }} />
                  {isPatternRule ? !isDrawn(rule.left) && !isFoundEvent(rule.left) && !isSayingRef(recipe, rule.left) && <span className="text-[13px] text-zinc-400">appears</span> : (
                    <select aria-label={`${side} rule ${i + 1}: test`} value={rule.test} onChange={e => setRule(i, { ...rule, test: e.target.value as Test })} className="maker-select">
                      {Object.entries(TESTS).map(([id, label]) => <option key={id} value={id}>{label}</option>)}
                    </select>
                  )}
                  {needsRight(rule.test) && (
                    <>
                      <RefSelect
                        recipe={recipe} refs={refs.filter(r => r !== rule.left && !isHappening(r))} numberOption="a number"
                        value={typeof rule.right === 'number' ? 'number' : rule.right} label={`${side} rule ${i + 1}: compared with`} onChange={right => setRule(i, { ...rule, right: right === 'number' ? 50 : right })}
                      />
                      {typeof rule.right === 'number' && <NumberField label={`${side} rule ${i + 1}: number`} className="maker-number" value={rule.right} isWhole={false} onChange={right => setRule(i, { ...rule, right })} />}
                    </>
                  )}
                  {rule.waits && (
                    <span className="maker-within">
                      then waits for the other rules
                      <button type="button" className="underline" onClick={() => setRule(i, { ...rule, waits: undefined })}>all on one candle</button>
                    </span>
                  )}
                  {rule.within !== undefined && (
                    <span className="maker-within">
                      in the last <NumberField label={`${side} rule ${i + 1}: candles back`} className="maker-number" value={rule.within} min={1} max={500} isWhole onChange={within => setRule(i, { ...rule, within })} /> candles
                      <button type="button" className="underline" onClick={() => setRule(i, { ...rule, within: undefined })}>only now</button>
                    </span>
                  )}
                  <button type="button" onClick={() => setRules(side, keepRules(rules, (_, k) => k !== i))} className="maker-icon" aria-label={`Remove ${side} rule ${i + 1}`}><X className="w-4 h-4" /></button>
                </div>
              );
            })}
            <button type="button" onClick={() => setRules(side, [...rules, suggest(side)])} className="maker-link"><Plus className="w-3.5 h-3.5" /> {rules.length === 0 ? 'Add a rule' : 'Add another rule'}</button>
          </article>
        );
      })}
    </Step>
  );
};
