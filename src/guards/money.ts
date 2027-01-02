import { isIncome, MoneyEntry } from './settings';

// What prop firms cost and what they paid out.

export interface MoneyTotal { currency: string; spent: number; earned: number; net: number; /** Earned for each 100 spent, above or below break-even. */ percent: number | null }
export interface FirmTotal extends MoneyTotal { firm: string; accounts: number }

const total = (entries: MoneyEntry[], currency: string): MoneyTotal => {
  const sum = (income: boolean) => entries.filter(e => isIncome(e.kind) === income).reduce((all, e) => all + e.amount, 0);
  const [spent, earned] = [sum(false), sum(true)];
  return { currency, spent, earned, net: earned - spent, percent: spent > 0 ? ((earned - spent) / spent) * 100 : null };
};
const groups = <T>(list: T[], keyOf: (item: T) => string): Map<string, T[]> => {
  const all = new Map<string, T[]>();
  list.forEach(item => all.set(keyOf(item), [...(all.get(keyOf(item)) ?? []), item]));
  return all;
};

/** One total for each currency, the most used one first. */
export const totals = (money: MoneyEntry[]): MoneyTotal[] =>
  [...groups(money, e => e.currency)].sort((a, b) => b[1].length - a[1].length).map(([currency, entries]) => total(entries, currency));

/** The same for each firm, the best one first. */
export const byFirm = (money: MoneyEntry[]): FirmTotal[] =>
  [...groups(money, e => `${e.firm}\n${e.currency}`).values()].map(entries => ({
    ...total(entries, entries[0].currency), firm: entries[0].firm, accounts: entries.filter(e => e.kind === 'fee').length,
  })).sort((a, b) => b.net - a.net);

/** How the net result grew, for one currency. */
export const netCurve = (money: MoneyEntry[], currency: string): { at: number; net: number }[] => {
  let net = 0;
  return money.filter(e => e.currency === currency).sort((a, b) => a.at - b.at).map(e => { net += isIncome(e.kind) ? e.amount : -e.amount; return { at: e.at, net }; });
};
