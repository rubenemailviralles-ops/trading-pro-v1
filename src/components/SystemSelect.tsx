import React from 'react';
import { LiveTrade, TradingSystem } from '../types';

interface SystemSelectProps {
  trade: LiveTrade;
  systems: TradingSystem[];
  onUpdate: (trade: LiveTrade) => void;
}

/** The system a trade counts for. Picking another one moves the trade there. */
export const SystemSelect: React.FC<SystemSelectProps> = ({ trade, systems, onUpdate }) => (
  <select
    aria-label={`System for ${trade.pair}`}
    value={systems.some(s => s.id === trade.systemId) ? trade.systemId : ''}
    onChange={e => onUpdate({ ...trade, systemId: e.target.value })}
    className="min-w-0 max-w-full truncate bg-zinc-950 border border-zinc-800 rounded-lg px-2 py-1 text-xs text-zinc-200"
  >
    {!systems.some(s => s.id === trade.systemId) && <option value="" disabled>Deleted system</option>}
    {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
  </select>
);
