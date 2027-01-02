import React from 'react';
import { saveLook, useChartLook } from '../replay/chartLook';

/** Hides news on the charts. The same switch is in Chart customization. The warning before a trade stays. */
export const ChartNewsSetting: React.FC = () => {
  const look = useChartLook();
  return (
    <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
      <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">News on charts</p>
      <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-zinc-800">
        <span>
          <span className="block text-[13px] font-semibold text-zinc-100">Show news on the charts</span>
          <span className="block text-xs text-zinc-500">Marks big events and company results with a dotted line and a label. Turn this off for a cleaner chart. The warning about big events above Buy and Sell stays.</span>
        </span>
        <button type="button" role="switch" aria-label="Show news on the charts" aria-checked={look.hasNews} onClick={() => saveLook({ ...look, hasNews: !look.hasNews })} className="replay-switch shrink-0"><span /></button>
      </div>
    </div>
  );
};
