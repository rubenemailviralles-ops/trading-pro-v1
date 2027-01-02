import React, { useState } from 'react';
import { wholeMoney } from '../../guards/prop';
import { programOf, PROGRAMS_CHECKED, PROP_PROGRAMS } from '../../guards/programs';
import { isFunded, PROP_ZONES, PropAccount, TotalLossMode } from '../../guards/settings';
import { withProgram } from '../../guards/steps';

const MODES: [TotalLossMode, string][] = [
  ['fixed', 'Stays where it is'], ['daily', 'Follows your highest day-end balance'], ['daily-to-start', 'Follows day ends up to your starting size'],
  ['always', 'Follows every new high'], ['always-to-start', 'Follows new highs up to your starting size'],
];
const CURRENCIES = ['USD', 'EUR', 'GBP', 'CHF', 'CAD', 'AUD', 'JPY'];
const MOST_COPIES = 20;

const Line: React.FC<{ label: string; hint?: string; children: React.ReactNode }> = ({ label, hint, children }) => (
  <label className="guard-line"><span>{label}{hint && <small>{hint}</small>}</span>{children}</label>
);

const NUMBERS = ['size', 'risk', 'target', 'dailyLoss', 'totalLoss', 'lockAbove', 'minDays', 'dayProfit', 'bestDay', 'maxDays', 'newsMinutes', 'stopAt', 'startBalance'] as const;
type NumberName = typeof NUMBERS[number];
type Draft = Omit<PropAccount, NumberName> & Record<NumberName, string>;
const toDraft = (account: PropAccount): Draft => ({ ...account, ...Object.fromEntries(NUMBERS.map(name => [name, String(account[name])])) as Record<NumberName, string> });
const RANGES: Record<NumberName, [min: number, max: number, name: string]> = {
  size: [1, 1e12, 'The size'], risk: [0.01, 10, 'The risk of a trade'], target: [0, 1000, 'The profit target'], dailyLoss: [0, 100, 'The daily loss limit'], totalLoss: [0, 100, 'The total loss limit'],
  lockAbove: [0, 100, 'The point where the line stops'], minDays: [0, 365, 'The number of trading days'], dayProfit: [0, 100, 'The profit of a day that counts'], bestDay: [0, 100, 'The best day rule'],
  maxDays: [0, 3650, 'The time for the target'], newsMinutes: [0, 120, 'The time around news'], stopAt: [10, 100, 'Your own stop'], startBalance: [0, 1e12, 'The balance'],
};

export interface FormExtras { copies: number; fee: number }
interface AccountFormProps {
  account: PropAccount;
  isNew: boolean;
  /** Broker connections that trades came from, as key and name. */
  sources: [string, string][];
  /** Other accounts that this one can copy, as group and name. */
  leaders: [string, string][];
  onSave: (account: PropAccount, extras: FormExtras) => void;
  onCancel: () => void;
}

export const AccountForm: React.FC<AccountFormProps> = ({ account, isNew, sources, leaders, onSave, onCancel }) => {
  const [draft, setDraft] = useState(() => toDraft(account));
  const [copies, setCopies] = useState('1');
  const [fee, setFee] = useState('');
  const [problem, setProblem] = useState<string | null>(null);
  const program = programOf(draft.programId);
  const set = (change: Partial<Draft>) => { setProblem(null); setDraft(d => ({ ...d, ...change })); };
  const size = Number(draft.size) || 0;
  const pick = (programId: string | null, nextSize: number, step: number) => {
    setProblem(null);
    setDraft(d => {
      // Another size or step of the same challenge keeps a name that the trader typed
      const next = withProgram({ ...d, ...Object.fromEntries(NUMBERS.map(n => [n, Number(d[n])])) } as PropAccount, programId, nextSize, step);
      return toDraft(next);
    });
  };
  const pickProgram = (id: string) => {
    const next = programOf(id);
    pick(next?.id ?? null, next && next.sizes.length > 0 && !next.sizes.includes(size) ? next.sizes.find(s => s === 50_000) ?? next.sizes[0] : size || 100_000, draft.step);
  };
  const number = (name: NumberName, unit: string, label: string, inMoney = false) => (
    <span className="guard-number">
      {inMoney && Number(draft[name]) > 0 && <span className="tabular-nums">{wholeMoney((size * Number(draft[name])) / 100, draft.currency)}</span>}
      <input type="number" inputMode="decimal" step="any" aria-label={label} className="maker-number" value={draft[name]} onChange={e => set({ [name]: e.target.value })} />{unit}
    </span>
  );
  const save = (e: React.FormEvent) => {
    e.preventDefault();
    const numbers = {} as Record<NumberName, number>;
    for (const name of NUMBERS) {
      const value = draft[name].trim() === '' ? NaN : Number(draft[name]);
      const [min, max, text] = RANGES[name];
      if (!(value >= min && value <= max)) return setProblem(`${text} must be a number from ${min} to ${max.toLocaleString('en-US')}.`);
      numbers[name] = value;
    }
    if (numbers.dailyLoss === 0 && numbers.totalLoss === 0) return setProblem('Enter a daily or a total loss limit, so there is something to stay within.');
    if (!draft.since) return setProblem('Choose the day that the account starts.');
    const count = Number(copies);
    if (isNew && !(Number.isInteger(count) && count >= 1 && count <= MOST_COPIES)) return setProblem(`You can add 1 to ${MOST_COPIES} accounts at once.`);
    if (fee.trim() !== '' && !(Number(fee) >= 0)) return setProblem('The fee must be a number, or empty.');
    onSave(
      { ...draft, ...numbers, name: draft.name.trim() || 'My prop account', firm: draft.firm.trim() || 'My firm', startedAt: draft.since === account.since ? account.startedAt : null },
      { copies: isNew ? count : 1, fee: isNew ? Number(fee) || 0 : 0 },
    );
  };
  const isCustomSize = !program || program.sizes.length === 0;
  return (
    <form onSubmit={save} className="space-y-4">
      <div className="guard-lines">
        <Line label="Choose your challenge">
          <select value={draft.programId ?? ''} onChange={e => pickProgram(e.target.value)} className="look-select guard-wide">
            {[...new Set(PROP_PROGRAMS.map(p => p.firm))].map(firm => (
              <optgroup key={firm} label={firm} translate="no">{PROP_PROGRAMS.filter(p => p.firm === firm).map(p => <option key={p.id} value={p.id} translate="no">{`${p.firm} ${p.name}`}</option>)}</optgroup>
            ))}
            <option value="">Another firm</option>
          </select>
        </Line>
        {!program && <Line label="Name of the firm"><input type="text" maxLength={40} value={draft.firm} onChange={e => set({ firm: e.target.value })} className="look-select draw-wide" /></Line>}
        <Line label="Account size"><span className="guard-number">
          {isCustomSize
            ? <input type="number" inputMode="decimal" step="any" aria-label="Account size" className="maker-number is-money" value={draft.size} onChange={e => set({ size: e.target.value, ...(draft.startBalance === draft.size ? { startBalance: e.target.value } : {}) })} />
            : <select aria-label="Account size" className="maker-number is-money" value={size} onChange={e => pick(draft.programId, Number(e.target.value), draft.step)}>{[...new Set([...program.sizes, size])].map(s => <option key={s} value={s}>{s.toLocaleString('en-US')}</option>)}</select>}
          <select aria-label="Account currency" value={draft.currency} onChange={e => set({ currency: e.target.value })} className="maker-number">{[...new Set([...CURRENCIES, draft.currency])].map(c => <option key={c}>{c}</option>)}</select>
        </span></Line>
        {!program && <Line label="Steps before you are funded"><select value={draft.steps} onChange={e => set({ steps: Number(e.target.value), step: Math.min(draft.step, Number(e.target.value) + 1) })} className="look-select">{[0, 1, 2, 3].map(n => <option key={n} value={n}>{n}</option>)}</select></Line>}
        <Line label="You are now in"><select value={draft.step} onChange={e => pick(draft.programId, size, Number(e.target.value))} className="look-select draw-wide">
          {Array.from({ length: draft.steps + 1 }, (_, i) => i + 1).map(step => <option key={step} value={step}>{step > draft.steps ? 'Funded account' : `Step ${step} of ${draft.steps}`}</option>)}
        </select></Line>
        <Line label="Account name"><input type="text" maxLength={40} value={draft.name} onChange={e => set({ name: e.target.value })} className="look-select draw-wide" /></Line>
        {isNew && <Line label="Accounts to add" hint="More than one copies every trade of the first."><input type="number" inputMode="numeric" min={1} max={MOST_COPIES} value={copies} onChange={e => { setProblem(null); setCopies(e.target.value); }} className="maker-number" /></Line>}
        {isNew && <Line label="Fee you paid" hint="For each account. It goes to fees and payouts."><span className="guard-number"><input type="number" inputMode="decimal" step="any" min={0} value={fee} onChange={e => { setProblem(null); setFee(e.target.value); }} aria-label="Fee you paid" className="maker-number" />{draft.currency}</span></Line>}
      </div>
      {program?.url && <p className="text-xs leading-relaxed text-zinc-500">These rules were copied from <a href={program.url} target="_blank" rel="noreferrer" className="underline underline-offset-2 text-zinc-200">the firm’s page</a> on {PROGRAMS_CHECKED}. Firms change them, so compare them with your own account.</p>}

      <h4 className="text-xs font-semibold text-zinc-500">How you trade it</h4>
      <div className="guard-lines">
        <Line label="Your risk for each trade">{number('risk', '%', 'Your risk for each trade', true)}</Line>
        <Line label="Stop new trades early" hint="Reaching a limit can end the account, so stop before it.">{number('stopAt', '% of a limit', 'Stop new trades early')}</Line>
        {(sources.length > 0 || draft.source) && <Line label="Trades come from" hint="They then count for this account by themselves."><select value={draft.source ?? ''} onChange={e => set({ source: e.target.value || null })} className="look-select draw-wide">
          <option value="">I choose them myself</option>{[...sources, ...(draft.source && !sources.some(([key]) => key === draft.source) ? [[draft.source, draft.source]] : [])].map(([key, name]) => <option key={key} value={key} translate="no">{name}</option>)}
        </select></Line>}
        {(leaders.length > 0) && <Line label="Copies the trades of" hint="Each trade takes the same share of this account."><select value={draft.copies ?? ''} onChange={e => set({ copies: e.target.value || null })} className="look-select draw-wide">
          <option value="">No other account</option>{leaders.map(([id, name]) => <option key={id} value={id} translate="no">{name}</option>)}
        </select></Line>}
      </div>

      <details className="prop-rules" open={!program}>
        <summary>Rules of this step</summary>
        <p className="text-xs text-zinc-500">Enter 0 where the firm has no such rule.</p>
        <div className="guard-lines">
          {!isFunded(draft) && <Line label="Profit target">{number('target', '%', 'Profit target', true)}</Line>}
          <Line label="Daily loss limit">{number('dailyLoss', '%', 'Daily loss limit', true)}</Line>
          <Line label="Reaching it"><select value={draft.dailyPauses ? 'day' : 'account'} onChange={e => set({ dailyPauses: e.target.value === 'day' })} className="look-select draw-wide"><option value="account">Ends the account</option><option value="day">Stops only that day</option></select></Line>
          <Line label="Total loss limit">{number('totalLoss', '%', 'Total loss limit', true)}</Line>
          <Line label="The total limit"><select value={draft.totalLossMode} onChange={e => set({ totalLossMode: e.target.value as TotalLossMode })} className="look-select guard-wide">{MODES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select></Line>
          {draft.totalLossMode.endsWith('to-start') && <Line label="It stops above your start by">{number('lockAbove', '%', 'It stops above your start by', true)}</Line>}
          <Line label="Trading days needed">{number('minDays', 'days', 'Trading days needed')}</Line>
          <Line label="A day counts from a profit of">{number('dayProfit', '%', 'A day counts from a profit of', true)}</Line>
          <Line label="Best day at most"><span className="guard-number">{number('bestDay', '% of', 'Best day at most')}
            <select aria-label="Best day is a share of" value={draft.bestDayOf} onChange={e => set({ bestDayOf: e.target.value as PropAccount['bestDayOf'] })} className="maker-number"><option value="profit">profit</option><option value="target">target</option></select>
          </span></Line>
          <Line label="Time for the target">{number('maxDays', 'days', 'Time for the target')}</Line>
          <Line label="No orders around big news" hint="The app refuses broker orders in this time.">{number('newsMinutes', 'min', 'No orders around big news')}</Line>
          <Line label="Trades over the weekend"><select value={draft.noWeekend ? 'no' : 'yes'} onChange={e => set({ noWeekend: e.target.value === 'no' })} className="look-select draw-wide"><option value="yes">May stay open</option><option value="no">Must be closed</option></select></Line>
          <Line label="A new day starts at"><span className="guard-number">
            <input type="time" aria-label="A new day starts at" value={draft.dayStart} onChange={e => e.target.value && set({ dayStart: e.target.value })} className="maker-number is-money" />
            <select aria-label="Time zone of the firm" value={draft.dayZone} onChange={e => set({ dayZone: e.target.value })} className="maker-number is-money">{PROP_ZONES.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</select>
          </span></Line>
        </div>
      </details>

      <details className="prop-rules">
        <summary>Already started, or paid out before?</summary>
        <div className="guard-lines">
          <Line label="Count trades closed from"><input type="date" value={draft.since} onChange={e => set({ since: e.target.value })} className="look-select draw-wide" /></Line>
          <Line label="Balance on that day"><input type="number" inputMode="decimal" step="any" value={draft.startBalance} onChange={e => set({ startBalance: e.target.value })} className="look-select draw-wide tabular-nums" /></Line>
        </div>
      </details>
      {problem && <p role="alert" className="text-xs text-rose-400">{problem}</p>}
      <div className="guard-buttons">
        <button type="button" onClick={onCancel} className="replay-button">Cancel</button>
        <button type="submit" className="replay-button is-strong">{isNew ? 'Add account' : 'Save'}</button>
      </div>
    </form>
  );
};
