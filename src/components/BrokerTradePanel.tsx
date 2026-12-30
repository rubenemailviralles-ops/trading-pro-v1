import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { BROKERS, brokerOf } from '../brokers';
import { Broker, BrokerError, BrokerId, TradeAccount } from '../brokers/broker';
import { connectionOf, partsOf } from '../brokers/keys';
import { BrokerTrading } from '../useBrokerTrading';
import { field, Labelled, primary } from './BybitPanel';

/** Connects the key that places trades in one account. */
const TradeAccountPanel: React.FC<{ trading: BrokerTrading; broker: Broker; account: TradeAccount }> = ({ trading, broker, account }) => {
  const [isOpen, setIsOpen] = useState(false);
  const [region, setRegion] = useState(Object.keys(broker.regions)[0]);
  const [apiKey, setApiKey] = useState('');
  const [secret, setSecret] = useState('');
  const [passphrase, setPassphrase] = useState('');
  const [accountId, setAccountId] = useState('');
  const [isConnecting, setIsConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { name, labels } = broker;
  const isReal = account === 'real';
  const connection = connectionOf(broker.id, account);
  const isConnected = trading.connected.has(connection);
  const hasRegions = Object.keys(broker.regions).length > 1 && (isReal || broker.demoHasRegions);
  const isComplete = apiKey.trim() && (!labels.secret || secret.trim()) && (!labels.passphrase || passphrase);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setIsConnecting(true);
    try {
      await trading.connect(broker.id, account, { region, apiKey: apiKey.trim(), secret: secret.trim(), passphrase, accountId: accountId.trim() });
      setApiKey('');
      setSecret('');
      setPassphrase('');
      setIsOpen(false);
    } catch (failure) {
      if (!(failure instanceof BrokerError)) console.error('Connecting to a broker failed', failure);
      setError(failure instanceof BrokerError ? failure.message : 'The key could not be saved on this device. Try again.');
    } finally {
      setIsConnecting(false);
    }
  };

  const about = isConnected ? 'Connected. Choose it on the live chart to trade.'
    : isReal ? 'Trades with your own money.' : `Practise with ${name}'s demo money.`;

  return (
    <div>
      <div className="flex items-center gap-3 p-4">
        <span className={`w-2 h-2 rounded-full shrink-0 ${isConnected ? 'bg-emerald-500' : 'bg-zinc-700'}`} />
        <div className="min-w-0 mr-auto">
          <h4 className="text-[13px] font-semibold text-zinc-100">{isReal ? 'Real account' : 'Demo account'}</h4>
          <p className="text-xs text-zinc-500">{about}</p>
        </div>
        {isConnected
          ? <button type="button" onClick={() => void trading.disconnect(connection)} className="shrink-0 text-xs text-zinc-400 underline underline-offset-4 cursor-pointer">Disconnect</button>
          : !isOpen && <button type="button" onClick={() => setIsOpen(true)} className={`${primary} shrink-0`}>Connect {account}</button>}
      </div>

      {!isConnected && isOpen && (
        <form onSubmit={submit} className="px-4 pb-4 space-y-4">
          {isReal && (
            <p className="p-3 rounded-lg border border-amber-500 text-xs leading-relaxed text-amber-400">
              Orders will use the real money in your {name} account, and you can lose it. Try your trades on demo first. Anyone who can open this app on this device can place trades with it.
              {!broker.sendsStopWithEntry && ` ${name} takes your stop just after the trade opens, not together with it. If your connection drops in between, the trade has no stop until you open the app again.`}
              {!broker.seesWithdrawals.real && ` The app cannot see whether a ${name} key may withdraw, so make sure that yours may not.`}
            </p>
          )}
          <ol className="list-decimal pl-4 space-y-1 text-xs text-zinc-400 leading-relaxed">
            {broker.steps[account].map(step => <li key={step}>{step}</li>)}
          </ol>
          <a href={broker.keyPage[account]} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-zinc-200 underline underline-offset-4">Open {name} <ExternalLink className="w-3 h-3" /></a>
          <div className="grid sm:grid-cols-2 gap-4">
            {hasRegions && (
              <Labelled label={`${name} region`}>
                <select value={region} onChange={e => setRegion(e.target.value)} className={field}>
                  {Object.keys(broker.regions).map(id => <option key={id} value={id}>{broker.regions[id].name}</option>)}
                </select>
              </Labelled>
            )}
            <Labelled label={`${isReal ? 'Real' : 'Demo'} ${labels.apiKey}`}>
              <input type={labels.secret ? 'text' : 'password'} value={apiKey} onChange={e => setApiKey(e.target.value)} autoComplete="off" spellCheck={false} className={field} />
            </Labelled>
            {labels.secret && (
              <Labelled label={`${isReal ? 'Real' : 'Demo'} ${labels.secret}`}>
                <input type="password" value={secret} onChange={e => setSecret(e.target.value)} autoComplete="off" className={field} />
              </Labelled>
            )}
            {labels.passphrase && (
              <Labelled label={labels.passphrase}>
                <input type="password" value={passphrase} onChange={e => setPassphrase(e.target.value)} autoComplete="off" className={field} />
              </Labelled>
            )}
            {labels.accountId && (
              <Labelled label={labels.accountId}>
                <input type="text" value={accountId} onChange={e => setAccountId(e.target.value)} autoComplete="off" spellCheck={false} className={field} />
              </Labelled>
            )}
          </div>
          {error && <p role="alert" className="text-xs text-rose-400 leading-relaxed">{error}</p>}
          <p className="text-xs text-zinc-500 leading-relaxed">
            {labels.secret
              ? 'The secret is locked into this device: the app can sign orders with it, but nobody can read it back. It is left out of backups.'
              : 'The token stays on this device, is left out of backups and is sent only to the broker. Do not connect it on a device that others use.'}
          </p>
          <button type="submit" disabled={isConnecting || !isComplete} className={primary}>{isConnecting ? 'Connecting' : isReal ? 'Connect real account' : 'Connect'}</button>
        </form>
      )}
    </div>
  );
};

/** Picks the broker that new trades go to, and connects its accounts. */
export const BrokerTradePanel: React.FC<{ trading: BrokerTrading }> = ({ trading }) => {
  const { broker, connected } = trading;
  const others = [...new Set([...connected].map(c => partsOf(c)[0]))].filter(id => id !== broker.id).map(id => brokerOf(id).name);
  return (
    <section className="rounded-xl border border-zinc-800 overflow-hidden" aria-label="Trade with a broker">
      <div className="p-4 space-y-3 border-b border-zinc-800">
        <div>
          <h3 className="text-sm font-semibold text-zinc-100">Place trades with your broker</h3>
          <p className="text-xs text-zinc-500">Send trades from the live chart, sized to your risk. Open trades stay open at the broker if you disconnect.</p>
        </div>
        <Labelled label="Broker">
          <select value={broker.id} onChange={e => trading.choose(e.target.value as BrokerId)} className={field}>
            {BROKERS.map(b => <option key={b.id} value={b.id}>{b.name}, {b.offers.toLowerCase()}</option>)}
          </select>
        </Labelled>
        {others.length > 0 && <p className="text-xs text-zinc-500">Also connected: {others.join(', ')}. The app keeps following trades that are open there.</p>}
      </div>
      <TradeAccountPanel key={`${broker.id}-demo`} trading={trading} broker={broker} account="demo" />
      <div className="border-t border-zinc-800"><TradeAccountPanel key={`${broker.id}-real`} trading={trading} broker={broker} account="real" /></div>
    </section>
  );
};
