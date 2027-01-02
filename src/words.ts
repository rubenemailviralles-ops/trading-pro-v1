import { localeOr } from './i18n';

/** A trade's side, in the same words as the buttons that open one. */
export const sideOf = (direction: 'long' | 'short' | undefined) => (direction === 'short' ? 'Sell' : 'Buy');

const STATUS = { active: 'Open', won: 'Won', lost: 'Lost', breakeven: 'Break even' } as const;
export const statusOf = (status: keyof typeof STATUS) => STATUS[status];

/** A saved day such as 2026-12-29, written as 29 Dec 2026. */
export const dayOf = (date: string | undefined): string => {
  const day = new Date(`${(date ?? '').slice(0, 10)}T12:00:00Z`);
  if (Number.isNaN(day.getTime())) return date ?? '';
  return day.toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
};
