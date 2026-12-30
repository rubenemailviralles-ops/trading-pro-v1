// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, expect, it } from 'vitest';
import { CHART_LOOK_SETTING, DEFAULT_LOOK, parseLook } from '../replay/chartLook';
import { ChartNewsSetting } from './ChartNewsSetting';

afterEach(() => { cleanup(); localStorage.clear(); });

it('hides news on the charts, stays off, and leaves the rest of the look alone', () => {
  localStorage.setItem(CHART_LOOK_SETTING, JSON.stringify({ ...DEFAULT_LOOK, type: 'bars' }));
  render(<ChartNewsSetting />);
  fireEvent.click(screen.getByRole('switch'));
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  expect(parseLook(localStorage.getItem(CHART_LOOK_SETTING))).toEqual({ ...DEFAULT_LOOK, type: 'bars', hasNews: false });
});
