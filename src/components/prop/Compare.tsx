import React, { useEffect, useState } from 'react';
import { Fit, fitOf } from '../../guards/chances';
import { PROGRAMS_CHECKED, PROP_PROGRAMS, programName } from '../../guards/programs';
import { LiveTrade, TradingSystem } from '../../types';
import { Panel, percentText, ResultPicker, useResultSets } from './results';

/** The trader's own results under the rules of every challenge that the app knows. */
export const Compare: React.FC<{ trades: LiveTrade[]; systems: TradingSystem[]; onAdd: (programId: string, risk: number) => void }> = ({ trades, systems, onAdd }) => {
  const source = useResultSets(trades, systems);
  const days = source.chosen?.days;
  const [fits, setFits] = useState<Fit[]>([]);
  useEffect(() => {
    setFits([]);
    if (!days) return;
    // One at a time, so that the page stays quick
    let timer = 0;
    const next = (index: number) => {
      timer = window.setTimeout(() => {
        const fit = fitOf(PROP_PROGRAMS[index], days);
        setFits(all => [...all, fit]);
        if (index + 1 < PROP_PROGRAMS.length) next(index + 1);
      });
    };
    next(0);
    return () => clearTimeout(timer);
  }, [days]);
  const isDone = fits.length === PROP_PROGRAMS.length;
  const sorted = [...fits].sort((a, b) => b.funded - a.funded || (a.days ?? Infinity) - (b.days ?? Infinity));
  return (
    <Panel title="Which challenge fits you" note="Your own trading days under the rules of each challenge, with the risk that suits it best.">
      <ResultPicker {...source} />
      {days && !isDone && <p role="status" className="text-[13px] text-zinc-400">{`Trying challenge ${fits.length + 1} of ${PROP_PROGRAMS.length}…`}</p>}
      {days && isDone && <>
        <ol className="prop-fits">
          {sorted.map(({ program, size, funded, risk, days: length }) => (
            <li key={program.id}>
              <div><b translate="no">{programName(program, size)}</b>
                <small>{funded === 0 ? 'Your results did not pass it' : length === null ? `Best at ${risk}% a trade` : `Best at ${risk}% a trade, about ${length} trading days`}</small></div>
              <div className="prop-fit-bar" aria-hidden="true"><i style={{ width: `${funded * 100}%` }} /></div>
              <strong>{percentText(funded)}</strong>
              <button type="button" onClick={() => onAdd(program.id, funded === 0 ? 0.5 : risk)} className="replay-button">Track this one</button>
            </li>
          ))}
        </ol>
        <p className="text-xs leading-relaxed text-zinc-500">{`The figure is the chance to pass every step and get funded. It is an estimate from closed trades with the rules of ${PROGRAMS_CHECKED}. It leaves out fees, swaps, limits on contracts and falls while a trade is open, which count at most firms.`}</p>
      </>}
    </Panel>
  );
};
