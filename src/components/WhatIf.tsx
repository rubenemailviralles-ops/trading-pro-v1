import React, { useEffect, useMemo, useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { labelsFor, sortChronologically } from '../analytics';
import { LiveTrade } from '../types';
import { applyToLog, compareOutcomes, LeaveKey, needsPrices, Outcomes, Problem, Rule } from '../whatIf';
import { ReplayProgress, replayTrades } from '../whatIfPrices';
import { signedR, toneOf } from './shell/Today';

const KINDS: { kind: Rule['kind']; label: string }[] = [
  { kind: 'losses', label: 'stopped for the day after' },
  { kind: 'most', label: 'took at most' },
  { kind: 'leave', label: 'left out every trade with' },
  { kind: 'hold', label: 'held on until the stop or' },
  { kind: 'entry', label: 'moved the stop to the entry at' },
  { kind: 'trail', label: 'dropped the target and trailed the stop by' },
];
const LEAVE_GROUPS: { by: LeaveKey; label: string }[] = [
  { by: 'weekday', label: 'Weekday' }, { by: 'session', label: 'Session' }, { by: 'pair', label: 'Pair' },
  { by: 'direction', label: 'Direction' }, { by: 'tag', label: 'Tag' }, { by: 'mistake', label: 'Mistake' },
];
const UNKNOWN = ['No pair', 'No time logged', 'No date logged', 'No tags', 'No mistakes logged'];
const PROBLEMS: Record<Problem, (n: string) => string> = {
  date: n => `${n} no date`,
  details: n => `${n} no pair, entry, stop, date or time`,
  duration: n => `${n} no exit price or duration`,
  target: n => `${n} no target`,
  prices: n => `${n} no prices in the app`,
  mismatch: n => `${n} an entry that doesn't fit the prices at that time (times are in UTC)`,
};

const MAX_REPLAYED = 200; // more would take minutes and many requests
const CHANGES_SHOWN = 6;
const FEW_TRADES = 30;

const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
const LEAVE_SEPARATOR = '|';

interface WhatIfProps {
  trades: LiveTrade[];
  /** The trades are in the order they were taken. Live trades are newest first. */
  isOldestFirst?: boolean;
}

/** The trader's own trades under one changed rule, beside what they really made. */
export const WhatIf: React.FC<WhatIfProps> = ({ trades, isOldestFirst = false }) => {
  const [kind, setKind] = useState<Rule['kind']>('losses');
  const [numbers, setNumbers] = useState({ losses: 2, most: 3, hold: 2, entry: 1, trail: 1 });
  const [usesOwnTarget, setUsesOwnTarget] = useState(true);
  const [left, setLeft] = useState('');
  const [hasAsked, setHasAsked] = useState(false); // prices are only loaded once the trader wants to
  const [attempt, setAttempt] = useState(0);
  const [replayed, setReplayed] = useState<{ key: string; trades: LiveTrade[]; outcomes: Outcomes } | null>(null);
  const [progress, setProgress] = useState<ReplayProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showsAll, setShowsAll] = useState(false);

  const closed = useMemo(() => {
    const counted = trades.filter(t => t.status !== 'active' && t.rMultiple !== undefined);
    return sortChronologically(isOldestFirst ? [...counted].reverse() : counted);
  }, [trades, isOldestFirst]);
  const hasOwnTargets = useMemo(() => closed.some(t => t.takeProfit), [closed]);

  const groups = useMemo(() => LEAVE_GROUPS.map(({ by, label }) => {
    const counts = new Map<string, number>();
    closed.forEach(t => new Set(labelsFor(t, by, [])).forEach(name => { if (!UNKNOWN.includes(name)) counts.set(name, (counts.get(name) ?? 0) + 1); }));
    return { by, label, options: [...counts].sort((a, b) => b[1] - a[1]) };
  }).filter(g => g.options.length > 0), [closed]);
  const firstLeave = groups[0] ? `${groups[0].by}${LEAVE_SEPARATOR}${groups[0].options[0][0]}` : '';
  const isLeftThere = groups.some(g => g.options.some(([name]) => `${g.by}${LEAVE_SEPARATOR}${name}` === left));
  const leave = isLeftThere ? left : firstLeave;

  const rule = useMemo((): Rule => {
    switch (kind) {
      case 'losses': case 'most': return { kind, count: numbers[kind] };
      case 'hold': return { kind, targetR: usesOwnTarget && hasOwnTargets ? null : numbers.hold };
      case 'entry': return { kind, afterR: numbers.entry };
      case 'trail': return { kind, byR: numbers.trail };
      case 'leave': { const [by, ...label] = leave.split(LEAVE_SEPARATOR); return { kind, by: by as LeaveKey, label: label.join(LEAVE_SEPARATOR) }; }
    }
  }, [kind, numbers, usesOwnTarget, hasOwnTargets, leave]);
  const ruleKey = JSON.stringify(rule);

  const compared = useMemo(() => (needsPrices(rule) ? closed.slice(-MAX_REPLAYED) : closed), [ruleKey, closed]);
  useEffect(() => {
    if (!needsPrices(rule) || !hasAsked) return;
    let isStale = false;
    setError(null);
    replayTrades(compared, rule, { onProgress: setProgress, isStale: () => isStale })
      .then(outcomes => { if (outcomes) setReplayed({ key: ruleKey, trades: compared, outcomes }); })
      .catch((e: Error) => { if (!isStale) setError(e.message); })
      .finally(() => { if (!isStale) setProgress(null); });
    return () => { isStale = true; setProgress(null); };
  }, [ruleKey, compared, hasAsked, attempt]);

  const result = useMemo(() => {
    if (!needsPrices(rule)) return compareOutcomes(compared, applyToLog(compared, rule));
    return replayed?.key === ruleKey && replayed.trades === compared ? compareOutcomes(compared, replayed.outcomes) : null;
  }, [ruleKey, compared, replayed]);

  const number = (key: keyof typeof numbers, options: number[], label: (n: number) => string, name: string) => (
    <select aria-label={name} className="what-if-select" value={numbers[key]} onChange={e => setNumbers({ ...numbers, [key]: Number(e.target.value) })}>
      {options.map(n => <option key={n} value={n}>{label(n)}</option>)}
    </select>
  );

  return (
    <section className="space-y-4 text-left" aria-label="What if">
      <div>
        <h4 className="text-xs font-semibold text-zinc-200">What if</h4>
        <p className="mt-0.5 text-xs text-zinc-500">See what your closed trades would have made with one rule changed.</p>
      </div>
      {closed.length === 0 ? <p className="py-8 text-center text-xs text-zinc-500">Close a few trades with a result in R first.</p> : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-[13px] text-zinc-300">
            <span>What if I</span>
            <select aria-label="Rule to change" className="what-if-select" value={kind} onChange={e => { setKind(e.target.value as Rule['kind']); setShowsAll(false); }}>
              {KINDS.map(k => <option key={k.kind} value={k.kind}>{k.label}</option>)}
            </select>
            {kind === 'losses' && number('losses', [1, 2, 3, 4, 5], n => (n === 1 ? '1 loss' : `${n} losses`), 'Losses')}
            {kind === 'most' && number('most', [1, 2, 3, 4, 5, 8, 10], n => `${plural(n, 'trade')} a day`, 'Trades a day')}
            {kind === 'leave' && (
              <select aria-label="Trades to leave out" className="what-if-select" value={leave} onChange={e => setLeft(e.target.value)}>
                {groups.map(g => <optgroup key={g.by} label={g.label}>{g.options.map(([name, count]) => <option key={name} value={`${g.by}${LEAVE_SEPARATOR}${name}`}>{name} ({count})</option>)}</optgroup>)}
              </select>
            )}
            {kind === 'hold' && (
              <select aria-label="Target" className="what-if-select" value={usesOwnTarget && hasOwnTargets ? 'own' : numbers.hold} onChange={e => { setUsesOwnTarget(e.target.value === 'own'); if (e.target.value !== 'own') setNumbers({ ...numbers, hold: Number(e.target.value) }); }}>
                {hasOwnTargets && <option value="own">my own target</option>}
                {[1, 1.5, 2, 3, 4, 5, 10].map(n => <option key={n} value={n}>a target of {n}R</option>)}
              </select>
            )}
            {kind === 'entry' && number('entry', [0.5, 1, 1.5, 2, 3], n => `${n}R profit`, 'Profit to reach first')}
            {kind === 'trail' && number('trail', [0.5, 1, 1.5, 2, 3], n => `${n}R`, 'Trailing distance')}
            <span className="-ml-1">?</span>
          </div>

          {needsPrices(rule) && !result && (
            <div className="rounded-xl border border-zinc-800 p-4 space-y-3 text-[13px] text-zinc-400">
              {error ? <p role="alert" className="text-rose-400">{error}</p>
                : progress ? (
                  <div role="status" className="space-y-2">
                    <p>{progress.isWaiting ? 'The price service allows a few requests a minute. Going on in a moment…' : `Replaying trade ${Math.min(progress.done + 1, progress.total)} of ${progress.total}…`}</p>
                    <div className="h-1 rounded-full bg-zinc-800 overflow-hidden"><div className="h-full" style={{ width: `${(progress.done / progress.total) * 100}%`, backgroundColor: 'var(--win-color)' }} /></div>
                  </div>
                ) : <p>This replays {closed.length > MAX_REPLAYED ? `your newest ${MAX_REPLAYED} trades` : plural(closed.length, 'trade')} on the real prices after each entry.</p>}
              {(error || !hasAsked) && <button type="button" onClick={() => { setHasAsked(true); setAttempt(attempt + 1); }} className="replay-button is-strong">{error ? 'Try again' : 'Replay my trades'}</button>}
            </div>
          )}

          {result && <Result result={result} count={compared.length} isCut={needsPrices(rule) && closed.length > MAX_REPLAYED} isReplayed={needsPrices(rule)} showsAll={showsAll} onShowAll={() => setShowsAll(true)} />}
        </>
      )}
    </section>
  );
};

interface ResultProps { result: ReturnType<typeof compareOutcomes>; count: number; isCut: boolean; isReplayed: boolean; showsAll: boolean; onShowAll: () => void }

const Result: React.FC<ResultProps> = ({ result: { was, now, changes, problems }, count, isCut, isReplayed, showsAll, onShowAll }) => {
  const difference = now.totalR - was.totalR;
  const isSame = Math.abs(difference) < 0.005;
  const problemTexts = (Object.entries(problems) as [Problem, number][]).map(([problem, n]) => PROBLEMS[problem](n === 1 ? '1 has' : `${n} have`));
  const skipped = changes.filter(c => c.now === null).length;
  const open = changes.filter(c => c.isOpen).length;
  const rows = [
    { name: 'Net result', was: signedR(was.totalR), now: signedR(now.totalR), tones: [toneOf(was.totalR), toneOf(now.totalR)] },
    { name: 'Trades', was: String(was.trades), now: String(now.trades) },
    { name: 'Won', was: `${was.winRate.toFixed(0)}%`, now: now.trades ? `${now.winRate.toFixed(0)}%` : 'None taken' },
    { name: 'Worst fall', was: `${was.worstFall.toFixed(2)}R`, now: `${now.worstFall.toFixed(2)}R` },
  ];
  const notes = [
    isCut && `Only your newest ${count} trades are replayed.`,
    problemTexts.length > 0 && `Some trades keep their real result: ${problemTexts.join(', ')}.`,
    open > 0 && `${plural(open, 'trade')} would still be open and ${open === 1 ? 'counts' : 'count'} at the latest price.`,
    isReplayed && 'If one candle reaches both the stop and the target, the stop counts.',
    count < FEW_TRADES && `${plural(count, 'trade')} can't prove a rule. Treat this as a hint until you have at least ${FEW_TRADES}.`,
  ].filter(Boolean);

  return (
    <>
      <div className="grid grid-cols-1 @2xl:grid-cols-[minmax(0,17rem)_minmax(0,1fr)] gap-4">
        <div className="space-y-3">
          <p role="status">
            <strong className={`figure block text-3xl font-semibold ${isSame ? 'text-zinc-200' : toneOf(difference)}`}>{isSame ? 'No change' : signedR(difference)}</strong>
            <span className="text-xs text-zinc-400">{isSame ? 'This rule would have given the same result.' : `${difference > 0 ? 'better' : 'worse'} with this rule${skipped ? `, with ${plural(skipped, 'trade')} not taken` : ''}`}</span>
          </p>
          <table className="w-full text-xs tabular-nums">
            <thead><tr className="text-zinc-500 border-b border-zinc-800"><th className="py-1.5 font-medium text-left"><span className="sr-only">Number</span></th><th className="py-1.5 font-medium text-right">Real</th><th className="py-1.5 font-medium text-right">With the rule</th></tr></thead>
            <tbody>
              {rows.map(row => (
                <tr key={row.name} className="border-b border-zinc-850 last:border-0">
                  <td className="py-1.5 text-zinc-400">{row.name}</td>
                  <td className={`py-1.5 text-right ${row.tones?.[0] ?? 'text-zinc-300'}`}>{row.was}</td>
                  <td className={`py-1.5 text-right font-semibold ${row.tones?.[1] ?? 'text-zinc-100'}`}>{row.now}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <Curves was={was.curve} now={now.curve} />
      </div>

      {changes.length > 0 && (
        <div className="overflow-x-auto">
          <table className="w-full text-xs tabular-nums">
            <thead><tr className="text-zinc-500 border-b border-zinc-800"><th className="py-2 pr-3 font-medium text-left">Changed trades</th><th className="py-2 px-2 font-medium text-right">Real</th><th className="py-2 px-2 font-medium text-right">With the rule</th><th className="py-2 pl-2 font-medium text-right">Difference</th></tr></thead>
            <tbody>
              {(showsAll ? changes.slice(0, MAX_REPLAYED) : changes.slice(0, CHANGES_SHOWN)).map(({ trade, was: before, now: after, isOpen }) => (
                <tr key={trade.id} className="border-b border-zinc-850 last:border-0">
                  <td className="py-2 pr-3 text-zinc-200"><span className="font-medium">{trade.pair || `Trade ${trade.tradeNumber}`}</span> <span className="whitespace-nowrap text-zinc-500">{trade.date} {trade.time}</span></td>
                  <td className={`py-2 px-2 text-right ${toneOf(before)}`}>{signedR(before)}</td>
                  <td className={`py-2 px-2 text-right ${after === null ? 'text-zinc-400' : toneOf(after)}`}>{after === null ? 'Not taken' : signedR(after)}{isOpen && ' open'}</td>
                  <td className={`py-2 pl-2 text-right font-semibold ${toneOf((after ?? 0) - before)}`}>{signedR((after ?? 0) - before)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          {!showsAll && changes.length > CHANGES_SHOWN && <button type="button" onClick={onShowAll} className="replay-button mt-2">{changes.length > MAX_REPLAYED ? `Show the ${MAX_REPLAYED} biggest changes` : `Show all ${changes.length}`}</button>}
        </div>
      )}
      {notes.length > 0 && <p className="text-xs text-zinc-500">{notes.join(' ')}</p>}
    </>
  );
};

const POINTS = 400; // as many as the chart has pixels for

/** Both running totals over the same trades. */
const Curves: React.FC<{ was: number[]; now: number[] }> = ({ was, now }) => {
  const data = useMemo(() => {
    const step = Math.max(1, Math.ceil(was.length / POINTS));
    return was.map((real, trade) => ({ trade, real, changed: now[trade] })).filter((_, i) => i % step === 0 || i === was.length - 1);
  }, [was, now]);
  const asR = (n: number) => `${Number(n.toFixed(2))}R`;
  return (
    <div>
      <div className="flex gap-4 mb-1 text-xs text-zinc-400" aria-hidden="true">
        <span className="flex items-center gap-1.5"><i className="w-4 border-t-2 border-dashed" style={{ borderColor: 'var(--axis-text)' }} />Real</span>
        <span className="flex items-center gap-1.5"><i className="w-4 border-t-2" style={{ borderColor: 'var(--win-color)' }} />With the rule</span>
      </div>
      <div className="h-52" role="img" aria-label={`Running total: ${signedR(was[was.length - 1])} in reality, ${signedR(now[now.length - 1])} with the rule`}>
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
            <CartesianGrid stroke="var(--grid-line)" vertical={false} />
            <XAxis dataKey="trade" stroke="var(--axis-text)" fontSize={11} tickLine={false} axisLine={false} minTickGap={28} />
            <YAxis stroke="var(--axis-text)" fontSize={11} tickLine={false} axisLine={false} width={44} tickFormatter={asR} domain={['auto', 'auto']} />
            <Tooltip
              cursor={{ stroke: 'var(--axis-text)', strokeDasharray: '3 3' }}
              content={({ active, payload }) => {
                const point = active && payload?.[0]?.payload as (typeof data)[number] | undefined;
                return point ? <div className="chart-tip"><p>{point.trade === 0 ? 'Start' : `After trade ${point.trade}`}</p><p>Real {signedR(point.real)}</p><strong className="figure">With the rule {signedR(point.changed)}</strong></div> : null;
              }}
            />
            <ReferenceLine y={0} stroke="var(--axis-text)" strokeOpacity={0.5} strokeDasharray="4 4" />
            <Line isAnimationActive={false} type="linear" dataKey="real" stroke="var(--axis-text)" strokeWidth={1.5} strokeDasharray="5 4" dot={false} activeDot={{ r: 3, strokeWidth: 0 }} />
            <Line isAnimationActive={false} type="linear" dataKey="changed" stroke="var(--win-color)" strokeWidth={2} dot={false} activeDot={{ r: 4, strokeWidth: 0 }} />
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
};
