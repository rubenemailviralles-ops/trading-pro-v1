import React, { useState } from 'react';
import { formatMoney } from '../brokerImport';
import { LiveTrade, TradingSystem } from '../types';
import { SystemSelect } from './SystemSelect';
import { TradeSnapshots } from './TradeSnapshots';

const COMMON_MISTAKES = ['Entered too early', 'Chased price', 'Moved stop loss', 'Exited too early', 'Held too long', 'Risked too much', 'Revenge trade', 'Outside plan'];

interface TradeReviewProps {
  trade: LiveTrade;
  systems: TradingSystem[];
  onUpdate: (trade: LiveTrade) => void;
}

/** Notes, mistakes, entry rules and chart for one closed trade. */
export const TradeReview: React.FC<TradeReviewProps> = ({ trade, systems, onUpdate }) => {
  const [draft, setDraft] = useState('');
  const mistakes = trade.mistakes ?? [];
  const choices = [...COMMON_MISTAKES, ...mistakes.filter(m => !COMMON_MISTAKES.includes(m))];
  const toggle = (mistake: string) =>
    onUpdate({ ...trade, mistakes: mistakes.includes(mistake) ? mistakes.filter(m => m !== mistake) : [...mistakes, mistake] });

  const { broker } = trade;

  return (
    <div className="grid grid-cols-1 @4xl:grid-cols-2 gap-4 text-left">
      <label className="@4xl:col-span-2 flex items-center gap-2 text-xs text-zinc-400">
        System
        <SystemSelect trade={trade} systems={systems} onUpdate={onUpdate} />
      </label>

      <label className="block space-y-1.5">
        <span className="text-xs text-zinc-400">Notes</span>
        <textarea
          value={trade.notes || ''}
          onChange={(e) => onUpdate({ ...trade, notes: e.target.value })}
          placeholder="Market context, how the entry and exit went, what to repeat..."
          rows={4}
          className="w-full bg-zinc-900 border border-zinc-800 rounded-lg text-xs p-3 text-zinc-200"
        />
      </label>

      <div className="space-y-1.5">
        <span className="text-xs text-zinc-400">Mistakes</span>
        <div className="flex flex-wrap gap-1.5">
          {choices.map(mistake => (
            <button
              key={mistake}
              type="button"
              aria-pressed={mistakes.includes(mistake)}
              onClick={() => toggle(mistake)}
              className={`px-2.5 py-1 rounded-full border text-xs cursor-pointer transition-colors ${
                mistakes.includes(mistake) ? 'border-amber-500 text-amber-400 bg-amber-500/10' : 'border-zinc-800 text-zinc-400 hover:text-zinc-100'
              }`}
            >
              {mistake}
            </button>
          ))}
          <input
            type="text"
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            onKeyDown={(e) => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              const mistake = draft.trim();
              if (mistake && !mistakes.includes(mistake)) toggle(mistake);
              setDraft('');
            }}
            aria-label="Add another mistake"
            placeholder="Other, then Enter"
            className="w-32 bg-zinc-950 border border-zinc-800 rounded-full px-3 py-1 text-xs text-zinc-200"
          />
        </div>
        {(trade.rulesFollowed || trade.rulesBroken) && (
          <ul className="pt-2 space-y-1 text-xs" aria-label="Entry rules">
            {trade.rulesFollowed?.map(rule => <li key={rule} className="text-zinc-300"><span className="text-emerald-400">Met:</span> {rule}</li>)}
            {trade.rulesBroken?.map(rule => <li key={rule} className="text-zinc-300"><span className="text-rose-400">Not met:</span> {rule}</li>)}
          </ul>
        )}
      </div>

      {broker && (
        <p className="@4xl:col-span-2 text-xs text-zinc-400">
          {[
            broker.live ? `Traded on ${broker.name}${broker.live.account === 'demo' ? ' demo' : ''}` : `Imported from ${broker.name}`,
            broker.volume !== undefined && `size ${broker.volume}`,
            broker.profit !== undefined && `result ${formatMoney(broker.profit, broker.currency)}${broker.fees === undefined ? '' : ' after fees'}`,
            broker.fees !== undefined && `fees ${formatMoney(-broker.fees, broker.currency)}`,
          ].filter(Boolean).join(' · ')}
        </p>
      )}

      <TradeSnapshots trade={trade} onUpdate={onUpdate} className="@4xl:col-span-2" />

      {trade.image && (
        <img src={trade.image} alt={`Chart for ${trade.pair}`} className="@4xl:col-span-2 max-h-96 max-w-full rounded-lg border border-zinc-800 object-contain" referrerPolicy="no-referrer" />
      )}
    </div>
  );
};
