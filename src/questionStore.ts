import { getApiKey } from './reviewStore';
import { saveSetting } from './storage';
import type { Check, TradeData } from './tradeQuestions';

export interface Answered {
  id: string;
  question: string;
  answer: string;
  checks: Check[];
  costUsd: number;
  /** When it was answered, in UTC milliseconds. */
  at: number;
}

// Told to the trader by the writer, and kept here because only this file's texts are translated
export const STOPPED = 'Stopped. Anthropic still charges for what was done until then.';
export const DECLINED = 'Claude declined to answer this. Try asking it another way.';
export const INCOMPLETE = 'The answer came back incomplete. Try again.';

interface Running { question: string; checks: Check[]; text: string }

export interface QuestionState {
  answers: Answered[]; // newest first
  running?: Running;
  failed?: { question: string; message: string };
}

/** Questions and their answers. Included in JSON backups. */
export const QUESTIONS_KEY = 'trade_questions';
const KEPT = 30;
/** How many earlier answers go along with a new question, for follow-ups. */
const REMEMBERED = 4;

const isAnswered = (value: unknown): value is Answered => {
  const a = value as Answered | null;
  return !!a && typeof a === 'object' && [a.id, a.question, a.answer].every(text => typeof text === 'string')
    && Number.isFinite(a.costUsd) && Number.isFinite(a.at) && Array.isArray(a.checks)
    && a.checks.every(c => c && Array.isArray(c.about) && c.about.every(part => typeof part?.text === 'string') && Array.isArray(c.tables) && c.tables.every(t => t && Array.isArray(t.rows)));
};

const load = (): Answered[] => {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(QUESTIONS_KEY) ?? '[]');
    return Array.isArray(saved) ? saved.filter(isAnswered) : [];
  } catch {
    return [];
  }
};

// Kept outside the page, so an answer that is already being paid for still arrives after a look at another tab
let state: QuestionState | undefined;
let stop: AbortController | undefined;
const listeners = new Set<() => void>();

export const getQuestions = (): QuestionState => (state ??= { answers: load() });
export const subscribeQuestions = (listener: () => void) => {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
};
const update = (changes: Partial<QuestionState>) => {
  state = { ...getQuestions(), ...changes };
  listeners.forEach(listener => listener());
};
const save = (change: (answers: Answered[]) => Answered[]) => {
  const answers = change(load()); // read again, as another browser tab may have added some
  saveSetting(QUESTIONS_KEY, JSON.stringify(answers));
  update({ answers });
};

export const ask = async (question: string, data: TradeData, language: string): Promise<void> => {
  if (getQuestions().running) return;
  const control = new AbortController();
  stop = control;
  const change = (changes: Partial<Running>) => {
    const { running } = getQuestions();
    if (running && stop === control) update({ running: { ...running, ...changes } });
  };
  update({ running: { question, checks: [], text: '' }, failed: undefined });
  try {
    const { answerQuestion } = await import('./questionWriter');
    const { answer, costUsd } = await answerQuestion({
      apiKey: getApiKey(), question, data, language, signal: control.signal,
      earlier: getQuestions().answers.slice(0, REMEMBERED).reverse(),
      onCheck: check => change({ checks: [...(getQuestions().running?.checks ?? []), check] }),
      onText: text => change({ text }),
    });
    const at = Date.now();
    const checks = getQuestions().running?.checks ?? [];
    save(answers => [{ id: `${at}`, question, answer, checks, costUsd, at }, ...answers].slice(0, KEPT));
  } catch (error) {
    update({ failed: { question, message: (error as Error).message } });
  } finally {
    update({ running: undefined });
  }
};

export const stopAsking = () => stop?.abort();
export const removeAnswer = (id: string) => save(answers => answers.filter(a => a.id !== id));

/** Reads everything again from the browser. For tests. */
export const resetQuestions = () => { stop?.abort(); state = undefined; };
