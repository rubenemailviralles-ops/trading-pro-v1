import React, { useDeferredValue, useMemo } from 'react';
import { bestRisk, byRisk, FUNDED_DAYS, simulate, StartPoint } from '../../guards/chances';
import { PropState, wholeMoney } from '../../guards/prop';
import { MoneyEntry, PropAccount, saveGuard, readGuards } from '../../guards/settings';
import { LiveTrade, TradingSystem } from '../../types';
import { Panel, percentText, ResultPicker, useResultSets } from './results';

const startPoint = (account: PropAccount, state: PropState, now: number): StartPoint => {
  const share = (money: number) => (money * 100) / account.size;
  const floor = state.curve[state.curve.length - 1].floor;
  return {
    profit: share(state.balance - account.size), high: floor === null || account.totalLossMode === 'fixed' ? Math.max(0, share(state.balance - account.size)) : share(floor - account.size) + account.totalLoss,
    days: state.tradingDays, bestDay: share(state.bestDay), daysLeft: state.endsAt === null ? null : Math.max(0, Math.round(((state.endsAt - now) / 86_400_000) * (5 / 7))),
  };
};

/** How often this account would make it from here with the trader's own results, and which risk does best. */
export const Chances: React.FC<{ account: PropAccount; state: PropState; trades: LiveTrade[]; systems: TradingSystem[]; money: MoneyEntry[] }> = ({ account, state, trades, systems, money }) => {
  const source = useResultSets(trades, systems);
  const input = useDeferredValue(useMemo(() => ({ account, state, days: source.chosen?.days }), [account, state, source.chosen]));
  const result = useMemo(() => {
    const { account, state, days } = input;
    if (!days) return null;
    const from = startPoint(account, state, Date.now());
    const list = byRisk(account, days, { stopAt: account.stopAt, from });
    return { now: simulate(account, days, { risk: account.risk, stopAt: account.stopAt, from }), list, best: bestRisk(list) };
  }, [input]);
  const goal = account.target > 0 ? 'Chance to pass from here' : 'Chance to keep this account';
  const fee = money.filter(m => m.accountId === account.id && m.kind === 'fee').reduce((sum, m) => sum + m.amount, 0);
  const setRisk = (risk: number) => saveGuard('prop', { accounts: readGuards().prop.accounts.map(a => (a.id === account.id ? { ...a, risk } : a)) });
  const most = result ? Math.max(0.01, ...result.list.map(l => l.chance.passed)) : 1;

  return (
    <Panel title={goal} note={account.target > 0 ? 'Your own trading days, drawn at random 1,000 times and run through the rules.' : `For the next ${FUNDED_DAYS} trading days, from your own results.`}>
      <ResultPicker {...source} />
      {result && <>
        <p className="prop-chance"><b className="figure">{percentText(result.now.passed)}</b><span>{`at ${account.risk}% a trade`}</span></p>
        <div className="prop-odds" aria-hidden="true">
          <span className="is-passed" style={{ flexGrow: result.now.passed }} /><span className="is-daily" style={{ flexGrow: result.now.daily }} /><span className="is-total" style={{ flexGrow: result.now.total }} /><span className="is-open" style={{ flexGrow: result.now.open }} />
        </div>
        <ul className="prop-legend">
          {result.now.daily > 0 && <li className="is-daily">{`Lost to the daily limit: ${percentText(result.now.daily)}`}</li>}
          {result.now.total > 0 && <li className="is-total">{`Lost to the total limit: ${percentText(result.now.total)}`}</li>}
          {result.now.open > 0 && <li className="is-open">{`Still not done in time: ${percentText(result.now.open)}`}</li>}
          {account.target > 0 && result.now.days !== null && result.now.days > 0 && <li className="is-passed">{result.now.days === 1 ? 'Passed after about 1 trading day' : `Passed after about ${result.now.days} trading days`}</li>}
        </ul>
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-zinc-300">Which risk does best</h4>
          <ul className="prop-risks">
            {result.list.map(({ risk, chance }) => (
              <li key={risk} className={risk === result.best.risk && result.best.chance.passed > 0 ? 'is-best' : ''}>
                <span>{risk}%</span><div><i style={{ width: `${(chance.passed / most) * 100}%` }} /></div><b>{percentText(chance.passed)}</b>
              </li>
            ))}
          </ul>
          {result.best.chance.passed === 0 ? <p className="text-[13px] text-zinc-400">These results do not pass at any risk. Work on the system before you pay for another challenge.</p>
            : result.best.risk !== account.risk && result.best.chance.passed > result.now.passed + 0.02
              ? <button type="button" onClick={() => setRisk(result.best.risk)} className="replay-button">{`Use ${result.best.risk}% for new trades`}</button>
              : <p className="text-[13px] text-zinc-400">Your risk is about as good as it gets.</p>}
        </div>
        {fee > 0 && account.target > 0 && result.now.passed >= 0.01 && <p className="text-[13px] text-zinc-400">{`At this chance, passing this step costs about ${wholeMoney(fee / result.now.passed, account.currency)} in fees on average.`}</p>}
        <p className="text-xs text-zinc-500">This is an estimate. It counts closed results only, and your next trades can differ from your last ones.</p>
      </>}
    </Panel>
  );
};
