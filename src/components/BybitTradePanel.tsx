import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { BybitError } from '../bybit';
import { BybitTrading } from '../useBybitTrading';
import { field, Labelled, primary } from './BybitPanel';

/** Connects the key that places trades. It is another key than the one for importing, which can only read. */
export const BybitTradePanel: React.FC<{ trading: BybitTrading }> = ({ trading }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsConnecting(true);
    try {
      await trading.connect('demo', 'global', apiKey.trim(), secret.trim());
      setApiKey('');
      setSecret('');
      setIsOpen(false);
    } catch (failure) {
      if (!(failure instanceof BybitError)) console.error('Connecting to Bybit failed', failure);
      setError(failure instanceof BybitError ? failure.message : 'The key could not be saved on this device. Try again.');
    } finally {
      setIsConnecting(false);
    }
  };

  return (
    <section className="rounded-xl border border-zinc-800 overflow-hidden" aria-label="Trade on Bybit">
      <div className="flex items-center gap-3 p-4">
        <span className={`w-2 h-2 rounded-full shrink-0 ${trading.account ? 'bg-emerald-500' : 'bg-zinc-700'}`} />
        <div className="min-w-0 mr-auto">
          <h3 className="text-sm font-semibold text-zinc-100">{trading.account ? 'Trading on Bybit demo' : 'Place trades on Bybit'}</h3>
          <p className="text-xs text-zinc-500">{trading.account ? 'Buy and Sell on the live chart now send demo orders.' : 'Send trades from the live chart, sized to your risk. Demo money only for now.'}</p>
        </div>
        {!trading.account && !isOpen && <button type="button" onClick={() => setIsOpen(true)} className={`${primary} shrink-0`}>Connect demo</button>}
      </div>

      {trading.account && (
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 border-t border-zinc-800 text-xs text-zinc-500">
          <span>Trades that are open stay open on Bybit if you disconnect.</span>
          <button type="button" onClick={() => void trading.disconnect()} className="underline underline-offset-4 cursor-pointer">Disconnect</button>
        </div>
      )}

      {!trading.account && isOpen && (
        <form onSubmit={submit} className="px-4 pb-4 space-y-4">
          <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">
            <li>
              Open{' '}
              <a href="https://www.bybit.com" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-200 underline underline-offset-4">Bybit <ExternalLink className="w-3 h-3" /></a>{' '}
              on a computer, log in and switch to <strong className="text-zinc-200">Demo Trading</strong>.
            </li>
            <li>While in demo, point at your profile picture, choose API and create a system-generated key.</li>
            <li>Set it to <strong className="text-zinc-200">Read-Write</strong> and tick only Orders and Positions. Leave transfers and withdrawals off, or the app will refuse it.</li>
            <li>Paste the key and its secret here.</li>
          </ol>
          <div className="grid sm:grid-cols-2 gap-4">
            <Labelled label="Demo API key">
              <input value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} className={field} />
            </Labelled>
            <Labelled label="Demo API secret">
              <input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="off" className={field} />
            </Labelled>
          </div>
          {error && <p role="alert" className="text-xs text-rose-400 leading-relaxed">{error}</p>}
          <p className="text-xs text-zinc-500 leading-relaxed">The secret is locked into this device: the app can sign orders with it, but nobody can read it back. It is left out of backups.</p>
          <button type="submit" disabled={isConnecting || !apiKey.trim() || !secret.trim()} className={primary}>{isConnecting ? 'Connecting' : 'Connect'}</button>
        </form>
      )}
    </section>
  );
};
