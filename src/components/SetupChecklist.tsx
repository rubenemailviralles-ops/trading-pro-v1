import React, { useState } from 'react';
import { X } from 'lucide-react';

interface SetupChecklistProps {
  systemName: string;
  rules: string[];
  checked: string[];
  onCheckedChange: (checked: string[]) => void;
  onRulesChange: (rules: string[]) => void;
}

/** A system's entry rules, ticked off before the trade is logged. */
export const SetupChecklist: React.FC<SetupChecklistProps> = ({ systemName, rules, checked, onCheckedChange, onRulesChange }) => {
  const [draft, setDraft] = useState('');

  const addRule = () => {
    const rule = draft.trim();
    if (rule && !rules.includes(rule)) onRulesChange([...rules, rule]);
    setDraft('');
  };

  return (
    <fieldset className="md:col-span-3 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3 space-y-2">
      <legend className="px-1 text-xs text-zinc-300">Entry rules for {systemName}</legend>
      {rules.length === 0 && (
        <p className="text-xs text-zinc-500">Add the rules this setup must meet. Your results will then show what breaking them costs.</p>
      )}
      {rules.map(rule => (
        <div key={rule} className="flex items-center gap-2 text-xs">
          <label className="flex items-center gap-2 text-zinc-200 cursor-pointer flex-1 min-w-0">
            <input
              type="checkbox"
              checked={checked.includes(rule)}
              onChange={(e) => onCheckedChange(e.target.checked ? [...checked, rule] : checked.filter(r => r !== rule))}
              className="accent-emerald-500 w-4 h-4 shrink-0"
            />
            <span className="break-words min-w-0">{rule}</span>
          </label>
          <button type="button" onClick={() => onRulesChange(rules.filter(r => r !== rule))} aria-label={`Remove rule: ${rule}`} className="p-1 text-zinc-500 hover:text-rose-400 cursor-pointer">
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      ))}
      <div className="flex gap-2">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addRule();
            }
          }}
          aria-label="New rule"
          placeholder="e.g. Retest confirmed on M15"
          className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2"
        />
        <button type="button" onClick={addRule} className="px-3 text-xs rounded border border-zinc-800 text-zinc-300 hover:text-white cursor-pointer">Add rule</button>
      </div>
    </fieldset>
  );
};
