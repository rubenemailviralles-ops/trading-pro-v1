// @vitest-environment jsdom
import { expect, it } from 'vitest';
import { readStrategy } from './describe';
import { findMarket } from './markets';

it.each([
  ['my demand zone', 'box'], ['my order block', 'box'], ['my drawn fair value gap', 'box'], ['my breaker block', 'box'], ['my trading range', 'box'],
  ['my support line', 'level'], ['my buy-side liquidity', 'level'], ['my BOS line', 'line'], ['my golden pocket', 'fib0.618'], ['my optimal trade entry', 'fib'], ['my fib targets', 'fib'],
  ['my double top', 'pattern'], ['my Gartley', 'pattern'], ['my cup and handle', 'pattern'], ['my falling wedge', 'pattern'], ['my bull flag', 'pattern'],
])('reads "%s" as the drawing', (words, kind) => {
  const refs = (text: string) => [...JSON.stringify(readStrategy(text, findMarket('BTCUSDT'), 'UTC')).matchAll(/"left":"(drawn-[\w.-]+)"/g)].map(m => m[1]);
  expect(refs(`Buy when price bounces off ${words}`)).toContain(`drawn-bounce-up.${kind}`);
  expect(refs(`Sell when price breaks below ${words}`)).toContain(`drawn-break-down.${kind}`);
});
