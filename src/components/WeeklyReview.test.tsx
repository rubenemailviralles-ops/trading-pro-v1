// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { LiveTrade } from '../types';
import { WeeklyReview } from './WeeklyReview';

const trades = ['2026-12-15', '2026-12-22'].map((date, i): LiveTrade => ({
  id: String(i), systemId: 's1', tradeNumber: i, pair: 'EUR/USD', direction: 'long', entryPrice: 1, stopLoss: 0.9,
  status: 'lost', rMultiple: -1, notes: 'Jumped in', date, time: '10:00', mistakes: ['Chased price'], image: 'data:image/png;base64,PICTURE',
}));

const reply = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const written = {
  headline: 'You chased twice', summary: 'Both losses came from late entries.', focus: ['Wait for the retest'],
  mistakes: [{ id: 'm1', comment: 'Set an alert instead.' }], setups: [],
};
const message = (changes = {}) => ({
  id: 'msg_1', type: 'message', role: 'assistant', model: 'claude-opus-5-6', stop_reason: 'end_turn', stop_sequence: null,
  content: [{ type: 'text', text: JSON.stringify(written) }], usage: { input_tokens: 5000, output_tokens: 2000 }, ...changes,
});

const fetchMock = vi.fn();
const open = () => render(<WeeklyReview trades={trades} systems={[]} language="English" />);
const connect = () => {
  localStorage.setItem('ai_review_on', 'true');
  localStorage.setItem('anthropic_api_key', 'sk-test');
};

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('starts with the AI off and contacts nobody', () => {
  open();
  expect(screen.getByRole('switch').getAttribute('aria-checked')).toBe('false');
  expect(screen.getByText('Chased price')).toBeTruthy();
  expect(screen.queryByText('Write this review')).toBeNull();
  expect(fetchMock).not.toHaveBeenCalled();
});

it('asks for a key when switched on, and keeps it only if Anthropic accepts it', async () => {
  open();
  fireEvent.click(screen.getByRole('switch'));
  fetchMock.mockImplementation(async () => reply({ type: 'error', error: { type: 'authentication_error', message: 'invalid' } }, 401));
  fireEvent.change(screen.getByLabelText('Anthropic key'), { target: { value: ' sk-wrong ' } });
  fireEvent.click(screen.getByText('Save'));
  expect((await screen.findByRole('alert')).textContent).toContain('did not accept this key');
  expect(localStorage.getItem('anthropic_api_key')).toBeNull();

  fetchMock.mockImplementation(async () => reply({ id: 'claude-opus-5-6', type: 'model' }));
  fireEvent.click(screen.getByText('Save'));
  await screen.findByText('Write this review');
  expect(localStorage.getItem('anthropic_api_key')).toBe('sk-wrong');
});

it('writes only when asked, without sending screenshots, and keeps the result', async () => {
  connect();
  open();
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockImplementation(async () => reply(message()));
  fireEvent.click(screen.getByText('Write this review'));
  await screen.findByText('You chased twice');
  expect(screen.getByText('Set an alert instead.')).toBeTruthy();
  expect(screen.getByText('This review cost $0.06')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledOnce();
  const sent = String(fetchMock.mock.calls[0][1].body);
  expect(sent).toContain('Jumped in');
  expect(sent).not.toContain('PICTURE');

  cleanup();
  localStorage.setItem('ai_review_on', 'false');
  open();
  expect(screen.getByText('You chased twice')).toBeTruthy();
  expect(fetchMock).toHaveBeenCalledOnce();
});

it('discards a reply that was cut off', async () => {
  connect();
  open();
  fetchMock.mockImplementation(async () => reply(message({ stop_reason: 'max_tokens' })));
  fireEvent.click(screen.getByText('Write this review'));
  expect((await screen.findByRole('alert')).textContent).toContain('incomplete');
  expect(localStorage.getItem('weekly_reviews')).toBeNull();
});
