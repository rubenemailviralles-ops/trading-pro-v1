import { MoneyEntry, MoneyKind, PropAccount, PropRules, EndReason, isFunded, readGuards, saveGuard } from './settings';
import { dayKey } from '../accountStats';
import { NO_RULES, programOf, PROP_PROGRAMS, programName, usualSize } from './programs';
import { PropState } from './prop';

// Making, passing and ending accounts.

export const newId = (kind: string) => `${kind}-${Math.random().toString(36).slice(2, 11)}`;

/** The rules of a step, or nothing when the app does not know the challenge. */
const rulesOf = (programId: string | null, size: number, step: number): PropRules | undefined => programOf(programId)?.steps(size)[step - 1];

export const newAccount = (risk: number, programId: string | null = PROP_PROGRAMS[0].id, currency = 'USD'): PropAccount => {
  const program = programOf(programId);
  const size = program ? usualSize(program) : 100_000;
  const id = newId('prop');
  return {
    ...(program ? program.steps(size)[0] : { ...NO_RULES, target: 10, dailyLoss: 5, totalLoss: 10 }),
    id, groupId: id, name: program ? programName(program, size) : 'My prop account', firm: program?.firm ?? 'My firm', programId: program?.id ?? null, step: 1, steps: program ? program.steps(size).length - 1 : 1,
    status: 'active', endedAt: null, endReason: null, source: null, copies: null, size, currency, risk, stopAt: 80, since: dayKey(Date.now()), startedAt: null, startBalance: size,
  };
};

/** Another size, challenge or step, with everything that the trader chose kept. */
export const withProgram = (account: PropAccount, programId: string | null, size: number, step: number): PropAccount => {
  const program = programOf(programId);
  const steps = program ? program.steps(size).length - 1 : account.steps;
  const at = Math.min(step, steps + 1);
  const rules = rulesOf(programId, size, at);
  const before = programOf(account.programId);
  const isOwnName = account.name !== '' && account.name !== (before ? programName(before, account.size) : 'My prop account');
  return {
    ...account, ...rules, ...(!program && at > steps ? { target: 0 } : {}), programId: program?.id ?? null, size, startBalance: size, step: at, steps,
    firm: program?.firm ?? (account.programId ? 'My firm' : account.firm), name: isOwnName ? account.name : program ? programName(program, size) : 'My prop account',
  };
};

const change = (id: string, next: Partial<PropAccount>) => readGuards().prop.accounts.map(a => (a.id === id ? { ...a, ...next } : a));

/** Closes a passed step and begins the next one, on the size that the firm gives again. */
export const startNextStep = (account: PropAccount, now = Date.now()): PropAccount => {
  const step = account.step + 1;
  const known = rulesOf(account.programId, account.size, step);
  const next: PropAccount = {
    ...account, ...(known ?? (step > account.steps ? { target: 0, maxDays: 0 } : {})),
    id: newId('prop'), step, status: 'active', endedAt: null, endReason: null, since: dayKey(now), startedAt: now, startBalance: account.size,
  };
  const { activeId } = readGuards().prop;
  saveGuard('prop', { accounts: [...change(account.id, { status: 'passed', endedAt: now }), next], activeId: activeId === account.id ? next.id : activeId });
  return next;
};

export const endAccount = (account: PropAccount, endReason: EndReason, now = Date.now()): void => {
  const { activeId } = readGuards().prop;
  saveGuard('prop', { accounts: change(account.id, { status: 'failed', endedAt: now, endReason }), activeId: activeId === account.id ? null : activeId });
};
/** Takes back an ending. A step that was passed goes back only while its next step is gone. */
export const reopenAccount = (account: PropAccount): void => saveGuard('prop', { accounts: change(account.id, { status: 'active', endedAt: null, endReason: null }) });
export const canReopen = (account: PropAccount, accounts: PropAccount[]): boolean => !accounts.some(a => a.groupId === account.groupId && a.step > account.step);

export const addMoney = (entry: Omit<MoneyEntry, 'id'>): void => saveGuard('prop', { money: [...readGuards().prop.money, { ...entry, id: newId('money') }] });
export const removeMoney = (id: string): void => saveGuard('prop', { money: readGuards().prop.money.filter(m => m.id !== id) });

/** The likely reason that an account is over, from what its trades say. */
export const reasonOf = (state: PropState): EndReason => (state.status === 'total-limit' ? 'total' : state.status === 'expired' ? 'time' : state.status === 'daily-limit' || state.brokenDays.length > 0 ? 'daily' : 'other');

export const stepName = (account: Pick<PropAccount, 'step' | 'steps'>): string => (isFunded(account) ? 'Funded account' : account.steps > 1 ? `Step ${account.step} of ${account.steps}` : 'Challenge step');
export const MONEY_NAMES: Record<MoneyKind, string> = { fee: 'Challenge fee', reset: 'Reset fee', activation: 'Activation fee', payout: 'Payout to you', refund: 'Refund to you' };
export const END_REASONS: [EndReason, string][] = [['daily', 'The daily loss limit'], ['total', 'The total loss limit'], ['time', 'The time ran out'], ['other', 'Another reason']];
