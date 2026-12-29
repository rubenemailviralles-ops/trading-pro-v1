import React from 'react';
import { ArrowDown, ArrowUp, X } from 'lucide-react';
import { checkLevels, Direction, Position, rMultiple } from '../../replay/engine';
import { signedR, toneOf } from '../shell/Today';

export interface Draft {
  direction: Direction;
  stop: string;
  target: string; // empty for no target
}

interface TradeTicketProps {
  price: number;
  digits: number;
  draft: Draft | null;
  position: Position | null;
  onDraft: (draft: Draft | null) => void;
  onPick: (direction: Direction) => void;
  onPlace: () => void;
  onMoveLevels: (levels: Partial<Pick<Position, 'stop' | 'target'>>) => void;
  onClose: () => void;
}

const PriceField: React.FC<{ id: string; label: string; hint: string; value: string; step: number; onChange: (value: string) => void }> = ({ id, label, hint, value, step, onChange }) => (
  <div>
    <label htmlFor={id} className="flex justify-between mb-1.5 text-xs text-zinc-400"><span>{label}</span><span className="tabular-nums text-zinc-500">{hint}</span></label>
    <input
      id={id} type="number" inputMode="decimal" step={step} value={value} onChange={e => onChange(e.target.value)}
      className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] font-medium tabular-nums text-zinc-100"
    />
  </div>
);

const directionName = (direction: Direction) => (direction === 'long' ? 'Buy' : 'Sell');

export const TradeTicket: React.FC<TradeTicketProps> = ({ price, digits, draft, position, onDraft, onPick, onPlace, onMoveLevels, onClose }) => {
  const step = 1 / 10 ** digits;

  if (position) {
    const r = rMultiple(position, price);
    const canProtect = position.stop !== position.entry && r > 0;
    return (
      <div className="space-y-4">
        <div className="flex items-start justify-between">
          <div>
            <span className={`text-[13px] font-semibold ${position.direction === 'long' ? 'text-emerald-400' : 'text-rose-400'}`}>{directionName(position.direction)} trade open</span>
            <span className="block mt-0.5 text-xs tabular-nums text-zinc-500">Entered at {position.entry.toFixed(digits)}</span>
          </div>
          <span className={`text-2xl font-semibold tabular-nums ${toneOf(r)}`}>{signedR(r)}</span>
        </div>
        <dl className="grid grid-cols-2 gap-3 text-xs">
          <div><dt className="text-zinc-500">Stop</dt><dd className="mt-0.5 text-[13px] font-medium tabular-nums text-zinc-100">{position.stop.toFixed(digits)}</dd></div>
          <div><dt className="text-zinc-500">Target</dt><dd className="mt-0.5 text-[13px] font-medium tabular-nums text-zinc-100">{position.target === null ? 'None' : position.target.toFixed(digits)}</dd></div>
        </dl>
        <div className="grid grid-cols-2 gap-2">
          <button type="button" disabled={!canProtect} onClick={() => onMoveLevels({ stop: position.entry })} className="replay-button" title="Move the stop to your entry price">Stop to entry</button>
          <button type="button" onClick={onClose} className="replay-button is-strong">Close now</button>
        </div>
        <p className="text-xs text-zinc-500">Drag the stop or target on the chart to move it.</p>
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
        <p className="text-xs text-zinc-500">You trade at the last price, <span className="tabular-nums text-zinc-300">{price.toFixed(digits)}</span>. Next you set a stop and a target.</p>
      </div>
    );
  }

  const stop = parseFloat(draft.stop);
  const target = draft.target.trim() === '' ? null : parseFloat(draft.target);
  const problem = checkLevels(draft.direction, price, stop, target);
  const reward = target === null || problem ? null : rMultiple({ direction: draft.direction, entry: price, initialStop: stop }, target);
  const isBuy = draft.direction === 'long';

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between">
        <h3 className="text-[13px] font-semibold text-zinc-100">{directionName(draft.direction)} at <span className="tabular-nums">{price.toFixed(digits)}</span></h3>
        <button type="button" onClick={() => onDraft(null)} aria-label="Cancel this trade" className="grid place-items-center w-8 h-8 -mr-2 rounded-lg text-zinc-500 hover:text-zinc-100 cursor-pointer"><X className="w-4 h-4" /></button>
      </div>
      <div className="grid grid-cols-2 lg:grid-cols-1 gap-3">
        <PriceField id="replay-stop" label="Stop" hint="-1R" step={step} value={draft.stop} onChange={value => onDraft({ ...draft, stop: value })} />
        <PriceField id="replay-target" label="Target" hint={reward === null ? 'optional' : signedR(reward)} step={step} value={draft.target} onChange={value => onDraft({ ...draft, target: value })} />
      </div>
      {problem && <p role="alert" className="text-xs text-rose-400">{problem}</p>}
      <button type="button" disabled={problem !== null} onClick={onPlace} className={`replay-trade w-full is-solid ${isBuy ? 'is-buy' : 'is-sell'}`}>
        Place {isBuy ? 'buy' : 'sell'} trade
      </button>
    </div>
  );
};
