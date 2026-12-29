import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, ExternalLink, Sparkles } from 'lucide-react';
import { JournalEntry, LiveTrade, TradingSystem } from '../types';
import {
  buildReview, defaultWeek, fingerprint, Habit, MIN_SETUP_TRADES, REVIEW_WEEKS, reviewFacts, Setup, weeksWithTrades, WeekReview,
} from '../review';
import { getApiKey, isAiOn, loadReviews, REVIEWS_KEY, saveReview, setAiOn, setApiKey, WrittenReview } from '../reviewStore';
import { readData, useSavedData, useSettingsChanged } from '../storage';
import { signedR, toneOf } from './shell/Today';

const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

const formatDate = (date: string, withYear = false) =>
  new Date(`${date}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: withYear ? 'numeric' : undefined });

const habitKey = (habit: Habit) => `${habit.kind}:${habit.label}`;
const setupKey = (setup: Setup) => `setup:${setup.system}|${setup.pair}|${setup.session}`;
const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

const Heading: React.FC<{ title: string; note: string }> = ({ title, note }) => (
  <div className="space-y-0.5">
    <h3 className="text-sm font-semibold text-zinc-100">{title}</h3>
    <p className="text-xs text-zinc-500">{note}</p>
  </div>
);

const Figure: React.FC<{ label: string; value: string; tone?: string; note?: string }> = ({ label, value, tone = 'text-zinc-100', note }) => (
  <div className="min-w-0">
    <dt className="text-xs text-zinc-400">{label}</dt>
    <dd className={`text-xl font-semibold tabular-nums ${tone}`}>{value}</dd>
    {note && <dd className="text-xs text-zinc-500">{note}</dd>}
  </div>
);

/** Net R for each day, drawn up or down from a middle line. */
const DayBars: React.FC<{ days: (number | null)[] }> = ({ days }) => {
  const largest = Math.max(...days.map(d => Math.abs(d ?? 0)), 0.01);
  return (
    <ol className="grid grid-cols-7 gap-1.5" aria-label="Net R by day">
      {days.map((value, i) => (
        <li key={DAYS[i]} className="text-center">
          <div className="relative h-20" aria-hidden="true">
            <div className="absolute inset-x-0 top-1/2 border-t border-zinc-800" />
            {value !== null && value !== 0 && (
              <div
                className={`absolute inset-x-1 sm:inset-x-2 ${value > 0 ? 'rounded-t bg-emerald-500' : 'rounded-b bg-rose-500'}`}
                style={{ [value > 0 ? 'bottom' : 'top']: '50%', height: `${Math.max(4, (Math.abs(value) / largest) * 50)}%` }}
              />
            )}
          </div>
          <span className="block text-[11px] text-zinc-500">{DAYS[i]}</span>
          <span className={`block text-[11px] tabular-nums ${value === null ? 'text-zinc-500' : toneOf(value)}`}>
            {value === null ? 'None' : `${value > 0 ? '+' : ''}${value.toFixed(1)}`}
          </span>
        </li>
      ))}
    </ol>
  );
};

/** One square a week, so a habit that keeps coming back is visible at a glance. */
const WeekStrip: React.FC<{ weeks: number[] }> = ({ weeks }) => (
  <div className="flex gap-1" role="img" aria-label={`Times in each of the last ${REVIEW_WEEKS} weeks, oldest first: ${weeks.join(', ')}`}>
    {weeks.map((count, i) => (
      <span
        key={i}
        className={`grid place-items-center w-5 h-5 rounded text-[11px] font-semibold tabular-nums ${
          count > 0 ? 'review-hit' : 'review-miss'
        } ${i === weeks.length - 1 ? 'review-now' : ''}`}
      >
        {count > 0 ? count : ''}
      </span>
    ))}
  </div>
);

const Comment: React.FC<{ text?: string }> = ({ text }) => text
  ? <p className="flex gap-2 text-[13px] leading-relaxed text-zinc-300"><Sparkles className="w-3.5 h-3.5 mt-1 shrink-0 text-purple-400" aria-label="AI comment" />{text}</p>
  : null;

const Mistakes: React.FC<{ habits: Habit[]; written?: WrittenReview }> = ({ habits, written }) => (
  <section className="panel">
    <div className="space-y-4">
      <Heading title="Repeated mistakes" note={`Made at least twice in the last ${REVIEW_WEEKS} weeks. The outlined square is this week.`} />
      {habits.length === 0 ? (
        <p className="py-4 text-sm text-zinc-400">No repeated mistakes. Tag mistakes when you review a closed trade, and any that come back will show here.</p>
      ) : (
        <ul>
          {habits.map(habit => (
            <li key={habitKey(habit)} className="py-3 first:pt-0 last:pb-0 space-y-2 border-b border-zinc-850 last:border-0">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                <div className="flex-1 min-w-40">
                  <p className="text-sm font-medium text-zinc-100 break-words">{habit.kind === 'rule' && 'Rule not met: '}{habit.label}</p>
                  <p className="text-xs text-zinc-500">
                    {habit.thisWeek ? `${plural(habit.thisWeek, 'time')} this week, ${habit.total} in all` : `Not this week, ${plural(habit.total, 'time')} in all`}
                  </p>
                </div>
                <WeekStrip weeks={habit.weeks} />
                <span className={`w-16 ml-auto text-right text-sm font-semibold tabular-nums ${toneOf(habit.netR)}`} title="Net R of the trades with this mistake">{signedR(habit.netR)}</span>
              </div>
              <Comment text={written?.text.comments[habitKey(habit)]} />
            </li>
          ))}
        </ul>
      )}
    </div>
  </section>
);

const Setups: React.FC<{ setups: Setup[]; written?: WrittenReview }> = ({ setups, written }) => {
  const largest = Math.max(...setups.map(s => s.netR), 0.01);
  return (
    <section className="panel">
      <div className="space-y-4">
        <Heading title="Best setups" note={`System, pair and session that earned the most over ${REVIEW_WEEKS} weeks, with at least ${MIN_SETUP_TRADES} trades.`} />
        {setups.length === 0 ? (
          <p className="py-4 text-sm text-zinc-400">No setup has {MIN_SETUP_TRADES} trades and a profit yet. Keep logging and your best ones will show here.</p>
        ) : (
          <ul>
            {setups.map(setup => (
              <li key={setupKey(setup)} className="py-3 first:pt-0 last:pb-0 space-y-2 border-b border-zinc-850 last:border-0">
                <div className="flex items-start gap-4">
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium text-zinc-100 break-words">{setup.pair}, {setup.session}</p>
                    <p className="text-xs text-zinc-500 break-words">{setup.system}</p>
                  </div>
                  <div className="text-right tabular-nums">
                    <p className={`text-sm font-semibold ${toneOf(setup.netR)}`}>{signedR(setup.netR)}</p>
                    <p className="text-xs text-zinc-500">{plural(setup.trades, 'trade')}, {setup.winRate.toFixed(0)}% won</p>
                  </div>
                </div>
                <div className="h-1 rounded-full bg-zinc-800 overflow-hidden" aria-hidden="true">
                  <div className="h-full rounded-full bg-emerald-500" style={{ width: `${(setup.netR / largest) * 100}%` }} />
                </div>
                <Comment text={written?.text.comments[setupKey(setup)]} />
              </li>
            ))}
          </ul>
        )}
      </div>
    </section>
  );
};

const Switch: React.FC<{ on: boolean; onChange: (on: boolean) => void }> = ({ on, onChange }) => (
  <button type="button" role="switch" aria-checked={on} aria-label="AI review" onClick={() => onChange(!on)} className="flex items-center gap-2 text-xs text-zinc-400 cursor-pointer">
    {on ? 'On' : 'Off'}
    <span className={`review-switch ${on ? 'review-switch-on' : ''}`} />
  </button>
);

const KeyForm: React.FC<{ onSaved: (key: string) => void }> = ({ onSaved }) => {
  const [draft, setDraft] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = draft.trim();
    if (!key) return;
    setIsChecking(true);
    setError('');
    try {
      const { checkKey } = await import('../reviewWriter');
      await checkKey(key);
      setApiKey(key);
      onSaved(key);
    } catch (err) {
      setError((err as Error).message);
      setIsChecking(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <p className="text-[13px] leading-relaxed text-zinc-300">
        To write reviews, the app needs your own Anthropic key. Anthropic sells credit from $5, and a typical review uses 5 to 10 cents.
      </p>
      <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-zinc-200 underline underline-offset-4">
        Create a key in the Claude Console <ExternalLink className="w-3 h-3" />
      </a>
      <div className="flex gap-2">
        <input
          type="password"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          aria-label="Anthropic key"
          placeholder="Paste your key"
          autoComplete="off"
          className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg text-xs px-3 py-2 text-zinc-200"
        />
        <button type="submit" disabled={isChecking || !draft.trim()} className="sidebar-primary px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-default">
          {isChecking ? 'Checking' : 'Save'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      <p className="text-xs text-zinc-500">The key stays on this device and is left out of backups. Checking it is free.</p>
    </form>
  );
};

interface AiPanelProps {
  review: WeekReview;
  systems: TradingSystem[];
  language: string;
  written?: WrittenReview;
  onWritten: (reviews: Record<string, WrittenReview>) => void;
}

const AiPanel: React.FC<AiPanelProps> = ({ review, systems, language, written, onWritten }) => {
  const [isOn, setIsOn] = useState(isAiOn);
  const [apiKey, setKey] = useState(getApiKey);
  const [isWriting, setIsWriting] = useState(false);
  const [error, setError] = useState('');
  const [journals] = useSavedData<Record<string, JournalEntry>>('trading_journals_data', () => readData('trading_journals_data') ?? {});
  const facts = useMemo(
    () => reviewFacts(review, systems, journals),
    [review, systems, journals],
  );
  const isOutdated = written !== undefined && written.fingerprint !== fingerprint(facts);

  const write = async () => {
    setIsWriting(true);
    setError('');
    try {
      const { writeReview } = await import('../reviewWriter');
      const { text, costUsd } = await writeReview(apiKey, facts, language);
      // The ids only name items within this request, so keep comments by what they are about
      const comments: Record<string, string> = {};
      review.habits.forEach(h => { if (text.comments[h.id]) comments[habitKey(h)] = text.comments[h.id]; });
      review.setups.forEach(s => { if (text.comments[s.id]) comments[setupKey(s)] = text.comments[s.id]; });
      onWritten(saveReview(review.weekStart, { text: { ...text, comments }, costUsd, fingerprint: fingerprint(facts) }));
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setIsWriting(false);
    }
  };

  return (
    <section className="panel" aria-label="AI review">
      <div className="space-y-4">
        <div className="flex items-center gap-2">
          <Sparkles className="w-4 h-4 text-purple-400" />
          <h3 className="text-sm font-semibold text-zinc-100 mr-auto">AI review</h3>
          <Switch on={isOn} onChange={on => { setAiOn(on); setIsOn(on); }} />
        </div>

        {written && (
          <div className="space-y-3">
            <p className="text-lg leading-snug font-semibold text-zinc-100">{written.text.headline}</p>
            <p className="text-[13px] leading-relaxed text-zinc-300">{written.text.summary}</p>
            <h4 className="pt-1 text-xs text-zinc-400">Focus for next week</h4>
            <ol className="space-y-2">
              {written.text.focus.map((rule, i) => (
                <li key={rule} className="flex gap-2.5 text-[13px] leading-relaxed text-zinc-200">
                  <span className="grid place-items-center w-5 h-5 mt-px shrink-0 rounded-full bg-zinc-800 text-[11px] font-semibold">{i + 1}</span>
                  {rule}
                </li>
              ))}
            </ol>
          </div>
        )}

        {!isOn && !written && (
          <p className="text-[13px] leading-relaxed text-zinc-400">
            Switch this on to have Claude read your week and write what to fix and what to repeat. While it is off, nothing is sent and nothing is spent.
          </p>
        )}

        {isOn && !apiKey && <KeyForm onSaved={setKey} />}

        {isOn && apiKey && (
          <div className="space-y-3">
            {isOutdated && <p className="text-xs text-amber-400">Your trades or journal changed after this was written.</p>}
            {(!written || isOutdated) && (
              <button type="button" onClick={write} disabled={isWriting} className="sidebar-primary w-full h-10 rounded-lg text-[13px] font-semibold cursor-pointer disabled:opacity-60 disabled:cursor-default">
                {isWriting ? 'Reading your week…' : written ? 'Write it again' : 'Write this review'}
              </button>
            )}
            {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
            {!written && (
              <p className="text-xs text-zinc-500">
                Costs about 5 to 10 cents, only when you press the button. It sends Anthropic these figures and this week's trades, notes and daily journal. Screenshots and balances stay here.
              </p>
            )}
            <p className="flex justify-between gap-3 text-xs text-zinc-500">
              <span>{written && `This review cost $${written.costUsd.toFixed(2)}`}</span>
              <button type="button" onClick={() => { setApiKey(''); setKey(''); }} className="underline underline-offset-4 cursor-pointer">Remove key</button>
            </p>
          </div>
        )}
      </div>
    </section>
  );
};

interface WeeklyReviewProps {
  trades: LiveTrade[];
  systems: TradingSystem[];
  /** English name of the app's language, for the AI to write in. */
  language: string;
}

/** One week at a time: how it went, which mistakes keep coming back and which setups pay. */
export const WeeklyReview: React.FC<WeeklyReviewProps> = ({ trades, systems, language }) => {
  const today = new Date().toISOString().split('T')[0]; // the UTC date the trade form fills in
  const weeks = useMemo(() => weeksWithTrades(trades), [trades]);
  const [picked, setPicked] = useState<string>();
  const [reviews, setReviews] = useState(loadReviews);
  useSettingsChanged([REVIEWS_KEY], () => setReviews(loadReviews()));
  const week = picked && weeks.includes(picked) ? picked : defaultWeek(weeks, today);
  const review = useMemo(() => (week ? buildReview(trades, systems, week) : null), [trades, systems, week]);

  if (!review) {
    return (
      <section className="panel text-left">
        <div className="py-16 max-w-sm mx-auto text-center space-y-2">
          <h2 className="text-lg font-semibold text-zinc-100">Weekly review</h2>
          <p className="text-sm text-zinc-400">Close your first live trade and your week will be summed up here, with the mistakes you repeat and the setups that pay.</p>
        </div>
      </section>
    );
  }

  const { result, previous } = review;
  const index = weeks.indexOf(review.weekStart);
  const written = reviews[review.weekStart];
  const arrow = 'grid place-items-center w-9 h-9 rounded-lg border border-zinc-800 text-zinc-300 cursor-pointer disabled:opacity-30 disabled:cursor-default';

  return (
    <div className="space-y-4 text-left">
      <header className="flex items-center gap-2">
        <div className="mr-auto min-w-0">
          <h2 className="text-lg font-semibold text-zinc-100">Weekly review</h2>
          <p className="text-xs text-zinc-400">
            {formatDate(review.weekStart)} to {formatDate(review.weekEnd, true)}{review.weekEnd >= today && ', so far'}
          </p>
        </div>
        <button type="button" aria-label="Earlier week" disabled={index <= 0} onClick={() => setPicked(weeks[index - 1])} className={arrow}><ChevronLeft className="w-4 h-4" /></button>
        <button type="button" aria-label="Later week" disabled={index >= weeks.length - 1} onClick={() => setPicked(weeks[index + 1])} className={arrow}><ChevronRight className="w-4 h-4" /></button>
      </header>

      <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
        <section className="panel lg:col-span-2" aria-label="Results">
          <div className="grid gap-6 md:grid-cols-2 md:items-center">
            <dl className="grid grid-cols-2 gap-x-4 gap-y-5">
              <Figure
                label="Net R" value={signedR(result.netR)} tone={toneOf(result.netR)}
                note={result.unknownR ? `${plural(result.unknownR, 'trade')} without R left out` : previous ? `${signedR(previous.netR)} the week before` : undefined}
              />
              <Figure label="Win rate" value={`${result.winRate.toFixed(0)}%`} note={previous ? `${previous.winRate.toFixed(0)}% the week before` : undefined} />
              <Figure label="Closed trades" value={String(result.trades)} note={previous ? `${previous.trades} the week before` : undefined} />
              <Figure
                label="Met every rule" value={result.plan.checked ? `${result.plan.followed} of ${result.plan.checked}` : 'Not logged'}
                note={result.plan.checked ? 'trades with a checklist' : 'Add entry rules to a system'}
              />
            </dl>
            <DayBars days={review.days} />
          </div>
        </section>

        {/* On phones a finished AI review leads; the bare switch waits below the figures */}
        <div className={`min-w-0 lg:order-last ${written ? '' : 'order-last'}`}>
          <AiPanel key={review.weekStart} review={review} systems={systems} language={language} written={written} onWritten={setReviews} />
        </div>

        <div className="min-w-0 space-y-4">
          <Mistakes habits={review.habits} written={written} />
          <Setups setups={review.setups} written={written} />
        </div>
      </div>
    </div>
  );
};
