import React from 'react';

/** Turns the morning page off, for someone who would rather start with their trades. */
export const MorningSetting: React.FC<{ isOn: boolean; onChange: (isOn: boolean) => void }> = ({ isOn, onChange }) => (
  <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
    <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Morning page</p>
    <div className="flex items-center justify-between gap-4 p-3 rounded-xl border border-zinc-800">
      <span>
        <span className="block text-[13px] font-semibold text-zinc-100">Show the morning page</span>
        <span className="block text-xs text-zinc-500">Opens first once a day, with today’s news, your open trades, alerts near the price, how much you can still lose and your focus for the week. Turning this off hides the page.</span>
      </span>
      <button type="button" role="switch" aria-label="Show the morning page" aria-checked={isOn} onClick={() => onChange(!isOn)} className="replay-switch shrink-0"><span /></button>
    </div>
  </div>
);
