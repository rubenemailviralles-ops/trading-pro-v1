import React from 'react';
import { Play } from 'lucide-react';
import { findMarket, findTimeframe } from '../../replay/markets';
import { Sample, SAMPLES, SAMPLES_CHECKED } from '../../replay/samples';
import { PERIODS } from '../../replay/strategy';

/** Ready-made systems that show what the tester does, with one tap each. */
export const SampleSystems: React.FC<{ chosenId: string; isBusy: boolean; onRun: (sample: Sample) => void }> = ({ chosenId, isBusy, onRun }) => (
  <div className="mt-4">
    <h3 className="strategy-label">Or watch a sample system</h3>
    <ul className="sample-systems">
      {SAMPLES.map(s => (
        <li key={s.id}>
          <button type="button" disabled={isBusy} aria-pressed={chosenId === s.id} onClick={() => onRun(s)}>
            <Play className="w-4 h-4" aria-hidden="true" />
            <span><b>{s.name}</b><small>{findMarket(s.marketId).pair}, {findTimeframe(s.timeframeId).label}, {PERIODS.find(p => p.days === s.days)?.label}</small></span>
            <em className={s.madeMoney ? 'is-good' : 'is-bad'}>{s.madeMoney ? 'Winning' : 'Losing'}</em>
          </button>
        </li>
      ))}
    </ul>
    <p className="text-xs text-zinc-500">Each one runs a real test on real prices. Winning and losing are from {SAMPLES_CHECKED}, and don’t say what comes next.</p>
  </div>
);
