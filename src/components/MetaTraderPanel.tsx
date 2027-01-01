import React, { useState } from 'react';
import { Check, Copy, Download } from 'lucide-react';
import { MetaTraderSync } from '../metatrader';
import { TradingSystem } from '../types';
import { field, Labelled, primary } from './BrokerFields';

const PERIODS: [number, string][] = [[0, 'New trades only'], [30, 'Last 30 days'], [90, 'Last 3 months'], [365, 'Last 12 months']];
const quiet = 'text-xs text-zinc-400 underline underline-offset-4 cursor-pointer';

const CopyRow: React.FC<{ label: string; value: string }> = ({ label, value }) => {
  const [isCopied, setIsCopied] = useState(false);
  const copy = () => navigator.clipboard.writeText(value).then(() => setIsCopied(true), () => undefined);
  return (
    <div className="flex items-end gap-2">
      <div className="flex-1 min-w-0"><Labelled label={label}><input readOnly value={value} onFocus={e => e.target.select()} className={field} /></Labelled></div>
      <button type="button" onClick={copy} aria-label={`Copy ${label.toLowerCase()}`} className="grid place-items-center w-10 h-10 shrink-0 rounded-lg border border-zinc-700 text-zinc-200 cursor-pointer">
        {isCopied ? <Check className="w-4 h-4 text-emerald-400" /> : <Copy className="w-4 h-4" />}
      </button>
    </div>
  );
};

interface MetaTraderPanelProps {
  systems: TradingSystem[];
  sync: MetaTraderSync;
  /** Where the add-on sends the trades, and the public key of that storage. */
  address: string;
  publicKey: string;
}

/** Connects MetaTrader through a small add-on that runs inside it. */
export const MetaTraderPanel: React.FC<MetaTraderPanelProps> = ({ systems, sync, address, publicKey }) => {
  const { link } = sync;
  const [version, setVersion] = useState<4 | 5>(5);
  const [systemId, setSystemId] = useState(systems[0]?.id ?? '');
  const [days, setDays] = useState(90);
  const [risk, setRisk] = useState('');
  const [isBusy, setIsBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);
  const [showsSteps, setShowsSteps] = useState(false);
  const isOpen = link && (!link.seenAt || showsSteps);
  const error = failed ?? sync.error;

  const attempt = async (work: () => Promise<void>) => {
    setFailed(null);
    setIsBusy(true);
    try {
      await work();
    } catch (e) {
      console.error('Connecting MetaTrader failed', e);
      setFailed('That did not work. Check your connection and try again.');
    } finally {
      setIsBusy(false);
    }
  };
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    void attempt(() => sync.connect({ systemId, risk: Number(risk) > 0 ? Number(risk) : undefined, from: Date.now() - days * 86_400_000 }));
  };

  return (
    <section className="rounded-xl border border-zinc-800 overflow-hidden" aria-label="MetaTrader">
      <div className="flex items-center gap-3 p-4">
        <span className={`w-2 h-2 rounded-full shrink-0 ${link?.seenAt ? 'bg-emerald-500' : link ? 'bg-amber-500' : 'bg-zinc-700'}`} />
        <div className="min-w-0 mr-auto">
          <h3 className="text-sm font-semibold text-zinc-100">MetaTrader 4 and 5</h3>
          <p className="text-xs text-zinc-500">{link?.seenAt ? 'Connected. Closed trades come in while MetaTrader is open on your computer.' : link ? 'Waiting for the add-on. Follow the steps below on your computer.' : 'A free add-on sends your closed trades to the app. It cannot trade.'}</p>
        </div>
        {link?.seenAt && <button type="button" onClick={() => setShowsSteps(!showsSteps)} aria-expanded={showsSteps} className={`${quiet} shrink-0 h-10 px-1`}>Options</button>}
      </div>
      {error && <p role="alert" className="px-4 pb-4 text-xs text-rose-400 leading-relaxed">{error}</p>}

      {!link && (
        <form onSubmit={submit} className="px-4 pb-4 space-y-4">
          <div className="grid sm:grid-cols-3 gap-4">
            <Labelled label="Add trades to system">
              <select value={systemId} onChange={e => setSystemId(e.target.value)} className={field}>
                {systems.length === 0 && <option value="">Create a system first</option>}
                {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
              </select>
            </Labelled>
            <Labelled label="Start with">
              <select value={days} onChange={e => setDays(Number(e.target.value))} className={field}>{PERIODS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>
            </Labelled>
            <Labelled label="Risk per trade (optional)">
              <input type="number" inputMode="decimal" min="0" step="any" value={risk} onChange={e => setRisk(e.target.value)} className={field} />
            </Labelled>
          </div>
          <button type="submit" disabled={isBusy || !systemId} className={primary}>{isBusy ? 'Connecting' : 'Connect MetaTrader'}</button>
        </form>
      )}

      {isOpen && (
        <div className="px-4 pb-4 space-y-4">
          <div className="flex flex-wrap items-center gap-2" role="group" aria-label="MetaTrader version">
            {([5, 4] as const).map(v => (
              <button key={v} type="button" aria-pressed={version === v} onClick={() => setVersion(v)} className={`h-10 px-4 rounded-lg border text-xs font-semibold cursor-pointer ${version === v ? 'border-emerald-500 text-zinc-100' : 'border-zinc-700 text-zinc-400'}`}>MetaTrader {v}</button>
            ))}
            <a href={`metatrader/TradingPro.mq${version}`} download className={`${primary} inline-flex items-center gap-2`}><Download className="w-3.5 h-3.5" /> Download add-on</a>
          </div>
          <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">
            <li>In MetaTrader, choose File, Open Data Folder. Put the add-on in MQL{version}, Experts.</li>
            <li>Double-click it there, and press Compile in the window that opens.</li>
            <li>Back in MetaTrader, choose Tools, Options, Expert Advisors. Tick Allow WebRequest for listed URL and add the address below.</li>
            <li>Right-click Expert Advisors in the Navigator and choose Refresh. Drag TradingPro onto any chart, and paste the address and the code under Inputs.</li>
          </ol>
          <CopyRow label="Address" value={address} />
          <CopyRow label="Code" value={`${publicKey}|${link.code}`} />
          <p className="text-xs text-zinc-500 leading-relaxed">Keep the code to yourself. Whoever has it can add trades to your journal, but cannot see or trade anything.</p>
          <button type="button" disabled={isBusy} onClick={() => void attempt(sync.disconnect)} className={quiet}>Disconnect</button>
        </div>
      )}
    </section>
  );
};
