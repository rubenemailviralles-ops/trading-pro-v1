import { PropRules } from './settings';

// The challenges of prop firms, step by step. Copied by hand from the firms' own pages, which the form links to. Limits
// that a firm writes in money are turned into shares of the account size.

export const PROGRAMS_CHECKED = '2 January 2027';

export interface PropProgram {
  id: string;
  firm: string;
  /** What the firm calls it. */
  name: string;
  url?: string;
  /** The sizes it is sold in, when its rules depend on them. Otherwise any size will do. */
  sizes: number[];
  /** The rules of each step for a size. The last one is the funded account. */
  steps: (size: number) => PropRules[];
}

const share = (money: number, size: number) => Number(((money * 100) / size).toFixed(4));

/** No rules at all, on the clock of most forex firms. */
export const NO_RULES: PropRules = {
  target: 0, dailyLoss: 0, dailyPauses: false, totalLoss: 0, totalLossMode: 'fixed', lockAbove: 0, minDays: 0, dayProfit: 0, bestDay: 0, bestDayOf: 'profit',
  maxDays: 0, newsMinutes: 0, noWeekend: false, dayStart: '00:00', dayZone: 'Europe/Athens',
};
const PRAGUE = { ...NO_RULES, dayZone: 'Europe/Prague' };
const CHICAGO = { ...NO_RULES, dayStart: '17:00', dayZone: 'America/Chicago' };
const NEW_YORK = { ...NO_RULES, dayStart: '18:00', dayZone: 'America/New_York' };

/** What futures firms set for each size in dollars. */
const pick = (size: number, table: Record<number, number>) => share(table[size] ?? 0, size);
const APEX = {
  sizes: [25_000, 50_000, 100_000, 150_000], target: { 25_000: 1500, 50_000: 3000, 100_000: 6000, 150_000: 9000 }, loss: { 25_000: 1000, 50_000: 2000, 100_000: 3000, 150_000: 4000 },
  daily: { 25_000: 500, 50_000: 1000, 100_000: 1500, 150_000: 2000 },
};
const WIDE_LOSS = { 25_000: 1000, 50_000: 2000, 100_000: 3000, 150_000: 4500 };

const breakout = (id: string, name: string, target: number, dailyLoss: number, totalLoss: number): PropProgram => ({
  id, firm: 'Breakout', name, url: 'https://www.breakoutprop.com/program-rules/', sizes: [5000, 10_000, 25_000, 50_000, 100_000],
  steps: () => { const rules = { ...NO_RULES, dailyLoss, totalLoss, dayStart: '00:30', dayZone: 'UTC' }; return [{ ...rules, target }, rules]; },
});

export const PROP_PROGRAMS: PropProgram[] = [
  {
    id: 'ftmo-2', firm: 'FTMO', name: '2-Step Challenge', url: 'https://ftmo.com/en/trading-objectives', sizes: [],
    steps: () => {
      const rules = { ...PRAGUE, dailyLoss: 5, totalLoss: 10 };
      return [{ ...rules, target: 10, minDays: 4 }, { ...rules, target: 5, minDays: 4 }, { ...rules, newsMinutes: 2, noWeekend: true }];
    },
  },
  {
    id: 'ftmo-1', firm: 'FTMO', name: '1-Step Challenge', url: 'https://ftmo.com/en/trading-objectives', sizes: [],
    steps: () => {
      const rules: PropRules = { ...PRAGUE, dailyLoss: 3, totalLoss: 10, totalLossMode: 'daily', bestDay: 50 };
      return [{ ...rules, target: 10 }, { ...rules, newsMinutes: 2, noWeekend: true }];
    },
  },
  {
    id: 'topstep', firm: 'Topstep', name: 'Trading Combine', url: 'https://help.topstep.com/en/articles/8284197-trading-combine-parameters', sizes: [50_000, 100_000, 150_000],
    steps: size => {
      const rules: PropRules = { ...CHICAGO, dailyLoss: 2, dailyPauses: true, totalLoss: pick(size, WIDE_LOSS), totalLossMode: 'daily-to-start' };
      return [{ ...rules, target: 6, minDays: 2, bestDay: 55, bestDayOf: 'target' }, { ...rules, minDays: 5, dayProfit: share(150, size) }];
    },
  },
  {
    id: 'apex-eod', firm: 'Apex', name: 'End of day drawdown', url: 'https://apextraderfunding.com/help-center/eod-trailing-drawdown-accounts/eod-evaluations/', sizes: APEX.sizes,
    steps: size => {
      const rules = { ...NEW_YORK, totalLoss: pick(size, APEX.loss) };
      return [
        { ...rules, target: 6, dailyLoss: pick(size, APEX.daily), dailyPauses: true, totalLossMode: 'daily', maxDays: 30 },
        { ...rules, totalLossMode: 'daily-to-start', lockAbove: share(100, size), minDays: 5, dayProfit: pick(size, { 25_000: 100, 50_000: 250, 100_000: 300, 150_000: 350 }), bestDay: 50 },
      ];
    },
  },
  {
    id: 'apex-intraday', firm: 'Apex', name: 'Intraday drawdown', url: 'https://apextraderfunding.com/help-center/evaluation-accounts-ea/intraday-trailing-drawdown-evaluations/', sizes: APEX.sizes,
    steps: size => {
      const rules = { ...NEW_YORK, totalLoss: pick(size, APEX.loss) };
      return [
        { ...rules, target: 6, totalLossMode: 'always', maxDays: 30 },
        { ...rules, totalLossMode: 'always-to-start', lockAbove: share(100, size), minDays: 5, dayProfit: pick(size, { 25_000: 100, 50_000: 200, 100_000: 250, 150_000: 300 }), bestDay: 50 },
      ];
    },
  },
  {
    id: 'tradeify-select', firm: 'Tradeify', name: 'Select', url: 'https://help.tradeify.co/en/articles/12853921-select-evaluation-accounts', sizes: [25_000, 50_000, 100_000, 150_000],
    steps: size => {
      const rules: PropRules = { ...NEW_YORK, totalLoss: pick(size, WIDE_LOSS), totalLossMode: 'daily-to-start', lockAbove: share(100, size) };
      return [{ ...rules, target: 6, minDays: 3, bestDay: 40 }, { ...rules, minDays: 5, dayProfit: 0.01 }];
    },
  },
  {
    id: 'mffu-rapid', firm: 'My Funded Futures', name: 'Rapid EOD', url: 'https://help.myfundedfutures.com/en/articles/16158363-rapid-eod-50k-a-comprehensive-look', sizes: [50_000],
    steps: size => {
      const rules = { ...NEW_YORK, totalLoss: 4 };
      return [{ ...rules, target: 6, totalLossMode: 'daily', minDays: 4, bestDay: 30 }, { ...rules, totalLossMode: 'daily-to-start', lockAbove: share(100, size), newsMinutes: 2 }];
    },
  },
  {
    id: 'tpt-eod', firm: 'Take Profit Trader', name: 'EOD plan', url: 'https://takeprofittraderhelp.zendesk.com/hc/en-us/articles/40866438043037-EOD-Plan-Overview-Specifications', sizes: [25_000, 50_000, 150_000],
    steps: size => {
      // Under the starting balance the daily limit ends the account, so it counts as the end everywhere
      const rules: PropRules = { ...NEW_YORK, dailyLoss: pick(size, { 25_000: 500, 50_000: 1000, 150_000: 2500 }), totalLoss: pick(size, WIDE_LOSS), totalLossMode: 'daily-to-start' };
      return [{ ...rules, target: 6, minDays: 3, bestDay: 50 }, { ...rules, newsMinutes: 1 }];
    },
  },
  {
    id: 'fundednext-2', firm: 'FundedNext', name: 'Stellar 2-Step', url: 'https://help.fundednext.com/en/articles/17255124-stellar-2-step-challenge', sizes: [],
    steps: () => { const rules = { ...NO_RULES, dailyLoss: 5, totalLoss: 10 }; return [{ ...rules, target: 8, minDays: 5 }, { ...rules, target: 5, minDays: 5 }, { ...rules, newsMinutes: 5 }]; },
  },
  {
    id: 'fundednext-1', firm: 'FundedNext', name: 'Stellar 1-Step', url: 'https://help.fundednext.com/en/articles/17252927-stellar-1-step-account', sizes: [],
    steps: () => { const rules = { ...NO_RULES, dailyLoss: 3, totalLoss: 6 }; return [{ ...rules, target: 10, minDays: 2 }, { ...rules, newsMinutes: 5 }]; },
  },
  {
    id: 'the5ers-high-stakes', firm: 'The5ers', name: 'High Stakes', url: 'https://the5ers.com/challenge-programs-bootcamp-high-stakes-hyper-growth-explained/', sizes: [],
    steps: () => {
      const rules = { ...NO_RULES, dailyLoss: 5, totalLoss: 10, newsMinutes: 2 };
      return [{ ...rules, target: 10, minDays: 3, dayProfit: 0.5 }, { ...rules, target: 5, minDays: 3, dayProfit: 0.5 }, rules];
    },
  },
  {
    id: 'the5ers-hyper-growth', firm: 'The5ers', name: 'Hyper Growth', url: 'https://the5ers.com/challenge-programs-bootcamp-high-stakes-hyper-growth-explained/', sizes: [],
    steps: () => { const rules = { ...NO_RULES, dailyLoss: 3, dailyPauses: true, totalLoss: 6 }; return [{ ...rules, target: 10 }, rules]; },
  },
  breakout('breakout-classic', '1-Step Classic', 10, 4, 6),
  breakout('breakout-pro', '1-Step Pro', 12, 3, 5),
  breakout('breakout-turbo', '1-Step Turbo', 9, 3, 3),
];

export const programOf = (id: string | null): PropProgram | undefined => PROP_PROGRAMS.find(p => p.id === id);
/** The size that a comparison starts with. */
export const usualSize = ({ sizes }: PropProgram): number => [50_000, 100_000].find(s => sizes.includes(s)) ?? 100_000;
/** The name for an account, such as "FTMO 2-Step Challenge 100K". */
export const programName = ({ firm, name }: PropProgram, size: number): string => `${firm} ${name} ${size % 1000 === 0 ? `${size / 1000}K` : size}`;
