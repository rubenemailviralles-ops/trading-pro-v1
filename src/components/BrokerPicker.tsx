import React, { useState } from 'react';
import { Check, Search } from 'lucide-react';
import { BrokerSync } from '../brokerSync';
import { CATALOGUE, CatalogueBroker, findBrokers } from '../brokers/catalogue';
import { TradingSystem } from '../types';
import { ImportKeyForm } from './AutoImportPanel';
import { field } from './BrokerFields';

const SHOWN = 12;
const wayOf = ({ importer, isMetaTrader }: CatalogueBroker) => (importer ? 'Automatic or file' : isMetaTrader ? 'MetaTrader report' : 'File');

interface BrokerPickerProps {
  systems: TradingSystem[];
  sync: BrokerSync;
  hasConnections: boolean;
  picked: CatalogueBroker | null;
  onPick: (broker: CatalogueBroker | null) => void;
}

/** Looks up a broker and shows how its trades come in: on their own, or as a file. */
export const BrokerPicker: React.FC<BrokerPickerProps> = ({ systems, sync, hasConnections, picked, onPick }) => {
  const [query, setQuery] = useState('');
  const found = findBrokers(query);
  const importer = picked?.importer;
  const isConnected = sync.sources.some(s => s.id === `${importer?.id}:import`);
  // The app can reach brokers that turn websites away
  const isOutOfReach = Boolean(importer?.isAppOnly) && !window.AndroidBrokers;

  if (picked) {
    return (
      <section className="rounded-xl border border-zinc-800" aria-label="Your broker">
        <div className="flex items-center gap-3 p-4">
          <div className="min-w-0 mr-auto">
            <h3 translate="no" className="text-sm font-semibold text-zinc-100">{picked.name}</h3>
            {importer && <p className="text-xs text-zinc-500">{importer.offers}</p>}
          </div>
          <button type="button" onClick={() => onPick(null)} className="h-10 px-1 text-xs text-zinc-400 underline underline-offset-4 cursor-pointer">Other broker</button>
        </div>
        {importer && (
          <div className="p-4 space-y-4 border-t border-zinc-800">
            <h4 className="text-xs font-semibold text-zinc-200">Import automatically</h4>
            {!hasConnections ? <p className="text-xs text-zinc-400 leading-relaxed">Turn on Broker connections in System settings, and the trades you close appear here on their own.</p>
              : isConnected ? <p className="flex items-center gap-2 text-xs text-emerald-400"><Check className="w-4 h-4 shrink-0" />Connected. New closed trades appear on their own.</p>
              : isOutOfReach ? <p className="text-xs text-zinc-400 leading-relaxed">This broker does not let websites connect. Use the Android app to connect it, or import a file here.</p>
              : <ImportKeyForm key={importer.id} broker={importer} systems={systems} sync={sync} onDone={() => onPick(null)} />}
          </div>
        )}
        <div className="p-4 space-y-3 border-t border-zinc-800">
          <h4 className="text-xs font-semibold text-zinc-200">{importer ? 'Or import a file' : 'Get your file'}</h4>
          <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">{picked.steps.map(step => <li key={step}>{step}</li>)}</ol>
        </div>
      </section>
    );
  }

  return (
    <section className="space-y-3">
      <label className="block space-y-1.5">
        <span className="block text-sm font-semibold text-zinc-100">Find your broker</span>
        <span className="relative block">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-zinc-500" />
          <input type="search" value={query} onChange={e => setQuery(e.target.value)} placeholder={`Search ${CATALOGUE.length} brokers and platforms`} autoComplete="off" spellCheck={false} className={`${field} pl-9!`} />
        </span>
      </label>
      <ul className="grid grid-cols-2 sm:grid-cols-3 gap-2">
        {found.slice(0, SHOWN).map(broker => (
          <li key={broker.name}>
            <button type="button" onClick={() => onPick(broker)} className="w-full h-full min-h-14 px-3 py-2 rounded-lg border border-zinc-800 hover:border-zinc-600 text-left cursor-pointer">
              <span translate="no" className="block text-xs font-semibold text-zinc-100 break-words">{broker.name}</span>
              <span className="block text-[11px] text-zinc-500">{wayOf(broker)}</span>
            </button>
          </li>
        ))}
      </ul>
      {found.length > SHOWN && <p role="status" className="text-xs text-zinc-500">And {found.length - SHOWN} more. Type more of the name.</p>}
      {found.length === 0 && <p role="status" className="text-xs text-zinc-400 leading-relaxed">Not in the list, but that is no problem. Export your trades or orders as CSV or Excel, and choose the file below.</p>}
    </section>
  );
};
