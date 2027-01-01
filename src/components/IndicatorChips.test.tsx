// @vitest-environment jsdom
import React from 'react';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { readIndicators } from '../replay/indicators';
import { IndicatorChips, useIndicatorTools } from './replay/IndicatorTools';

const Chart = () => {
  const tools = useIndicatorTools();
  return <><IndicatorChips tools={tools} /><output>{tools.shown.map(i => i.key).join()}</output><p>{tools.editedKey}</p></>;
};
const drawn = () => document.querySelector('output')!.textContent;
const press = (name: string) => fireEvent.click(screen.getByRole('button', { name }));

beforeEach(() => localStorage.clear());
afterEach(cleanup);

it('hides an indicator without losing it, also after a reload', () => {
  render(<Chart />);
  expect(drawn()).toBe('ema-20,ema-50');
  press('Hide Exponential moving average 20');
  expect(drawn()).toBe('ema-50');
  expect(readIndicators([]).map(i => [i.key, Boolean(i.isHidden)])).toEqual([['ema-20', true], ['ema-50', false]]);
  cleanup();
  render(<Chart />);
  expect(drawn()).toBe('ema-50');
  press('Show Exponential moving average 20');
  expect(drawn()).toBe('ema-20,ema-50');
});

it('opens the settings of the right copy, and removes only that one', () => {
  render(<Chart />);
  const last = (start: string) => screen.getAllByRole('button').filter(b => b.getAttribute('aria-label')?.match(start)).pop()!;
  fireEvent.click(last('settings$'));
  expect(document.querySelector('p')!.textContent).toBe('ema-50');
  fireEvent.click(last('^Remove'));
  expect(drawn()).toBe('ema-20');
});
