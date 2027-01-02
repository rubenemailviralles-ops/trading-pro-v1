// @vitest-environment jsdom
import { IDBFactory } from 'fake-indexeddb';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

// The first test loads the whole app, which can take over five seconds on a busy machine
vi.setConfig({ testTimeout: 20_000 });

const open = async () => {
  vi.resetModules();
  const { default: App } = await import('./App');
  render(<App />);
  await screen.findByRole('button', { name: 'Overview' });
};
const panels = () => [...document.querySelectorAll('.dashboard .panel')].map(p => p.id.replace('block-', ''));

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal('indexedDB', new IDBFactory());
  // A PC: wider than every "max-width" the app asks about
  window.matchMedia = vi.fn((query: string) => ({ matches: query.includes('min-width'), addEventListener: vi.fn(), removeEventListener: vi.fn() })) as never;
});
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it('opens on a short overview, keeps every panel within one click, and remembers the view', async () => {
  await open();
  const always = ['workspace-header', 'backtest-selector', 'systems-sidebar'];
  expect(panels().sort()).toEqual([...always, 'system-details', 'cumulative-progression'].sort());

  const seen = new Set<string>();
  for (const name of ['Trades', 'Details', 'Timing']) {
    fireEvent.click(screen.getByRole('button', { name }));
    expect(panels()).toEqual(expect.arrayContaining(always));
    panels().forEach(id => seen.add(id));
  }
  fireEvent.click(screen.getByRole('button', { name: 'Everything' }));
  expect([...seen].sort()).toEqual(panels().sort());

  cleanup();
  await open();
  await waitFor(() => expect(screen.getByRole('button', { name: 'Everything' }).getAttribute('aria-pressed')).toBe('true'));
});
