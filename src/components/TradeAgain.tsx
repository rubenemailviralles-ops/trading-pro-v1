import React, { lazy, Suspense, useMemo, useState } from 'react';
import { RotateCcw } from 'lucide-react';
import { lossQueue } from '../tradeAgain';
import { Again, LiveTrade } from '../types';
import { ModalPortal } from './ModalPortal';
import { signedR } from './shell/Today';

const LossReplay = lazy(() => import('./replay/LossReplay').then(m => ({ default: m.LossReplay })));

export type OnAnswer = (tradeId: string, again: Again) => void;

const Window: React.FC<{ losses: LiveTrade[]; onAnswer: OnAnswer; onClose: () => void }> = props => (
  <ModalPortal>
    <div className="replay-dialog loss-again fixed inset-0 z-50" role="dialog" aria-modal="true" aria-label="Trade your losses again">
      <Suspense fallback={<p className="grid place-items-center h-full text-[13px] text-zinc-500">Loading…</p>}><LossReplay {...props} /></Suspense>
    </div>
  </ModalPortal>
);

/** On a losing trade in a log: opens the chart as it was, to decide again. */
export const AgainButton: React.FC<{ trade: LiveTrade; onAnswer: OnAnswer }> = ({ trade, onAnswer }) => {
  const [opened, setOpened] = useState<LiveTrade[] | null>(null); // as it was, since answering changes the trade
  const last = trade.again && (trade.again.r === null ? 'skipped' : signedR(trade.again.r));
  return (
    <>
      <button
        type="button" onClick={() => setOpened([trade])} aria-label={`Trade again, trade ${trade.tradeNumber}`} title={last ? `Trade it again. Last time: ${last}` : 'Trade this loss again'}
        className={`p-1 rounded-md cursor-pointer hover:text-zinc-100 ${last ? 'text-emerald-400' : 'text-zinc-500'}`}
      >
        <RotateCcw className="w-3.5 h-3.5" />
      </button>
      {opened && <Window losses={opened} onAnswer={onAnswer} onClose={() => setOpened(null)} />}
    </>
  );
};

/** Above a log: goes through all its losses, one after the other. */
export const LossesButton: React.FC<{ losses: LiveTrade[]; onAnswer: OnAnswer }> = ({ losses, onAnswer }) => {
  const [queue, setQueue] = useState<LiveTrade[] | null>(null);
  const count = useMemo(() => lossQueue(losses).length, [losses]);
  if (count === 0 && !queue) return null;
  return (
    <>
      <button type="button" onClick={() => setQueue(lossQueue(losses))} className="replay-button" title="Your losing trades again, with the date and the result hidden">
        <RotateCcw className="w-4 h-4" /> Trade {count === 1 ? 'your loss' : `${count} losses`} again
      </button>
      {queue && <Window losses={queue} onAnswer={onAnswer} onClose={() => setQueue(null)} />}
    </>
  );
};
