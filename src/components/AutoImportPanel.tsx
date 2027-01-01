import React, { useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { BrokerSync, SourceView } from '../brokerSync';
import { BROKERS, brokerOf } from '../brokers';
import { Broker, BrokerError, BrokerId } from '../brokers/broker';
import { TradingSystem } from '../types';
import { CredentialFields, field, Labelled, primary, useCredentials } from './BrokerFields';

const PERIODS: [number, string][] = [[30, 'Last 30 days'], [89, 'Last 3 months'], [180, 'Last 6 months'], [365, 'Last 12 months']];
const periodsOf = ({ historyDays }: Broker) => PERIODS.filter(([days]) => days <= historyDays);
const quiet = 'text-xs text-zinc-400 underline underline-offset-4 cursor-pointer disabled:opacity-40';

const SystemPicker: React.FC<{ systems: TradingSystem[]; value: string; onChange: (id: string) => void }> = ({ systems, value, onChange }) => (
  <Labelled label="Add trades to system">
    <select value={value} onChange={e => onChange(e.target.value)} className={field}>
      {systems.length === 0 && <option value="">Create a system first</option>}
      {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
  </Labelled>
);

/** One account that trades come from. */
const SourceRow: React.FC<{ source: SourceView; systems: TradingSystem[]; sync: BrokerSync }> = ({ source, systems, sync }) => {
  const { id, broker, account, progress, error, message, lastSync, systemId } = source;
  const [isOpen, setIsOpen] = useState(false);
  const [risk, setRisk] = useState(source.risk ? String(source.risk) : '');
  const percent = Math.round((progress ?? 0) * 100);
  const title = `${broker.name}${account === 'demo' ? ' demo' : ''}`;
  const status = progress !== null ? `Reading your trades, ${percent}%`
    : lastSync ? `Last checked ${new Date(lastSync).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' })}` : 'New closed trades appear on their own.';

  return (
    <li className="border-t border-zinc-800" aria-label={title}>
      <div className="flex items-center gap-3 p-4">
        <span className={`w-2 h-2 rounded-full shrink-0 ${error ? 'bg-rose-500' : 'bg-emerald-500'}`} />
        <div className="min-w-0 mr-auto">
          <h4 className="text-[13px] font-semibold text-zinc-100">{title}</h4>
          <p className="text-xs text-zinc-500">{status}</p>
        </div>
        <button type="button" onClick={() => setIsOpen(!isOpen)} aria-expanded={isOpen} aria-label={`Options for ${title}`} className={`${quiet} shrink-0 h-10 px-1`}>Options</button>
        <button type="button" onClick={() => void sync.sync(id)} disabled={sync.isBusy} aria-label={`Sync ${title} now`} className="grid place-items-center w-10 h-10 shrink-0 rounded-lg border border-zinc-700 text-zinc-200 cursor-pointer disabled:opacity-40">
          <RefreshCw className={`w-4 h-4 ${progress !== null ? 'animate-spin' : ''}`} />
        </button>
      </div>
      {progress !== null && <div className="h-0.5 bg-zinc-800"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${percent}%` }} /></div>}
      {(error || message) && <p role={error ? 'alert' : 'status'} className={`px-4 pb-4 text-xs leading-relaxed ${error ? 'text-rose-400' : 'text-emerald-400'}`}>{error ?? message}</p>}

      {isOpen && (
        <div className="px-4 pb-4 space-y-4">
          <div className="grid sm:grid-cols-3 gap-4">
            <SystemPicker systems={systems} value={systemId} onChange={next => sync.change(id, { systemId: next })} />
            <Labelled label="Risk per trade (optional)">
              <input type="number" inputMode="decimal" min="0" step="any" value={risk} onChange={e => { setRisk(e.target.value); sync.change(id, { risk: Number(e.target.value) > 0 ? Number(e.target.value) : undefined }); }} className={field} />
            </Labelled>
            <Labelled label="Get older trades">
              <select value="" disabled={sync.isBusy} onChange={e => void sync.sync(id, Number(e.target.value))} className={field}>
                <option value="">Choose how far back</option>
                {periodsOf(broker).map(([days, label]) => <option key={days} value={days}>{label}</option>)}
              </select>
            </Labelled>
          </div>
          <p className="text-xs text-zinc-500 leading-relaxed">Changes count for trades that are still to come in. R uses the stop loss set with your entry, or your risk per trade if there was none.</p>
          {account === 'import'
            ? <button type="button" onClick={() => void sync.disconnect(id)} className={quiet}>Disconnect</button>
            : <p className="text-xs text-zinc-500">Uses the account you connected for trading. Disconnect it under Place trades with your broker.</p>}
        </div>
      )}
    </li>
  );
};

/** Connects an account with a key that can only read. */
const ImportKeyForm: React.FC<{ broker: Broker; systems: TradingSystem[]; sync: BrokerSync; onDone: () => void }> = ({ broker, systems, sync, onDone }) => {
  const form = useCredentials(broker);
  const periods = periodsOf(broker);
  const [systemId, setSystemId] = useState(systems[0]?.id ?? '');
  const [days, setDays] = useState(89);
  const [risk, setRisk] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const site = broker.id === 'bybit' ? `${broker.regions[form.credentials.region].site}/app/user/api-management` : broker.keyPage.real;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsConnecting(true);
    try {
      await sync.connect(broker.id, form.credentials, { systemId, days, risk: Number(risk) > 0 ? Number(risk) : undefined });
      onDone();
    } catch (failure) {
      if (!(failure instanceof BrokerError)) console.error('Connecting a broker for importing failed', failure);
      setError(failure instanceof BrokerError ? failure.message : 'The key could not be saved on this device. Try again.');
      setIsConnecting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-4">
      <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">{broker.importSteps.map(step => <li key={step}>{step}</li>)}</ol>
      <a href={site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-zinc-200 underline underline-offset-4">Open {broker.name} <ExternalLink className="w-3 h-3" /></a>
      <div className="grid sm:grid-cols-2 gap-4">
        <CredentialFields broker={broker} form={form} hasRegions />
        <SystemPicker systems={systems} value={systemId} onChange={setSystemId} />
        <Labelled label="Start with">
          <select value={days} onChange={e => setDays(Number(e.target.value))} className={field}>{periods.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
        </Labelled>
        <Labelled label="Risk per trade (optional)">
          <input type="number" inputMode="decimal" min="0" step="any" value={risk} onChange={e => setRisk(e.target.value)} className={field} />
        </Labelled>
      </div>
      {error && <p role="alert" className="text-xs text-rose-400 leading-relaxed">{error}</p>}
      <p className="text-xs text-zinc-500 leading-relaxed">
        {broker.id === 'oanda' ? 'Covers every market on your OANDA account.' : 'Covers crypto futures, not spot.'} The key stays on this device, is left out of backups and is sent only to {broker.name}.
      </p>
      <button type="submit" disabled={isConnecting || sync.isBusy || !form.isComplete || !systemId} className={primary}>{isConnecting ? 'Connecting' : 'Connect and import'}</button>
    </form>
  );
};

/** Shows every account that closed trades come from on their own, and adds more. */
export const AutoImportPanel: React.FC<{ systems: TradingSystem[]; sync: BrokerSync }> = ({ systems, sync }) => {
  const { sources } = sync;
  const free = BROKERS.filter(b => !sources.some(s => s.id === `${b.id}:import`));
  const [picked, setPicked] = useState<BrokerId | ''>('');
  const broker = picked && free.some(b => b.id === picked) ? brokerOf(picked) : null;

  return (
    <section className="rounded-xl border border-zinc-800 overflow-hidden" aria-label="Import trades automatically">
      <div className="p-4">
        <h3 className="text-sm font-semibold text-zinc-100">Import trades automatically</h3>
        <p className="text-xs text-zinc-500">
          {sources.length > 0 ? 'Trades you close at these brokers appear in your journal while the app is open, also those you placed somewhere else.' : 'Connect a broker, and trades you close there appear in your journal on their own.'}
        </p>
      </div>
      {sources.length > 0 && <ul>{sources.map(source => <SourceRow key={source.id} source={source} systems={systems} sync={sync} />)}</ul>}
      {free.length > 0 && (
        <div className="p-4 space-y-4 border-t border-zinc-800">
          <Labelled label={sources.length > 0 ? 'Add another account, with a key that can only read' : 'Broker, with a key that can only read'}>
            <select value={broker?.id ?? ''} onChange={e => setPicked(e.target.value as BrokerId)} className={field}>
              <option value="">Choose a broker</option>
              {free.map(b => <option key={b.id} value={b.id}>{b.name}, {b.offers.toLowerCase()}</option>)}
            </select>
          </Labelled>
          {broker && <ImportKeyForm key={broker.id} broker={broker} systems={systems} sync={sync} onDone={() => setPicked('')} />}
        </div>
      )}
    </section>
  );
};
