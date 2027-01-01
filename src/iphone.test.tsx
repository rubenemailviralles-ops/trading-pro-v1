// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { HomeScreenTip } from './components/HomeScreenTip';
import { prepareIphone } from './iphone';

const beIphone = (standalone: boolean) => {
  Object.defineProperty(navigator, 'standalone', { value: standalone, configurable: true });
  Object.defineProperty(navigator, 'maxTouchPoints', { value: 5, configurable: true });
};
const own = { create: URL.createObjectURL, revoke: URL.revokeObjectURL, click: HTMLAnchorElement.prototype.click };

beforeEach(() => {
  localStorage.clear();
  URL.createObjectURL = () => 'blob:http://localhost/1';
  URL.revokeObjectURL = () => {};
});
afterEach(() => {
  cleanup();
  URL.createObjectURL = own.create;
  URL.revokeObjectURL = own.revoke;
  HTMLAnchorElement.prototype.click = own.click;
  for (const name of ['standalone', 'maxTouchPoints', 'share', 'canShare']) delete (navigator as unknown as Record<string, unknown>)[name];
});

describe('the tip to add the app to the Home Screen', () => {
  const tip = (hasTrades = false) => render(<HomeScreenTip canClose hasTrades={hasTrades} onBackup={() => {}} />).container;

  it('shows in the browser of an iPhone only', () => {
    expect(tip().textContent).toBe('');
    beIphone(true);
    expect(tip().textContent).toBe('');
    beIphone(false);
    expect(tip().textContent).toContain('Add to Home Screen');
  });
  it('offers a backup to those who have trades', () => {
    beIphone(false);
    tip();
    expect(screen.queryByText('Save a backup')).toBeNull();
    tip(true);
    expect(screen.getByText('Save a backup')).toBeTruthy();
  });
  it('stays closed', () => {
    beIphone(false);
    tip();
    fireEvent.click(screen.getByLabelText('Close'));
    cleanup();
    expect(tip().textContent).toBe('');
  });
});

describe('files in the app on the Home Screen', () => {
  const download = () => {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['{}'], { type: 'application/json' }));
    link.download = 'backup.json';
    link.click();
    URL.revokeObjectURL(link.href); // as the app does at once
  };

  it('go to the share sheet', () => {
    beIphone(true);
    const sent = vi.fn(async (_: { files: File[] }) => {});
    Object.assign(navigator, { share: sent, canShare: () => true });
    prepareIphone();
    download();
    expect(sent.mock.calls[0][0].files[0]).toMatchObject({ name: 'backup.json', type: 'application/json' });
  });
  it('are left alone in the browser', () => {
    beIphone(false);
    const sent = vi.fn();
    Object.assign(navigator, { share: sent, canShare: () => true });
    HTMLAnchorElement.prototype.click = () => {};
    prepareIphone();
    download();
    expect(sent).not.toHaveBeenCalled();
  });
});
