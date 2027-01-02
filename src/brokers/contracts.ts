// What a market is, read from the name a broker gives it.

/** Money that one contract makes when its price moves by one point, in the contract's own currency. */
const FUTURES: Record<string, number> = {
  ES: 50, MES: 5, NQ: 20, MNQ: 2, YM: 5, MYM: 0.5, RTY: 50, M2K: 5, EMD: 100, NKD: 5,
  CL: 1000, MCL: 100, QM: 500, NG: 10000, MNG: 1000, QG: 2500, RB: 42000, HO: 42000, BZ: 1000,
  GC: 100, MGC: 10, SI: 5000, SIL: 1000, HG: 25000, MHG: 2500, PL: 50, PA: 100,
  '6E': 125000, M6E: 12500, '6B': 62500, M6B: 6250, '6J': 12500000, '6A': 100000, M6A: 10000, '6C': 100000, '6S': 125000, '6N': 100000, '6M': 500000,
  ZB: 1000, UB: 1000, ZN: 1000, TN: 1000, ZF: 1000, ZT: 2000,
  ZC: 50, ZS: 50, ZW: 50, ZL: 600, ZM: 100, LE: 400, HE: 400, GF: 500,
  BTC: 5, MBT: 0.1, ETH: 50, MET: 0.1,
  FDAX: 25, FDXM: 5, FDXS: 1, FESX: 10, FSXE: 1, FGBL: 1000, FGBM: 1000, FGBS: 1000,
};
const ROOTS = Object.keys(FUTURES).sort((a, b) => b.length - a.length).join('|');
// ESZ6, /ESZ26:XCME, ES 12-26, ES DEC26
const FUTURE = new RegExp(`^[/@]?(${ROOTS})(?:[FGHJKMNQUVXZ]\\d{1,2}|\\s+\\d{2}-\\d{2}|\\s+(?:JAN|FEB|MAR|APR|MAY|JUN|JUL|AUG|SEP|OCT|NOV|DEC)\\s?\\d{2})(?:[:.@].*)?$`);

const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

export interface Option { root: string; expiry: string; strike: number; type: 'C' | 'P' }

/** Reads the ways in which brokers write options, such as "AAPL  260117C00200000" or "AAPL 1/17/2026 Call $200.00". */
export function readOption(text: string): Option | null {
  const name = text.trim().toUpperCase().replace(/\s+/g, ' ');
  const make = (root: string, year: number, month: number, day: number, strike: number, type: string): Option | null =>
    (month >= 1 && month <= 12 && day >= 1 && day <= 31 && strike > 0 ? { root, expiry: `${String(day).padStart(2, '0')}${MONTHS[month - 1]}${String(year % 100).padStart(2, '0')}`, strike, type: type[0] as 'C' | 'P' } : null);

  const code = name.match(/^[-.]?([A-Z][A-Z.]{0,5}\d?) ?(\d{2})(\d{2})(\d{2})([CP])(\d{8}|\d+(?:\.\d+)?)$/);
  if (code) return make(code[1], Number(code[2]), Number(code[3]), Number(code[4]), code[6].length === 8 ? Number(code[6]) / 1000 : Number(code[6]), code[5]);
  const dated = name.match(/^([A-Z][A-Z.]{0,5}) (\d{1,2})\/(\d{1,2})\/(\d{4}|\d{2}) (?:(CALL|PUT|C|P) \$?([\d,.]+)|\$?([\d,.]+) (CALL|PUT|C|P))\b/);
  if (dated) return make(dated[1], Number(dated[4]), Number(dated[2]), Number(dated[3]), Number((dated[6] ?? dated[7]).replace(/,/g, '')), dated[5] ?? dated[8]);
  const worded = name.match(/^([A-Z][A-Z.]{0,5}) (\d{1,2}) ?([A-Z]{3}) ?'?(\d{4}|\d{2}) \$?([\d,.]+) ?(CALL|PUT|C|P)$/);
  if (worded) return make(worded[1], Number(worded[4]), MONTHS.indexOf(worded[3]) + 1, Number(worded[2]), Number(worded[5].replace(/,/g, '')), worded[6]);
  return null;
}
export const nameOption = ({ root, expiry, strike, type }: Option): string => `${root} ${expiry} ${strike}${type}`;

const CURRENCY = 'USD|EUR|GBP|JPY|CHF|AUD|NZD|CAD|SEK|NOK|DKK|PLN|HUF|CZK|TRY|ZAR|MXN|SGD|HKD|CNH|XAU|XAG';
const FOREX = new RegExp(`^(${CURRENCY})[/._-]?(${CURRENCY})`);

/**
 * What one unit makes when the price moves by one. Undefined where a broker may count in units or in lots, as the
 * money result would be a guess then.
 */
export function valueOfPoint(symbol: string): number | undefined {
  const name = symbol.trim().toUpperCase();
  const future = name.match(FUTURE);
  if (future) return FUTURES[future[1]];
  if (readOption(name)) return 100;
  if (FOREX.test(name)) return undefined;
  if (/^[A-Z]{1,5}([./][A-Z]{1,2})?$/.test(name)) return 1;
  return /^[A-Z0-9]{2,}[/_-]?(USDT|USDC|USD|EUR|BTC|ETH)$/.test(name) ? 1 : undefined;
}
