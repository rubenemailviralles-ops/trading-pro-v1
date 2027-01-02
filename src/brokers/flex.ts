import { toUtc } from '../brokerImport';
import { nameOption } from './contracts';
import type { Execution } from './roundTrips';

// Reads Interactive Brokers' Flex reports. https://www.ibkrguides.com/reportingreference/reportguide/tradesfq.htm

const TYPES = { C: 'C', P: 'P', CALL: 'C', PUT: 'P' } as const;
const MONTHS = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];

/** "20260117;093015", "2026-01-17, 09:30:15" and the like. Reports are in New York time unless the account was set otherwise. */
const readTime = (text: string): number | undefined => {
  const parts = text.match(/(\d{4})-?(\d{2})-?(\d{2})(?:\D+(\d{2}):?(\d{2}):?(\d{2}))?/);
  if (!parts) return undefined;
  const [year, month, day, hour, minute, second] = parts.slice(1).map(p => Number(p ?? NaN));
  if (Number.isNaN(hour)) return Date.UTC(year, month - 1, day, 12);
  return toUtc(Date.UTC(year, month - 1, day, hour, minute, second), 'newyork');
};

export function flexExecutions(report: Document): { executions: Execution[]; hasTrades: boolean } {
  const rows = [...report.getElementsByTagName('Trade')].filter(t => ['', 'EXECUTION'].includes(t.getAttribute('levelOfDetail') ?? ''));
  const executions = rows.flatMap((row): Execution[] => {
    const get = (name: string) => row.getAttribute(name) ?? '';
    const num = (name: string) => Number(get(name)) || 0;
    const at = readTime(get('dateTime') || `${get('tradeDate')};${get('tradeTime')}`);
    const size = Math.abs(num('quantity'));
    if (at === undefined || size === 0) return [];
    const type = TYPES[get('putCall').toUpperCase() as keyof typeof TYPES];
    const expiry = get('expiry').replace(/-/g, '');
    const symbol = type && expiry
      ? nameOption({ root: get('underlyingSymbol') || get('symbol').split(' ')[0], expiry: `${expiry.slice(6, 8)}${MONTHS[Number(expiry.slice(4, 6)) - 1]}${expiry.slice(2, 4)}`, strike: num('strike'), type })
      : get('symbol').replace('.', get('assetCategory') === 'CASH' ? '/' : '.');
    const indicator = get('openCloseIndicator');
    return [{
      symbol, size, at, side: /^sell/i.test(get('buySell')) || (!get('buySell') && num('quantity') < 0) ? 'sell' : 'buy', price: num('tradePrice'), fee: -num('ibCommission') || 0,
      // One that turned a position round is both, and is worked out from what was held
      effect: indicator === 'O' ? 'open' : indicator === 'C' ? 'close' : undefined, currency: get('currency') || undefined, pointValue: num('multiplier') || 1,
    }];
  });
  // Turning a position round mixes the two ways of counting, so the marks are left out for that market
  const mixed = new Set(executions.filter(e => !e.effect).map(e => e.symbol));
  return { executions: executions.map(e => (mixed.has(e.symbol) ? { ...e, effect: undefined } : e)).sort((a, b) => a.at - b.at), hasTrades: rows.length > 0 || report.getElementsByTagName('Trades').length > 0 };
}
