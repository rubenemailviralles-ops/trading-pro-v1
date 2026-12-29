import React, { useEffect, useState } from 'react';
import { Broker, BrokerError, MAX_RISK_PERCENT, money, OrderPlan, Quote, SizedOrder, sizeOrder } from '../../brokers/broker';
import { Connection } from '../../brokers/keys';
import { BrokerTrading } from '../../useBrokerTrading';

const QUOTE_MS = 3000;

export interface BrokerOrder {
  quote: Quote | null;
  order: SizedOrder | null;
  problem: string | null;
}

/** Keeps the broker's price and the account up to date while a trade is being set up, and works out its size. */
export function useBrokerOrder(trading: BrokerTrading | null, connection: Connection, symbol: string | undefined, plan: OrderPlan | null): BrokerOrder {
  const [answer, setAnswer] = useState<{ from: string; quote: Quote | null; error: string | null } | null>(null);
  const from = `${connection}/${symbol}`; // an answer about another account must never be used
  const isNeeded = plan !== null && symbol !== undefined && trading !== null && !trading.isBusy;
  const ask = trading?.quote;

  useEffect(() => {
    if (!isNeeded || !ask) return;
    let isCurrent = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const quote = await ask(connection, symbol!);
        if (isCurrent) setAnswer({ from, quote, error: null });
      } catch (e) {
        if (!(e instanceof BrokerError)) console.error('Reading the broker failed', e);
        if (isCurrent) setAnswer({ from, quote: null, error: e instanceof BrokerError ? e.message : 'Could not read your account.' });
      }
      if (isCurrent) timer = setTimeout(refresh, QUOTE_MS);
    };
    void refresh();
    return () => { isCurrent = false; clearTimeout(timer); };
  }, [isNeeded, ask, connection, symbol, from]);

  if (!plan || answer?.from !== from) return { quote: null, order: null, problem: null };
  if (!answer?.quote) return { quote: null, order: null, problem: answer?.error ?? null };
  const sized = sizeOrder(answer.quote, plan, trading!.broker.name);
  return typeof sized === 'string' ? { quote: answer.quote, order: null, problem: sized } : { quote: answer.quote, order: sized, problem: null };
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-3"><dt className="text-zinc-500">{label}</dt><dd className="tabular-nums text-zinc-200 text-right">{children}</dd></div>
);

/** The risk to take, and what the trade then costs, before it is sent. */
export const BrokerOrderDetails: React.FC<{ broker: Broker; state: BrokerOrder; risk: string; onRisk: (risk: string) => void }> = ({ broker, state: { quote, order, problem }, risk, onRisk }) => {
  const show = (amount: number) => money(amount, quote?.currency);
  return <div className="space-y-3">
    <label className="flex items-center justify-between gap-3 text-[13px] text-zinc-200">
      Risk of account
      <span className="flex items-center gap-1.5 text-zinc-400">
        <input
          type="number" inputMode="decimal" min="0" max={MAX_RISK_PERCENT} step="0.1" value={risk} onChange={e => onRisk(e.target.value)} aria-label="Risk in percent of your account"
          className="w-20 h-9 px-2.5 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] font-medium tabular-nums text-right text-zinc-100"
        /> %
      </span>
    </label>
    {problem && <p role="alert" className="text-xs text-rose-400 leading-relaxed">{problem}</p>}
    {!quote && !problem && <p className="text-xs text-zinc-500">Reading your {broker.name} account…</p>}
    {quote && order && (
      <dl className="space-y-1.5 text-xs">
        <Row label="Loss at your stop"><b>{show(order.loss)} ({order.lossPercent.toFixed(2)}%)</b></Row>
        {order.gain !== null && <Row label="Profit at your target">{show(order.gain)}</Row>}
        {quote.takerFee > 0 && <Row label="Fee to enter">{show(order.entryFee)}</Row>}
        {quote.takerFee > 0 && <Row label="Fee at stop">{show(order.stopFee)}</Row>}
        {quote.takerFee > 0 && order.targetFee !== null && <Row label="Fee at target">{show(order.targetFee)}</Row>}
        <Row label="Size">{order.size} ({show(order.value)})</Row>
        <Row label={`${broker.name} price`}>{order.entry}</Row>
        <Row label="Account">{show(quote.equity)}</Row>
      </dl>
    )}
    {order && (
      <p className="text-xs text-zinc-500 leading-relaxed">
        {quote?.takerFee === 0 ? `${broker.name} takes its fee as the gap between its buy and sell price, which is counted here. Some account types also charge a commission, which is not.` : `Loss and profit include fees${quote?.isFeeExact ? '' : `, at ${broker.name}'s standard rate of ${broker.standardFee}`}.`} In a fast market {broker.name} can fill your stop at a worse price, so the loss can be larger.
      </p>
    )}
  </div>;
};
