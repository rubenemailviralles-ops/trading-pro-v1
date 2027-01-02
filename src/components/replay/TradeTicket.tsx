import React, { useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { Trail } from '../../types';
import { checkLevels, Direction, ExitPlan, movesAfterMove, planText, Position, rMultiple } from '../../replay/engine';
import { sizeLabel } from '../../replay/markets';
import { isSamePlan, isTrailing, Moves, movesOf, movesOnClose, movesWithout, planMoves, TRAIL_SIZES, TrailKind } from '../../replay/trails';
import { signedR, toneOf } from '../shell/Today';
import { NumberField, Toggle } from './IndicatorSettings';

export interface Draft extends Moves {
  direction: Direction;
  stop: string;
  target: string; // empty for no target
  /** The price the user really got, on the live chart only. Empty for the current price. */
  entry?: string;
}

/** The price a trade is entered at. */
export const entryOf = (draft: Draft, price: number) => (draft.entry?.trim() ? parseFloat(draft.entry) : price);

interface TradeTicketProps {
  price: number;
  digits: number;
  draft: Draft | null;
  position: Position | null;
  /** How the system of this session leaves its trades */
  plan: ExitPlan;
  systemName?: string;
  onSavePlan: (plan: ExitPlan) => void;
  onDraft: (draft: Draft | null) => void;
  onPick: (direction: Direction) => void;
  onPlace: () => void;
  onMoveLevels: (levels: Partial<Pick<Position, 'stop' | 'target'> & Moves>) => void;
  /** The length of the candles on the chart, which a new moving stop follows */
  seconds: number;
  /** The name of a broker that moves the stop itself, which it can only do at a distance */
  trailedBy?: string;
  onClose: () => void;
  /** Set when a new trade goes to a broker, which fills it at its own price */
  order?: { label: string; isReady: boolean; /** Only a press sends it, so the button is not focused */ isManual: boolean; details: React.ReactNode };
  /** The name of a broker that the app cannot trail a stop at, so there is no switch for it */
  fixedStopAt?: string;
  /** A new trade waits for the candle to close */
  isAtClose?: boolean;
  /** Extra fields for a new trade, such as the entry rules */
  children?: React.ReactNode;
}

/** A price that is passed on once it is finished, as half a price such as "65" could already be a valid level. */
const PriceField: React.FC<{ id: string; label: string; hint: string; value: string; step: number; isLive?: boolean; placeholder?: string; onChange: (value: string) => void }> = ({ id, label, hint, value, step, isLive, placeholder, onChange }) => {
  const [text, setText] = useState<string | null>(null);
  const commit = () => { if (text !== null && text !== value) onChange(text); setText(null); };
  return (
    <div>
      <label htmlFor={id} className="flex justify-between mb-1.5 text-xs text-zinc-400"><span>{label}</span><span className="tabular-nums text-zinc-500">{hint}</span></label>
      <input
        id={id} type="number" inputMode="decimal" step={step} placeholder={placeholder} value={isLive ? value : text ?? value}
        onChange={e => (isLive ? onChange(e.target.value) : setText(e.target.value))} onBlur={commit}
        onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setText(null); }}
        className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] font-medium tabular-nums text-zinc-100"
      />
    </div>
  );
};

const Switch: React.FC<{ label: string; checked: boolean; onChange: (checked: boolean) => void; children?: React.ReactNode }> = ({ label, checked, onChange, children }) => (
  <div>
    <div className="flex items-center justify-between min-h-9"><span className="text-[13px] text-zinc-200">{label}</span><Toggle label={label} checked={checked} onChange={onChange} /></div>
    {checked && children}
  </div>
);

export const WAYS: [TrailKind | 'R', string, string][] = [
  ['R', 'At a distance in R', 'R'], ['percent', 'At a distance in %', '%'], ['atr', 'By average range (ATR)', '× ATR'], ['steps', 'In steps', 'R'],
  ['candles', 'Past the last candles', 'candles'], ['swing', 'Past the last swing', 'each side'], ['average', 'Along a moving average', 'EMA'],
];
/** What a moving stop does, for a buy, a sell or, with null, for both */
export const wayText = (trail: Omit<Trail, 'seconds'> | null, isLong: boolean | null): string => {
  const [low, above, lows] = isLong === null ? ['low or high', 'beyond', 'lows'] : isLong ? ['low', 'below', 'lows'] : ['high', 'above', 'highs'];
  switch (trail?.kind) {
    case undefined: return 'Follows the best price from this far, 1R being what you risked.';
    case 'percent': return 'Follows the best price from this far.';
    case 'steps': return `To your entry after the first ${trail.size}R of profit, then ${trail.size}R further for each ${trail.size}R more.`;
    case 'atr': return `This many average candles behind the best price.`;
    case 'candles': return trail.size === 1 ? `Just ${above} the ${low} of the last candle.` : `Just ${above} the ${low} of the last ${trail.size} candles.`;
    case 'swing': return isLong === null ? `Just beyond each new swing low or high, a candle that stands out from ${trail.size} on each side.` : `Just ${above} each new swing ${low}, a candle with ${trail.size} ${isLong ? 'higher' : 'lower'} ${lows} on each side.`;
    case 'average': return isLong === null ? `On the line of the ${trail.size} EMA, while price is on the right side of it.` : `On the line of the ${trail.size} EMA, while price is ${isLong ? 'above' : 'below'} it.`;
  }
};

/** Everything that moves the stop without the trader: following the price, and going to the entry. */
const MovingStop: React.FC<{ moves: Moves; seconds: number; isLong: boolean; trailedBy?: string; onChange: (moves: Partial<Moves>) => void }> = ({ moves, seconds, isLong, trailedBy, onChange }) => {
  const trail = moves.trail ?? null;
  const way = trail?.kind ?? 'R';
  const choose = (kind: TrailKind | 'R') => onChange(kind === 'R' ? { trailR: 1, trail: null } : { trailR: null, trail: { kind, size: TRAIL_SIZES[kind].usual, seconds } });
  const limits = way === 'R' ? { min: 0.05, max: 50, isWhole: false } : TRAIL_SIZES[way];
  const [, , unit] = WAYS.find(([kind]) => kind === way)!;
  return (
    <>
      <Switch label="Moving stop" checked={isTrailing(moves)} onChange={isOn => onChange(isOn ? { trailR: 1, trail: null } : { trailR: null, trail: null })}>
        <div className="trail-way">
          {!trailedBy && (
            <select aria-label="How the stop moves" value={way} onChange={e => choose(e.target.value as TrailKind | 'R')} className="maker-select">
              {WAYS.map(([kind, name]) => <option key={kind} value={kind}>{name}</option>)}
            </select>
          )}
          <NumberField
            key={way} label="Size of the moving stop" className="maker-number" value={trail?.size ?? moves.trailR ?? 1} min={limits.min} max={limits.max} step={limits.isWhole ? 1 : 0.25} isWhole={limits.isWhole}
            onChange={size => onChange(trail ? { trail: { ...trail, size } } : { trailR: size })}
          />
          <span>{unit}</span>
        </div>
        <p className="pb-2 text-xs leading-relaxed text-zinc-500">{wayText(trail, isLong)}{movesOnClose(trail) ? ` Moves as each ${sizeLabel(trail.seconds) ?? ''} candle closes, and never back.` : ' Never moves back.'}</p>
      </Switch>
      {!trailedBy && (
        <Switch label="Break even" checked={Boolean(moves.breakEvenR)} onChange={isOn => onChange({ breakEvenR: isOn ? 1 : null })}>
          <label className="trail-way">
            Stop to your entry at
            <NumberField label="Profit for break even in R" className="maker-number" value={moves.breakEvenR ?? 1} min={0.1} max={50} step={0.25} isWhole={false} onChange={breakEvenR => onChange({ breakEvenR })} /> R
          </label>
        </Switch>
      )}
    </>
  );
};

/** A trade without a take profit needs its stop to get out with a win. */
const NoTarget: React.FC<{ isStill: boolean }> = ({ isStill }) => (
  <p className="pb-1 text-xs leading-relaxed text-zinc-500">No take profit. {isStill ? 'Drag the stop along as price moves. If it closes in profit, that profit is recorded.' : 'The trade closes at its moving stop.'}</p>
);

/** Offers to keep these exits for the system, or says that they already are. */
const PlanLine: React.FC<{ current: ExitPlan; plan: ExitPlan; systemName?: string; onSave: (plan: ExitPlan) => void }> = ({ current, plan, systemName, onSave }) => {
  if (!systemName) return null;
  if (isSamePlan(current, plan)) return <p className="text-xs text-zinc-500">{systemName}: {planText(plan)}.</p>;
  return (
    <button type="button" onClick={() => onSave(current)} className="replay-plan">
      <span>Use for every {systemName} trade</span>
      <small>{planText(current)}</small>
    </button>
  );
};

const FixedStop: React.FC<{ broker: string }> = ({ broker }) => <p className="py-1 text-xs text-zinc-500">The stop stays where you put it, as the app cannot trail it on {broker}.</p>;

/** Plans are kept to a tenth of an R, as prices are rounded. */
const asR = (r: number) => Number(r.toFixed(1));

/** Enter then adds the trade. The page stays where it is. */
const focusOnce = (button: HTMLButtonElement | null) => button?.focus({ preventScroll: true });

const directionName = (direction: Direction) => (direction === 'long' ? 'Buy' : 'Sell');

export const TradeTicket: React.FC<TradeTicketProps> = ({ price, digits, draft, position, plan, systemName, onSavePlan, onDraft, onPick, onPlace, onMoveLevels, onClose, seconds, trailedBy, order, fixedStopAt, isAtClose, children }) => {
  const step = 1 / 10 ** digits;
  const [problem, setProblem] = useState<string | null>(null);
  const targetAt = (trade: Pick<Position, 'direction' | 'entry' | 'initialStop'>, from: number, targetR: number) => {
    const risk = Math.abs(trade.entry - trade.initialStop);
    const side = trade.direction === 'long' ? 1 : -1;
    // Once the price is past the usual target, the next one goes 1R further
    const wanted = trade.entry + side * risk * targetR;
    return Number(((wanted - from) * side > 0 ? wanted : from + side * risk).toFixed(digits));
  };

  if (position) {
    const r = rMultiple(position, price);
    const isLong = position.direction === 'long';
    const canProtect = r > 0 && (isLong ? position.stop < position.entry : position.stop > position.entry);
    const edit = (change: Partial<Pick<Position, 'stop' | 'target'>>) => {
      const next = { stop: position.stop, target: position.target, ...change };
      const wrong = checkLevels(position.direction, price, next.stop, next.target);
      setProblem(wrong);
      if (!wrong) onMoveLevels(change.target === null ? { ...change, ...movesWithout(position, plan, seconds) } : change.stop === undefined ? change : { ...change, ...movesAfterMove(position, price, change.stop) });
    };
    return (
      <div className="space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <span className={`text-[13px] font-semibold ${position.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}`}>{directionName(position.direction)} trade open</span>
            <span className="block mt-0.5 text-xs tabular-nums text-zinc-500">Entered at {position.entry.toFixed(digits)}</span>
          </div>
          <span className={`text-2xl font-semibold tabular-nums ${toneOf(r)}`}>{signedR(r)}</span>
        </div>
        <div className="space-y-1">
          <PriceField id="replay-stop" label="Stop" hint={signedR(rMultiple(position, position.stop))} step={step} value={position.stop.toFixed(digits)} onChange={value => edit({ stop: parseFloat(value) })} />
          {fixedStopAt ? <FixedStop broker={fixedStopAt} /> : <MovingStop moves={position} seconds={seconds} isLong={isLong} trailedBy={trailedBy} onChange={onMoveLevels} />}
          <Switch label="Take profit" checked={position.target !== null} onChange={isOn => edit({ target: isOn ? targetAt(position, price, plan.targetR ?? 2) : null })}>
            <PriceField id="replay-target" label="Price" hint={position.target === null ? '' : signedR(rMultiple(position, position.target))} step={step} value={position.target?.toFixed(digits) ?? ''} onChange={value => edit({ target: value.trim() === '' ? null : parseFloat(value) })} />
          </Switch>
          {position.target === null && <NoTarget isStill={!isTrailing(position)} />}
        </div>
        {problem && <p role="alert" className="text-xs text-rose-400">{problem}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={!canProtect} onClick={() => onMoveLevels({ stop: position.entry, ...movesAfterMove(position, price, position.entry) })} className="replay-button" title="Move the stop to your entry price">Stop to entry</button>
          <button type="button" onClick={onClose} className="replay-button is-strong">Close now</button>
        </div>
        {!fixedStopAt && <PlanLine current={{ targetR: position.target === null ? null : asR(rMultiple(position, position.target)), ...movesOf(position) }} plan={plan} systemName={systemName} onSave={onSavePlan} />}
      </div>
    );
  }

  if (!draft) {
    return (
      <div className="space-y-3">
        <div className="grid grid-cols-2 gap-2">
          <button type="button" onClick={() => onPick('short')} className="replay-trade is-sell"><ArrowDown className="w-4 h-4" /> Sell</button>
          <button type="button" onClick={() => onPick('long')} className="replay-trade is-buy"><ArrowUp className="w-4 h-4" /> Buy</button>
        </div>
        <p className="text-xs text-zinc-500">{isAtClose ? 'You trade at the price when the candle closes.' : <>You trade at the last price, <span className="tabular-nums text-zinc-300">{price.toFixed(digits)}</span>.</>} Next you set your exits.</p>
        {systemName && <p className="text-xs text-zinc-500">{systemName}: {planText(plan)}.</p>}
      </div>
    );
  }

  const entry = entryOf(draft, price);
  const stop = parseFloat(draft.stop);
  const target = draft.target.trim() === '' ? null : parseFloat(draft.target);
  const draftProblem = entry > 0 ? checkLevels(draft.direction, entry, stop, target, draft.entry ? 'entry' : 'current') : 'Enter the price you got.';
  const reward = target === null || draftProblem ? null : rMultiple({ direction: draft.direction, entry, initialStop: stop }, target);
  const isBuy = draft.direction === 'long';
  const asTrade = { direction: draft.direction, entry, initialStop: stop };
  const isLive = draft.entry !== undefined;
  const problemText = draftProblem && <p role="alert" className="text-xs text-rose-400">{draftProblem}</p>;
  const placeButton = (
    <button ref={isLive && !order?.isManual ? focusOnce : undefined} type="button" disabled={draftProblem !== null || order?.isReady === false} onClick={onPlace} className={`replay-trade w-full is-solid ${isBuy ? 'is-buy' : 'is-sell'}`}>
      {order?.label ?? `${isLive ? 'Add' : 'Place'} ${isBuy ? 'buy' : 'sell'} trade`}
    </button>
  );

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-zinc-100">{directionName(draft.direction)} at <span className="tabular-nums">{(entry > 0 ? entry : price).toFixed(digits)}</span></h3>
        <button type="button" onClick={() => onDraft(null)} aria-label="Cancel this trade" className="grid place-items-center w-8 h-8 -mr-2 rounded-lg text-zinc-500 hover:text-zinc-100 cursor-pointer"><X className="w-4 h-4" /></button>
      </div>
      {/* On the live chart every second counts, so the button comes first */}
      {isLive && <>{placeButton}{problemText}{order?.details}</>}
      <div className="space-y-1">
        {isLive && !order && (
          <div className="pb-2">
            <PriceField id="live-entry" label="Entry" hint={draft.entry ? 'your price' : 'follows the live price'} isLive step={step} value={draft.entry!} placeholder={price.toFixed(digits)} onChange={value => onDraft({ ...draft, entry: value })} />
          </div>
        )}
        <PriceField id="replay-stop" label="Stop" hint="-1R" isLive step={step} value={draft.stop} onChange={value => onDraft({ ...draft, stop: value })} />
        {fixedStopAt ? <FixedStop broker={fixedStopAt} /> : <MovingStop moves={draft} seconds={seconds} isLong={isBuy} trailedBy={trailedBy} onChange={moves => onDraft({ ...draft, ...moves })} />}
        <Switch label="Take profit" checked={draft.target !== ''} onChange={isOn => onDraft(isOn
          ? { ...draft, target: targetAt(asTrade, entry, plan.targetR ?? 2).toFixed(digits), ...(plan.targetR === null ? {} : { trail: null, breakEvenR: null, ...planMoves(plan, seconds) }) }
          : { ...draft, target: '', ...movesWithout(draft, plan, seconds) })}>
          <PriceField id="replay-target" label="Price" hint={reward === null ? '' : signedR(reward)} isLive step={step} value={draft.target} onChange={value => onDraft({ ...draft, target: value })} />
        </Switch>
        {draft.target === '' && <NoTarget isStill={!isTrailing(draft)} />}
      </div>
      {children}
      {!isLive && problemText}
      {!isLive && placeButton}
      {!draftProblem && !fixedStopAt && <PlanLine current={{ targetR: reward === null ? null : asR(reward), ...movesOf(draft) }} plan={plan} systemName={systemName} onSave={onSavePlan} />}
    </div>
  );
};
