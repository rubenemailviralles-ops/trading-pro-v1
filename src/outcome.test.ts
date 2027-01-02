import { expect, it } from 'vitest';
import { computeOutcomeAndR } from './outcome';

const long = { direction: 'long' as const, entryPrice: 100, stopLoss: 90 };
const short = { direction: 'short' as const, entryPrice: 100, stopLoss: 110 };

it('goes by the entry and the exit', () => {
  expect(computeOutcomeAndR(long, 115)).toEqual({ status: 'won', rMultiple: 1.5 });
  expect(computeOutcomeAndR(long, 90, 'won')).toEqual({ status: 'lost', rMultiple: -1 });
  expect(computeOutcomeAndR(short, 92, 'lost')).toEqual({ status: 'won', rMultiple: 0.8 });
  expect(computeOutcomeAndR(short, 100)).toEqual({ status: 'breakeven', rMultiple: 0 });
  expect(computeOutcomeAndR(long, 101, 'breakeven').status).toBe('breakeven');
});

it('never takes a stop in profit for a loss, and does not guess its R', () => {
  expect(computeOutcomeAndR({ ...long, stopLoss: 110 }, 110)).toEqual({ status: 'won', rMultiple: undefined });
  expect(computeOutcomeAndR({ ...short, stopLoss: 95 }, 95)).toEqual({ status: 'won', rMultiple: undefined });
  expect(computeOutcomeAndR({ ...long, stopLoss: undefined }, 99).status).toBe('lost');
});
