import React from 'react';
import { ChevronRight } from 'lucide-react';
import { GuardSettings as Settings, useGuardSettings } from '../../guards/settings';

export type GuardTab = keyof Settings;

const ROWS: [GuardTab, string, string][] = [
  ['prop', 'Prop firm mode', 'Daily loss, total loss and profit target for each account'],
  ['coolDown', 'Cool-down', 'Suggests a break after a loss or before a bigger trade'],
  ['earned', 'Earned risk', 'New systems start on demo and earn their size'],
];

/** The part of the settings that opens each risk guard. */
export const GuardSettings: React.FC<{ onOpen: (tab: GuardTab) => void }> = ({ onOpen }) => {
  const settings = useGuardSettings();
  return (
    <div className="space-y-2.5 border-t border-zinc-800/60 pt-5">
      <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Risk guards</p>
      {ROWS.map(([tab, name, text]) => (
        <button key={tab} type="button" onClick={() => onOpen(tab)} className="w-full flex items-center justify-between gap-4 p-3 rounded-xl border border-zinc-800 hover:border-zinc-600 text-left cursor-pointer">
          <span><span className="block text-[13px] font-semibold text-zinc-100">{name}</span><span className="block text-xs text-zinc-500">{text}</span></span>
          <span className="flex items-center gap-1 shrink-0 text-xs text-zinc-400">{settings[tab].isOn ? 'On' : 'Off'}<ChevronRight className="w-4 h-4" /></span>
        </button>
      ))}
    </div>
  );
};
