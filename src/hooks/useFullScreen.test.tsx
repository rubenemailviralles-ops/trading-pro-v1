// @vitest-environment jsdom
import React, { useRef } from 'react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useFullScreen } from './useFullScreen';

let see: (ratio: number) => void;
const orientation = Object.assign(new EventTarget(), { type: 'portrait-primary' });
const turn = (type: string) => act(() => { orientation.type = type; orientation.dispatchEvent(new Event('change')); });

const Chart = () => {
  const frame = useRef<HTMLDivElement>(null);
  const { isFull, toggle } = useFullScreen(frame);
  return <div ref={frame}><div className="replay-canvas" /><button type="button" onClick={toggle}>{isFull ? 'Leave' : 'Open'}</button></div>;
};
const isFull = () => screen.getByRole('button').textContent === 'Leave';

beforeEach(() => {
  orientation.type = 'portrait-primary';
  vi.stubGlobal('screen', Object.assign(Object.create(window.screen), { orientation }));
  vi.stubGlobal('matchMedia', () => ({ matches: true }));
  vi.stubGlobal('IntersectionObserver', class {
    constructor(tell: (entries: { intersectionRatio: number }[]) => void) { see = ratio => tell([{ intersectionRatio: ratio }]); }
    observe() {}
    disconnect() {}
  });
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens when the device is turned with the chart in view, and closes when it is turned back', () => {
  render(<Chart />);
  see(1);
  turn('landscape-primary');
  expect(isFull()).toBe(true);
  turn('portrait-primary');
  expect(isFull()).toBe(false);
});

it('leaves the page alone when the chart is out of view or a window is open', () => {
  render(<Chart />);
  see(0.1);
  turn('landscape-primary');
  expect(isFull()).toBe(false);
  turn('portrait-primary');
  see(1);
  const other = document.body.appendChild(document.createElement('div'));
  other.className = 'fixed inset-0';
  turn('landscape-primary');
  expect(isFull()).toBe(false);
  other.remove();
});

it('stays open through a turn when it was opened with the button', () => {
  render(<Chart />);
  see(1);
  fireEvent.click(screen.getByRole('button'));
  turn('landscape-primary');
  turn('portrait-primary');
  expect(isFull()).toBe(true);
});
