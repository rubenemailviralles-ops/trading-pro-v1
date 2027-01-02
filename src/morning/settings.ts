import { readRecord, saveSetting } from '../storage';

// The app reads these before its first draw, so nothing big is imported here

export const MORNING_SETTING = 'morning_page';
/** What the user wants to work on, by the Monday of its week. */
export const FOCUS_SETTING = 'weekly_focus';
const SEEN_SETTING = 'morning_page_seen'; // on this device only, and left out of backups

export const readMorningSwitch = () => localStorage.getItem(MORNING_SETTING) !== 'off';
export const saveMorningSwitch = (isOn: boolean) => saveSetting(MORNING_SETTING, isOn ? 'on' : 'off');

/** The date on the user's own clock. */
export const localDay = (now: Date): string =>
  `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

// --- When it opens --------------------------------------------------------------

/** It comes first once a day, for someone who has something to see there. */
export const opensFirst = (hasContent: boolean, now = new Date()) => readMorningSwitch() && hasContent && localStorage.getItem(SEEN_SETTING) !== localDay(now);
export const rememberSeen = (now = new Date()) => saveSetting(SEEN_SETTING, localDay(now));

// --- Focus for the week ---------------------------------------------------------

export const readFocus = (): Record<string, string> =>
  Object.fromEntries(Object.entries(readRecord<unknown>(FOCUS_SETTING)).filter((entry): entry is [string, string] => typeof entry[1] === 'string' && entry[1] !== ''));

export const saveFocus = (week: string, text: string): Record<string, string> => {
  const { [week]: _, ...others } = readFocus();
  const all = text.trim() ? { ...others, [week]: text.trim() } : others;
  saveSetting(FOCUS_SETTING, JSON.stringify(all));
  return all;
};
