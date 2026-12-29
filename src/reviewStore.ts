import { saveSetting } from './storage';

export interface WrittenText {
  headline: string;
  summary: string;
  focus: string[];
  /** Comments on the listed mistakes and setups, by their label. */
  comments: Record<string, string>;
}

export interface WrittenReview {
  text: WrittenText;
  costUsd: number;
  fingerprint: string;
}

/** Finished reviews by week start. Included in JSON backups. */
export const REVIEWS_KEY = 'weekly_reviews';
// Neither of these goes into backups: the key can spend money, and a restored
// backup must never switch the AI on.
const AI_ON_KEY = 'ai_review_on';
const API_KEY = 'anthropic_api_key';

export const loadReviews = (): Record<string, WrittenReview> => {
  try {
    return JSON.parse(localStorage.getItem(REVIEWS_KEY) ?? '{}');
  } catch (e) {
    console.error('Could not read saved reviews', e);
    return {};
  }
};

export const saveReview = (weekStart: string, review: WrittenReview): Record<string, WrittenReview> => {
  const all = { ...loadReviews(), [weekStart]: review };
  saveSetting(REVIEWS_KEY, JSON.stringify(all));
  return all;
};

export const isAiOn = () => localStorage.getItem(AI_ON_KEY) === 'true';
export const setAiOn = (on: boolean) => saveSetting(AI_ON_KEY, String(on));

export const getApiKey = () => localStorage.getItem(API_KEY) ?? '';
export const setApiKey = (key: string) => (key ? saveSetting(API_KEY, key) : localStorage.removeItem(API_KEY));
