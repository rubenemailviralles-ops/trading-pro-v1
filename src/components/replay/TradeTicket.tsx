import React, { useState } from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { checkLevels, Direction, ExitPlan, planText, Position, rMultiple, trailAfterMove, trailWithout } from '../../replay/engine';
import { signedR, toneOf } from '../shell/Today';
import { NumberField, Toggle } from './IndicatorSettings';

export interface Draft {
  direction: Direction;
  stop: string;
  target: string; // empty for no target
  trailR: number | null;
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
  onMoveLevels: (levels: Partial<Pick<Position, 'stop' | 'target' | 'trailR'>>) => void;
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

const TrailField: React.FC<{ trailR: number | null; onChange: (trailR: number | null) => void }> = ({ trailR, onChange }) => (
  <Switch label="Trailing stop" checked={trailR !== null} onChange={isOn => onChange(isOn ? 1 : null)}>
    <label className="flex items-center gap-2 text-xs text-zinc-400">
      Follow the best price by
      <NumberField label="Trailing distance in R" className="maker-number" value={trailR ?? 1} min={0.05} max={50} step={0.25} isWhole={false} onChange={onChange} /> R
    </label>
  </Switch>
);

/** Offers to keep these exits for the system, or says that they already are. */
const PlanLine: React.FC<{ current: ExitPlan; plan: ExitPlan; systemName?: string; onSave: (plan: ExitPlan) => void }> = ({ current, plan, systemName, onSave }) => {
  if (!systemName) return null;
  if (current.targetR === plan.targetR && current.trailR === plan.trailR) return <p className="text-xs text-zinc-500">{systemName}: {planText(plan)}.</p>;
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

export const TradeTicket: React.FC<TradeTicketProps> = ({ price, digits, draft, position, plan, systemName, onSavePlan, onDraft, onPick, onPlace, onMoveLevels, onClose, order, fixedStopAt, isAtClose, children }) => {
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
      if (!wrong) onMoveLevels(change.target === null ? { ...change, trailR: trailWithout(position.trailR, plan) } : change.stop === undefined ? change : { ...change, trailR: trailAfterMove(position, price, change.stop) });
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
          {fixedStopAt ? <FixedStop broker={fixedStopAt} /> : <TrailField trailR={position.trailR} onChange={trailR => onMoveLevels({ trailR })} />}
          <Switch label="Take profit" checked={position.target !== null} onChange={isOn => edit({ target: isOn ? targetAt(position, price, plan.targetR ?? 2) : null })}>
            <PriceField id="replay-target" label="Price" hint={position.target === null ? '' : signedR(rMultiple(position, position.target))} step={step} value={position.target?.toFixed(digits) ?? ''} onChange={value => edit({ target: value.trim() === '' ? null : parseFloat(value) })} />
          </Switch>
        </div>
        {problem && <p role="alert" className="text-xs text-rose-400">{problem}</p>}
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={!canProtect} onClick={() => onMoveLevels({ stop: position.entry })} className="replay-button" title="Move the stop to your entry price">Stop to entry</button>
          <button type="button" onClick={onClose} className="replay-button is-strong">Close now</button>
        </div>
        {!fixedStopAt && <PlanLine current={{ targetR: position.target === null ? null : asR(rMultiple(position, position.target)), trailR: position.trailR }} plan={plan} systemName={systemName} onSave={onSavePlan} />}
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
        {fixedStopAt ? <FixedStop broker={fixedStopAt} /> : <TrailField trailR={draft.trailR} onChange={trailR => onDraft({ ...draft, trailR })} />}
        <Switch label="Take profit" checked={draft.target !== ''} onChange={isOn => onDraft(isOn
          ? { ...draft, target: targetAt(asTrade, entry, plan.targetR ?? 2).toFixed(digits), trailR: plan.targetR === null ? draft.trailR : plan.trailR }
          : { ...draft, target: '', trailR: trailWithout(draft.trailR, plan) })}>
          <PriceField id="replay-target" label="Price" hint={reward === null ? '' : signedR(reward)} isLive step={step} value={draft.target} onChange={value => onDraft({ ...draft, target: value })} />
        </Switch>
      </div>
      {children}
      {!isLive && problemText}
      {!isLive && placeButton}
      {!draftProblem && !fixedStopAt && <PlanLine current={{ targetR: reward === null ? null : asR(reward), trailR: draft.trailR }} plan={plan} systemName={systemName} onSave={onSavePlan} />}
    </div>
  );
};
