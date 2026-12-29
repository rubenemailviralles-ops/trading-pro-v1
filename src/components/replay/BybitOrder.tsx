import React, { useEffect, useState } from 'react';
import { BybitError } from '../../bybit';
import { dollars, MAX_RISK_PERCENT, OrderPlan, Quote, SizedOrder, sizeOrder, TradeAccount } from '../../bybitTrade';
import { BybitTrading } from '../../useBybitTrading';

const QUOTE_MS = 3000;

export interface BybitOrder {
  quote: Quote | null;
  order: SizedOrder | null;
  problem: string | null;
}

/** Keeps Bybit's price and the account up to date while a trade is being set up, and works out its size. */
export function useBybitOrder(trading: BybitTrading | null, account: TradeAccount, symbol: string | undefined, plan: OrderPlan | null): BybitOrder {
  const [answer, setAnswer] = useState<{ from: string; quote: Quote | null; error: string | null } | null>(null);
  const from = `${account}/${symbol}`; // an answer about the other account must never be used
  const isNeeded = plan !== null && symbol !== undefined && trading !== null && !trading.isBusy;
  const ask = trading?.quote;

  useEffect(() => {
    if (!isNeeded || !ask) return;
    let isCurrent = true;
    let timer: ReturnType<typeof setTimeout>;
    const refresh = async () => {
      try {
        const quote = await ask(account, symbol!);
        if (isCurrent) setAnswer({ from, quote, error: null });
      } catch (e) {
        if (!(e instanceof BybitError)) console.error('Reading Bybit failed', e);
        if (isCurrent) setAnswer({ from, quote: null, error: e instanceof BybitError ? e.message : 'Could not read your Bybit account.' });
      }
      if (isCurrent) timer = setTimeout(refresh, QUOTE_MS);
    };
    void refresh();
    return () => { isCurrent = false; clearTimeout(timer); };
  }, [isNeeded, ask, account, symbol, from]);

  if (!plan || answer?.from !== from) return { quote: null, order: null, problem: null };
  if (!answer?.quote) return { quote: null, order: null, problem: answer?.error ?? null };
  const sized = sizeOrder(answer.quote, plan);
  return typeof sized === 'string' ? { quote: answer.quote, order: null, problem: sized } : { quote: answer.quote, order: sized, problem: null };
}

const Row: React.FC<{ label: string; children: React.ReactNode }> = ({ label, children }) => (
  <div className="flex justify-between gap-3"><dt className="text-zinc-500">{label}</dt><dd className="tabular-nums text-zinc-200 text-right">{children}</dd></div>
);

/** The risk to take, and what the trade then costs, before it is sent. */
export const BybitOrderDetails: React.FC<{ state: BybitOrder; risk: string; onRisk: (risk: string) => void }> = ({ state: { quote, order, problem }, risk, onRisk }) => (
  <div className="space-y-3">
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
    {!quote && !problem && <p className="text-xs text-zinc-500">Reading your Bybit account…</p>}
    {quote && order && (
      <dl className="space-y-1.5 text-xs">
        <Row label="Loss at your stop"><b>{dollars(order.loss)} ({order.lossPercent.toFixed(2)}%)</b></Row>
        {order.gain !== null && <Row label="Profit at your target">{dollars(order.gain)}</Row>}
        <Row label="Fee to enter">{dollars(order.entryFee)}</Row>
        <Row label="Fee at stop">{dollars(order.stopFee)}</Row>
        {order.targetFee !== null && <Row label="Fee at target">{dollars(order.targetFee)}</Row>}
        <Row label="Size">{order.size} ({dollars(order.value)})</Row>
        <Row label="Bybit price">{order.entry}</Row>
        <Row label="Account">{dollars(quote.equity)}</Row>
      </dl>
    )}
    {order && (
      <p className="text-xs text-zinc-500 leading-relaxed">
        Loss and profit include fees{quote?.isFeeExact ? '' : ', at Bybit\'s standard rate of 0.055%'}. In a fast market Bybit can fill your stop at a worse price, so the loss can be larger.
      </p>
    )}
  </div>
);
