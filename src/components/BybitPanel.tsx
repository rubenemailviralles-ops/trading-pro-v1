import React, { useState } from 'react';
import { ExternalLink, RefreshCw } from 'lucide-react';
import { BYBIT_REGIONS, BybitRegion } from '../bybit';
import { BybitConnection, BybitSync, daysAgo } from '../bybitSync';
import { TradingSystem } from '../types';
import { localeOr } from '../i18n';

const PERIODS: [number, string][] = [[30, 'Last 30 days'], [90, 'Last 3 months'], [180, 'Last 6 months'], [365, 'Last 12 months']];

export const field = 'w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded-lg px-3 h-10';
export const primary = 'sidebar-primary h-10 px-5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

export const Labelled: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <label className="space-y-1.5">
    <span className="block text-xs text-zinc-400">{label}</span>
    {children}
  </label>
);

interface BybitPanelProps {
  systems: TradingSystem[];
  bybit: BybitSync;
}

/** Connects a Bybit account with a read-only key, and shows how its sync is doing. */
export const BybitPanel: React.FC<BybitPanelProps> = ({ systems, bybit }) => {
  const { connection, progress, error, message } = bybit;
  const [isOpen, setIsOpen] = useState(false);
  const [region, setRegion] = useState<BybitRegion>('global');
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [systemId, setSystemId] = useState(systems[0]?.id ?? '');
  const [days, setDays] = useState(90);
  const [risk, setRisk] = useState('');
  const isBusy = progress !== null;
  const percent = Math.round((progress ?? 0) * 100);

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const next: BybitConnection = {
      region, apiKey: apiKey.trim(), secret: secret.trim(), systemId, syncFrom: daysAgo(days), risk: Number(risk) > 0 ? Number(risk) : undefined,
    };
    void bybit.connect(next);
  };

  const status = isBusy
    ? `Reading your trades, ${percent}%`
    : connection?.lastSync
      ? `Last checked ${new Date(connection.lastSync).toLocaleString(localeOr('') || [], { dateStyle: 'medium', timeStyle: 'short' })}`
      : 'Import your closed trades. New ones then appear on their own.';

  return (
    <section className="rounded-xl border border-zinc-800 overflow-hidden" aria-label="Bybit">
      <div className="flex items-center gap-3 p-4">
        <span className={`w-2 h-2 rounded-full shrink-0 ${connection ? 'bg-emerald-500' : 'bg-zinc-700'}`} />
        <div className="min-w-0 mr-auto">
          <h3 className="text-sm font-semibold text-zinc-100">{connection ? 'Bybit is connected' : 'Connect Bybit'}</h3>
          <p className="text-xs text-zinc-500">{status}</p>
        </div>
        {connection ? (
          <button type="button" onClick={() => void bybit.sync()} disabled={isBusy} className={`${primary} flex items-center gap-2 shrink-0`}>
            <RefreshCw className={`w-3.5 h-3.5 ${isBusy ? 'animate-spin' : ''}`} /> Sync now
          </button>
        ) : !isOpen && (
          <button type="button" onClick={() => setIsOpen(true)} className={`${primary} shrink-0`}>Connect</button>
        )}
      </div>
      {isBusy && (
        <div className="h-0.5 bg-zinc-800"><div className="h-full bg-emerald-500 transition-all" style={{ width: `${percent}%` }} /></div>
      )}

      {(error || message) && (
        <p role={error ? 'alert' : 'status'} className={`px-4 pb-4 text-xs leading-relaxed ${error ? 'text-rose-400' : 'text-emerald-400'}`}>{error ?? message}</p>
      )}

      {connection && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-zinc-800 text-xs text-zinc-500">
          <span>New trades go to {systems.find(s => s.id === connection.systemId)?.name ?? 'a deleted system'}.</span>
          <button type="button" onClick={bybit.disconnect} className="underline underline-offset-4 cursor-pointer">Disconnect</button>
        </div>
      )}

      {!connection && isOpen && (
        <form onSubmit={submit} className="px-4 pb-4 space-y-4">
          <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">
            <li>
              Open{' '}
              <a href={`${BYBIT_REGIONS[region].site}/app/user/api-management`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-200 underline underline-offset-4">
                API management on Bybit <ExternalLink className="w-3 h-3" />
              </a>{' '}
              in a browser and create a system-generated key.
            </li>
            <li>Set it to <strong className="text-zinc-200">Read-Only</strong>, with no IP restriction, and tick Orders and Positions.</li>
            <li>Paste the key and its secret here. Bybit shows the secret only once.</li>
          </ol>
          <div className="grid sm:grid-cols-2 gap-4">
            <Labelled label="Bybit region">
              <select value={region} onChange={(e) => setRegion(e.target.value as BybitRegion)} className={field}>
                {Object.entries(BYBIT_REGIONS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
              </select>
            </Labelled>
            <Labelled label="Add trades to system">
              <select value={systemId} onChange={(e) => setSystemId(e.target.value)} className={field}>
                {systems.length === 0 && <option value="">Create a system first</option>}
                {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Labelled>
            <Labelled label="API key">
              <input value={apiKey} onChange={(e) => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} className={field} />
            </Labelled>
            <Labelled label="API secret">
              <input type="password" value={secret} onChange={(e) => setSecret(e.target.value)} autoComplete="off" className={field} />
            </Labelled>
            <Labelled label="Start with">
              <select value={days} onChange={(e) => setDays(Number(e.target.value))} className={field}>
                {PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Labelled>
            <Labelled label="Risk per trade in USD (optional)">
              <input type="number" inputMode="decimal" min="0" step="any" value={risk} onChange={(e) => setRisk(e.target.value)} className={field} />
            </Labelled>
          </div>
          <p className="text-xs text-zinc-500 leading-relaxed">
            Covers USDT and USDC futures, not spot. R uses the stop loss set with your entry, or your risk per trade if there was none.
            The key stays on this device, is left out of backups and is sent only to Bybit.
          </p>
          <button type="submit" disabled={isBusy || !apiKey.trim() || !secret.trim() || !systemId} className={primary}>{isBusy ? 'Connecting' : 'Connect and import'}</button>
        </form>
      )}
    </section>
  );
};
