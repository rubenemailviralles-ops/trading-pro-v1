import React, { useMemo } from 'react';
import { closedAt } from '../../lossLimit';
import { profitOf, startOf, tradesOf, wholeMoney } from '../../guards/prop';
import { PropAccount } from '../../guards/settings';
import { LiveTrade } from '../../types';
import { Pager, usePages } from '../Pager';
import { signedR } from '../shell/Today';

const PAGE = 10;

/** Which trades count for the account, for those that were imported or logged before it was added. */
export const TradePicker: React.FC<{ account: PropAccount; trades: LiveTrade[]; accounts: PropAccount[]; onChange: (ids: string[], change: (trade: LiveTrade) => LiveTrade) => void }> = ({ account, trades, accounts, onChange }) => {
  const since = startOf(account);
  const until = account.endedAt ?? Infinity;
  const listed = useMemo(() => trades.filter(t => t.status === 'active' ? account.status === 'active' : closedAt(t) >= since && closedAt(t) <= until).sort((a, b) => closedAt(b) - closedAt(a)), [trades, since, until, account.status]);
  const counted = useMemo(() => new Map(tradesOf(account, trades, accounts).map(o => [o.trade.id, o])), [account, trades, accounts]);
  const ownerOf = (t: LiveTrade) => (t.propAccount ? accounts.find(a => a.id === t.propAccount) : undefined);
  const free = listed.filter(t => !ownerOf(t) && !counted.has(t.id));
  const { shown, ...pages } = usePages<LiveTrade>(listed, PAGE);
  if (listed.length === 0) return <p className="text-xs text-zinc-500">There are no trades since this account started.</p>;
  return (
    <div className="space-y-3">
      {free.length > 0 && <button type="button" onClick={() => onChange(free.map(t => t.id), t => ({ ...t, propAccount: account.id }))} className="replay-button w-full">{free.length === 1 ? 'Add the trade that is in no account' : `Add all ${free.length} trades that are in no account`}</button>}
      <ul>
        {shown.map(t => {
          const count = counted.get(t.id);
          const isIn = count !== undefined;
          const owner = ownerOf(t);
          const isCopy = isIn && count.from.id !== account.id;
          const profit = t.status === 'active' || !isIn ? null : profitOf(t, count.from);
          return (
            <li key={t.id} className="alert-row">
              {/* An empty name keeps a trade out that would come in by its broker */}
              <input type="checkbox" disabled={isCopy} aria-label={`${t.pair} on ${t.date} counts for ${account.name}`} checked={isIn} onChange={() => onChange([t.id], x => ({ ...x, propAccount: isIn ? '' : account.id }))} className="accent-emerald-500 w-4 h-4 shrink-0" />
              <p><b>{t.pair} {t.status === 'active' ? 'open' : t.rMultiple === undefined ? '' : signedR(t.rMultiple)}</b>
                <small><span translate="no">{t.date}</span>{owner && owner.id !== account.id && <span translate="no">, {owner.name}</span>}{profit !== null && <span translate="no">, {wholeMoney((profit * account.size) / count!.from.size, account.currency)}</span>}</small></p>
              {/* The broker knows what a trade that came from there risked */}
              {isIn && !isCopy && t.broker === undefined && <span className="guard-number"><input
                type="number" inputMode="decimal" step="0.1" aria-label={`Risk of ${t.pair} on ${t.date} in percent`} className="maker-number" defaultValue={t.riskPercent ?? account.risk}
                onBlur={e => { const risk = Number(e.target.value); if (risk > 0 && risk <= 100) { if (risk !== (t.riskPercent ?? account.risk)) onChange([t.id], x => ({ ...x, riskPercent: risk })); } else e.target.value = String(t.riskPercent ?? account.risk); }}
              />%</span>}
            </li>
          );
        })}
      </ul>
      <Pager pages={pages} name="trades" />
    </div>
  );
};
