import { followedPlan, maxDrawdownR, sortChronologically } from './analytics';
import { BacktestTrade, LiveTrade } from './types';

/** With fewer trades than this, a test says too little to compare with */
export const FEWEST_TESTS = 20;
/** And with fewer live trades than this, one trade still decides the result */
export const FEWEST_LIVE = 10;
const RUNS = 2000;
/** Total and worst drop are looked at separately, so each gets half of the 1 in 20 that chance may cause */
const RARE = 0.025;
const MOST_STEPS = 60;

export interface RScore {
  trades: number;
  winRate: number;
  averageR: number;
  totalR: number;
  averageWin: number;
  /** What a trade that did not win cost on average, as a positive number */
  averageLoss: number;
  /** The biggest fall from a high, in R */
  worstDrop: number;
}

/**
 * no-test: nothing to compare with. few-tests: too few. no-live: no closed live trades. early: too few of those.
 * worse and better: fewer than 1 in 20 runs of as many trades from the test would be this far off by luck.
 */
export type Comparison = 'no-test' | 'few-tests' | 'no-live' | 'early' | 'worse' | 'in-line' | 'better';

export interface AgainstTest {
  status: Comparison;
  live: RScore;
  test: RScore;
  /** Live trades without a result in R, which can't be compared */
  unmeasured: number;
  /** What the same number of trades from the test would mostly give. Null without enough of a test or live trades. */
  expected: { low: number; high: number; worstDrop: number } | null;
  /** The running total after each live trade, with the range that the test makes likely */
  path: { trade: number; live: number; range: [number, number]; middle: number }[];
  /** What explains the difference, the biggest first */
  reasons: string[];
}

const sum = (ns: number[]) => ns.reduce((total, n) => total + n, 0);
const mean = (ns: number[]) => (ns.length === 0 ? 0 : sum(ns) / ns.length);

export const scoreR = (rs: number[]): RScore => {
  const wins = rs.filter(r => r > 0);
  return {
    trades: rs.length, winRate: rs.length === 0 ? 0 : (wins.length / rs.length) * 100, averageR: mean(rs), totalR: sum(rs),
    averageWin: mean(wins), averageLoss: -mean(rs.filter(r => r <= 0)) || 0, worstDrop: maxDrawdownR(rs),
  };
};

const hasR = <T extends { rMultiple?: number | '' }>(trade: T): trade is T & { rMultiple: number } => typeof trade.rMultiple === 'number' && Number.isFinite(trade.rMultiple);
const signed = (r: number) => `${r > 0 ? '+' : ''}${r.toFixed(2)}R`;
const pairKey = (pair: string | undefined) => (pair ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '');

/**
 * Trades the test again many times, each time as many trades as were made live. Each run first draws its own version
 * of the test, because a test of a few dozen trades is itself partly luck.
 */
const simulate = (tests: number[], count: number, mostSteps: number) => {
  let seed = 20_270_101;
  /** A whole number below n, from the quick generator called mulberry32 */
  const below = (n: number) => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return Math.floor((((t ^ (t >>> 14)) >>> 0) / 4294967296) * n);
  };
  const stepCount = Math.min(count, mostSteps);
  const steps = Array.from({ length: stepCount }, (_, i) => Math.round(((i + 1) * count) / stepCount));
  const totals = steps.map(() => new Float64Array(RUNS));
  const drops = new Float64Array(RUNS);
  const own = new Float64Array(tests.length);
  const drawnIn = new Int32Array(tests.length).fill(-1); // the run that each result of "own" is from
  for (let run = 0; run < RUNS; run++) {
    let [total, peak, drop, step] = [0, 0, 0, 0];
    for (let i = 1; i <= count; i++) {
      const at = below(tests.length);
      if (drawnIn[at] !== run) { own[at] = tests[below(tests.length)]; drawnIn[at] = run; }
      total += own[at];
      peak = Math.max(peak, total);
      drop = Math.max(drop, peak - total);
      if (i === steps[step]) totals[step++][run] = total;
    }
    drops[run] = drop;
  }
  [...totals, drops].forEach(list => list.sort());
  return { steps, totals, drops };
};
const at = (sorted: Float64Array, share: number) => sorted[Math.min(sorted.length - 1, Math.floor(share * sorted.length))];
const shareOf = (list: Float64Array, test: (n: number) => boolean) => list.reduce((n, v) => n + Number(test(v)), 0) / list.length;
const EVEN = 1e-9; // sums of the same results in another order differ by less than this

const findReasons = (live: RScore, test: RScore, trades: LiveTrade[], tests: BacktestTrade[]): string[] => {
  const [p, q] = [live.winRate / 100, test.winRate / 100];
  // These three add up to the whole difference per trade
  const parts = [
    { by: (p - q) * (test.averageWin + test.averageLoss), text: `You won ${live.winRate.toFixed(0)}% of trades, against ${test.winRate.toFixed(0)}% in the test.` },
    { by: p * (live.averageWin - test.averageWin), text: `Your winners made ${signed(live.averageWin)} on average, against ${signed(test.averageWin)} in the test.` },
    { by: -(1 - p) * (live.averageLoss - test.averageLoss), text: `Your losers cost ${live.averageLoss.toFixed(2)}R on average, against ${test.averageLoss.toFixed(2)}R in the test.` },
  ];
  const whole = live.averageR - test.averageR;
  const reasons = parts.filter(part => Math.sign(part.by) === Math.sign(whole) && Math.abs(part.by) >= 0.05).sort((a, b) => Math.abs(b.by) - Math.abs(a.by)).slice(0, 2).map(part => part.text);

  const broken = trades.filter(t => followedPlan(t) === false).map(t => t.rMultiple ?? 0);
  const kept = trades.filter(t => followedPlan(t) === true).map(t => t.rMultiple ?? 0);
  if (broken.length >= 3 && kept.length >= 3 && mean(broken) < mean(kept)) {
    reasons.push(`The ${broken.length} trades where you broke a rule made ${signed(mean(broken))} on average. The ${kept.length} where you followed them all made ${signed(mean(kept))}.`);
  }
  const tested = new Set(tests.map(t => pairKey(t.pair)).filter(Boolean));
  const others = trades.filter(t => pairKey(t.pair) && !tested.has(pairKey(t.pair)));
  if (tested.size > 0 && others.length > 0) {
    const names = [...new Set(others.map(t => t.pair))];
    reasons.push(`${others.length} of your ${trades.length} live trades ${others.length === 1 ? 'was' : 'were'} on ${names.slice(0, 3).join(', ')}${names.length > 3 ? ' and more' : ''}, which the test never covered.`);
  }
  return reasons;
};

/**
 * Whether a system's live trades do as well as its backtests, or worse than bad luck can explain. The same trades always
 * give the same answer. Without the path, which only a chart needs, it is several times faster.
 */
export const compareWithTest = (tests: BacktestTrade[], liveTrades: LiveTrade[], { withPath = true } = {}): AgainstTest => {
  const tested = tests.filter(t => t.outcome !== '').filter(hasR);
  const closed = sortChronologically(liveTrades.filter(t => t.status !== 'active'));
  const measured = closed.filter(hasR);
  const [testR, liveR] = [tested.map(t => t.rMultiple), measured.map(t => t.rMultiple)];
  const [live, test] = [scoreR(liveR), scoreR(testR)];
  const base = { live, test, unmeasured: closed.length - measured.length, expected: null, path: [], reasons: [] };
  if (testR.length === 0) return { ...base, status: 'no-test' };
  if (testR.length < FEWEST_TESTS) return { ...base, status: 'few-tests' };
  if (liveR.length === 0) return { ...base, status: 'no-live' };

  const { steps, totals, drops } = simulate(testR, liveR.length, withPath ? MOST_STEPS : 1);
  const end = totals[totals.length - 1];
  const expected = { low: at(end, RARE), high: at(end, 1 - RARE), worstDrop: at(drops, 1 - RARE) };
  let total = 0;
  const running = liveR.map(r => (total += r));
  const path = !withPath ? [] : [
    { trade: 0, live: 0, range: [0, 0] as [number, number], middle: 0 },
    ...steps.map((trade, i) => ({ trade, live: running[trade - 1], range: [at(totals[i], RARE), at(totals[i], 1 - RARE)] as [number, number], middle: at(totals[i], 0.5) })),
  ];
  const status: Comparison = liveR.length < FEWEST_LIVE ? 'early'
    : shareOf(end, n => n <= live.totalR + EVEN) < RARE || shareOf(drops, n => n >= live.worstDrop - EVEN) < RARE ? 'worse'
      : shareOf(end, n => n >= live.totalR - EVEN) < RARE ? 'better' : 'in-line';
  return { ...base, status, expected, path, reasons: liveR.length < FEWEST_LIVE ? [] : findReasons(live, test, measured, tested) };
};

export interface AgainstVerdict { tone: 'good' | 'mixed' | 'bad'; label: string; title: string; text: string }

const r1 = (r: number) => `${r > 0 ? '+' : ''}${Number(r.toFixed(1))}R`;
const many = (n: number, one: string) => `${n} ${n === 1 ? one : `${one}s`}`;

/** The comparison in words. */
export const judgeAgainst = ({ status, live, test, expected }: AgainstTest): AgainstVerdict => {
  const range = expected && `From its test, ${many(live.trades, 'trade')} should give between ${r1(expected.low)} and ${r1(expected.high)}, 19 times out of 20.`;
  switch (status) {
    case 'no-test': return { tone: 'mixed', label: 'No test', title: 'No test to compare with', text: 'Add backtests to this system, or save a strategy test as a system.' };
    case 'few-tests': return { tone: 'mixed', label: 'Test too short', title: 'The test is too short', text: `It has ${many(test.trades, 'trade')}. Add ${FEWEST_TESTS - test.trades} more to compare.` };
    case 'no-live': return { tone: 'mixed', label: 'No live trades', title: 'No live trades yet', text: 'Close a live trade with this system to start the comparison.' };
    case 'early': return { tone: 'mixed', label: 'Too early', title: 'Too early to tell', text: `You closed ${many(live.trades, 'live trade')}. After ${FEWEST_LIVE - live.trades} more I can compare them. ${range}` };
    case 'worse': return expected && live.totalR >= expected.low
      ? { tone: 'bad', label: 'Worse than test', title: 'Its drop is deeper than in the test', text: `It fell ${live.worstDrop.toFixed(1)}R from its high. From its test, a fall of more than ${expected.worstDrop.toFixed(1)}R in ${live.trades} trades is rare. Trade it smaller or on demo until you know why.` }
      : { tone: 'bad', label: 'Worse than test', title: 'Doing worse than in its test', text: `It made ${r1(live.totalR)}. ${range} Bad luck alone rarely explains that, so trade it smaller or on demo until you know why.` };
    case 'better': return { tone: 'good', label: 'Better than test', title: 'Doing better than in its test', text: `It made ${r1(live.totalR)}. ${range} Don’t count on that lasting.` };
    case 'in-line': return test.totalR <= 0
      ? { tone: 'mixed', label: 'As tested', title: 'As in its test, which lost money', text: `It made ${r1(live.totalR)}. ${range} The system needs better rules before more live trades.` }
      : { tone: 'good', label: 'As tested', title: 'In line with its test', text: `It made ${r1(live.totalR)}. ${range}` };
  }
};
