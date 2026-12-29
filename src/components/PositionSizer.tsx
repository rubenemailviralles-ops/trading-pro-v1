import React, { useState } from 'react';
import { positionSize } from '../analytics';
import { saveSetting, useSettingsChanged } from '../storage';

interface PositionSizerProps {
  pair: string;
  entryPrice: string;
  stopLoss: string;
  takeProfit: string;
  riskPerTrade: number | '';
}

const format = (value: number, digits = 2) => value.toLocaleString('en-US', { maximumFractionDigits: digits });

/** Works out how much to buy or sell so the stop loss costs the chosen risk. */
export const PositionSizer: React.FC<PositionSizerProps> = ({ pair, entryPrice, stopLoss, takeProfit, riskPerTrade }) => {
  const [balance, setBalance] = useState(() => localStorage.getItem('account_balance') ?? '');
  useSettingsChanged(['account_balance'], () => setBalance(localStorage.getItem('account_balance') ?? ''));
  const size = positionSize(
    parseFloat(balance), Number(riskPerTrade), parseFloat(entryPrice), parseFloat(stopLoss),
    takeProfit.trim() === '' ? undefined : parseFloat(takeProfit),
  );
  const [base, quote] = pair.trim().toUpperCase().split('/');
  const isForex = /^[A-Z]{3}$/.test(base) && /^[A-Z]{3}$/.test(quote ?? '') && !/^(XAU|XAG|BTC|ETH|SOL|XRP|LTC|BNB|ADA)$/.test(base);

  return (
    <div className="@container md:col-span-3 rounded-lg border border-zinc-800 bg-zinc-950/40 p-3">
      <div className="grid grid-cols-2 @xl:grid-cols-4 gap-3 items-end">
        <div>
          <label htmlFor="account-balance" className="block text-xs text-zinc-400 mb-1">Account balance{quote ? ` (${quote})` : ''}</label>
          <input
            id="account-balance"
            type="number"
            min="0"
            value={balance}
            onChange={(e) => {
              setBalance(e.target.value);
              saveSetting('account_balance', e.target.value);
            }}
            placeholder="e.g. 10000"
            className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2"
          />
        </div>
        <div>
          <span className="block text-xs text-zinc-400">Risk ({riskPerTrade || 0}%)</span>
          <span className="text-sm font-semibold text-zinc-100 tabular-nums">{size ? format(size.riskAmount) : '–'}</span>
        </div>
        <div>
          <span className="block text-xs text-zinc-400">Position size</span>
          <span className="text-sm font-semibold text-zinc-100 tabular-nums">
            {size ? (isForex ? `${format(size.units / 100_000)} lots` : `${format(size.units, 4)} units`) : '–'}
          </span>
        </div>
        <div>
          <span className="block text-xs text-zinc-400">Reward to risk</span>
          <span className="text-sm font-semibold text-zinc-100 tabular-nums">{size?.rewardRisk ? `${size.rewardRisk.toFixed(2)} : 1` : '–'}</span>
        </div>
      </div>
      <p className="mt-2 text-xs text-zinc-500">
        {size
          ? `Assumes a one-point move earns 1 ${quote || 'unit of currency'} per unit. Check contract size with your broker.`
          : 'Fill in balance, entry and stop loss to see your position size.'}
      </p>
    </div>
  );
};
