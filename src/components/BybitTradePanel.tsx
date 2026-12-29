import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { BYBIT_REGIONS, BybitError, BybitRegion } from '../bybit';
import { TradeAccount } from '../bybitTrade';
import { BybitTrading } from '../useBybitTrading';
import { field, Labelled, primary } from './BybitPanel';

/** Connects the key that places trades in one account. It is another key than the one for importing, which can only read. */
const TradeAccountPanel: React.FC<{ trading: BybitTrading; account: TradeAccount }> = ({ trading, account }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [region, setRegion] = useState<BybitRegion>('global');
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const isReal = account === 'real';
  const isConnected = trading.accounts[account];
  const site = BYBIT_REGIONS[isReal ? region : 'global'].site;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsConnecting(true);
    try {
      await trading.connect(account, isReal ? region : 'global', apiKey.trim(), secret.trim());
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
    <div>
      <div className="flex items-center gap-3 p-4">
        <span className={`w-2 h-2 rounded-full shrink-0 ${isConnected ? 'bg-emerald-500' : 'bg-zinc-700'}`} />
        <div className="min-w-0 mr-auto">
          <h4 className="text-[13px] font-semibold text-zinc-100">{isReal ? 'Real account' : 'Demo account'}</h4>
          <p className="text-xs text-zinc-500">{isConnected ? 'Connected. Choose it on the live chart to trade.' : isReal ? 'Trades with your own money.' : 'Practise with Bybit\'s demo money.'}</p>
        </div>
        {isConnected
          ? <button type="button" onClick={() => void trading.disconnect(account)} className="shrink-0 text-xs text-zinc-400 underline underline-offset-4 cursor-pointer">Disconnect</button>
          : !isOpen && <button type="button" onClick={() => setIsOpen(true)} className={`${primary} shrink-0`}>Connect {account}</button>}
      </div>

      {!isConnected && isOpen && (
        <form onSubmit={submit} className="px-4 pb-4 space-y-4">
          {isReal && (
            <p className="p-3 rounded-lg border border-amber-500 text-xs leading-relaxed text-amber-400">
              Orders will use the real money in your Bybit account, and you can lose it. Try your trades on demo first. Anyone who can open this app on this device can place trades with it.
            </p>
          )}
          <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">
            <li>
              Open{' '}
              <a href={isReal ? `${site}/app/user/api-management` : site} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-200 underline underline-offset-4">{isReal ? 'API management on Bybit' : 'Bybit'} <ExternalLink className="w-3 h-3" /></a>{' '}
              {isReal ? 'and create a system-generated key with no IP restriction.' : <>on a computer, log in and switch to <strong className="text-zinc-200">Demo Trading</strong>.</>}
            </li>
            {!isReal && <li>While in demo, point at your profile picture, choose API and create a system-generated key.</li>}
            <li>Set it to <strong className="text-zinc-200">Read-Write</strong> and tick only Orders and Positions. Leave transfers and withdrawals off, or the app will refuse it.</li>
            <li>Paste the key and its secret here.</li>
          </ol>
          <div className="grid sm:grid-cols-2 gap-4">
            {isReal && (
              <Labelled label="Bybit region">
                <select value={region} onChange={e => setRegion(e.target.value as BybitRegion)} className={field}>
                  {Object.entries(BYBIT_REGIONS).map(([id, { name }]) => <option key={id} value={id}>{name}</option>)}
                </select>
              </Labelled>
            )}
            <Labelled label={isReal ? 'Real API key' : 'Demo API key'}>
              <input value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} className={field} />
            </Labelled>
            <Labelled label={isReal ? 'Real API secret' : 'Demo API secret'}>
              <input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="off" className={field} />
            </Labelled>
          </div>
          {error && <p role="alert" className="text-xs text-rose-400 leading-relaxed">{error}</p>}
          <p className="text-xs text-zinc-500 leading-relaxed">The secret is locked into this device: the app can sign orders with it, but nobody can read it back. It is left out of backups.</p>
          <button type="submit" disabled={isConnecting || !apiKey.trim() || !secret.trim()} className={primary}>{isConnecting ? 'Connecting' : isReal ? 'Connect real account' : 'Connect'}</button>
        </form>
      )}
    </div>
  );
};

export const BybitTradePanel: React.FC<{ trading: BybitTrading }> = ({ trading }) => (
  <section className="rounded-xl border border-zinc-800 overflow-hidden" aria-label="Trade on Bybit">
    <div className="px-4 pt-4">
      <h3 className="text-sm font-semibold text-zinc-100">Place trades on Bybit</h3>
      <p className="text-xs text-zinc-500">Send trades from the live chart, sized to your risk. Open trades stay open on Bybit if you disconnect.</p>
    </div>
    <TradeAccountPanel trading={trading} account="demo" />
    <div className="border-t border-zinc-800"><TradeAccountPanel trading={trading} account="real" /></div>
  </section>
);
