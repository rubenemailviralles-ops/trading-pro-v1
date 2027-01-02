// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { resetQuestions } from '../questionStore';
import { LiveTrade } from '../types';
import { AskTrades } from './AskTrades';

const trades = ['2026-12-04', '2026-12-11', '2026-12-18'].map((date, i): LiveTrade => ({
  id: String(i), systemId: 's1', tradeNumber: i, pair: 'EUR/USD', direction: 'long', entryPrice: 1, status: 'lost', rMultiple: -1,
  notes: 'Jumped in', date, time: '10:00', image: 'data:image/png;base64,PICTURE',
}));

/** One streamed reply, as Anthropic sends it. */
const streamed = (blocks: ({ text: string } | { name: string; input: unknown })[], stop: string) => {
  const events: any[] = [{
    type: 'message_start',
    message: { id: 'msg', type: 'message', role: 'assistant', model: 'claude-opus-5-6', content: [], stop_reason: null, stop_sequence: null, usage: { input_tokens: 2500, output_tokens: 1 } },
  }];
  blocks.forEach((block, index) => {
    const isText = 'text' in block;
    events.push(
      { type: 'content_block_start', index, content_block: isText ? { type: 'text', text: '' } : { type: 'tool_use', id: `tool_${index}`, name: block.name, input: {} } },
      { type: 'content_block_delta', index, delta: isText ? { type: 'text_delta', text: block.text } : { type: 'input_json_delta', partial_json: JSON.stringify(block.input) } },
      { type: 'content_block_stop', index },
    );
  });
  events.push({ type: 'message_delta', delta: { stop_reason: stop, stop_sequence: null }, usage: { output_tokens: 500 } }, { type: 'message_stop' });
  return new Response(events.map(e => `event: ${e.type}\ndata: ${JSON.stringify(e)}\n\n`).join(''), { headers: { 'content-type': 'text/event-stream' } });
};

const fetchMock = vi.fn();
const sent = (call: number) => JSON.parse(String(fetchMock.mock.calls[call][1].body));
const open = () => render(<AskTrades trades={trades} systems={[]} language="English" />);
const connect = () => {
  localStorage.setItem('ai_review_on', 'true');
  localStorage.setItem('anthropic_api_key', 'sk-test');
};
const type = (question: string) => {
  fireEvent.change(screen.getByLabelText('Your question'), { target: { value: question } });
  fireEvent.keyDown(screen.getByLabelText('Your question'), { key: 'Enter' });
};

beforeEach(() => {
  localStorage.clear();
  resetQuestions();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('contacts nobody while the AI is off', () => {
  open();
  fireEvent.click(screen.getByText('Why do I lose on Fridays?'));
  type('Hello?');
  expect(fetchMock).not.toHaveBeenCalled();
});

it('lets Claude look things up, then shows the answer, its figures and its cost', async () => {
  connect();
  open();
  fetchMock
    .mockImplementationOnce(async () => streamed([
      { name: 'score_trades', input: { split_by: ['weekday'] } },
      { name: 'score_trades', input: { filters: [{ by: 'pair', is: ['DOGE'] }] } },
      { name: 'list_trades', input: { order: 'worst' } },
    ], 'tool_use'))
    .mockImplementationOnce(async () => streamed([{ text: 'You lost **3 of 3** on Fridays.\n\n- Skip <b>one</b> Friday.' }], 'end_turn'));
  fireEvent.click(screen.getByText('Why do I lose on Fridays?'));
  expect((await screen.findByText('3 of 3')).tagName).toBe('STRONG');
  expect(screen.getByText('Skip <b>one</b> Friday.').parentElement!.tagName).toBe('LI');
  expect(screen.getByText(/cost \$0\.04/)).toBeTruthy();

  const results = sent(1).messages.at(-1).content;
  expect(results.map((r: any) => !!r.is_error)).toEqual([false, true, false]);
  expect(results[0].content).toContain('"label":"Friday","trades":3');
  expect(results[1].content).toContain('These exist: EUR/USD');
  expect(results[2].content).toContain('Jumped in');
  expect(fetchMock.mock.calls.map(c => String(c[1].body)).join()).not.toContain('PICTURE');
  expect(sent(0).thread).toBeUndefined();

  fireEvent.click(screen.getByText('Where this answer comes from'));
  expect(screen.getByRole('cell', { name: 'Friday' })).toBeTruthy();
});

it('keeps answers after a restart and sends them along with a follow-up, until they are deleted', async () => {
  connect();
  open();
  fetchMock.mockImplementation(async () => streamed([{ text: 'Mostly Fridays.' }], 'end_turn'));
  type('Which day is worst?');
  await screen.findByText('Mostly Fridays.');

  cleanup();
  resetQuestions();
  open();
  expect(screen.getByText('Mostly Fridays.')).toBeTruthy();
  type('And in London?');
  await screen.findByRole('heading', { name: 'And in London?' });
  await waitFor(() => expect(screen.getAllByText('Mostly Fridays.')).toHaveLength(2));
  expect(sent(1).messages.slice(0, 2)).toMatchObject([{ content: 'Which day is worst?' }, { content: 'Mostly Fridays.' }]);

  fireEvent.click(screen.getAllByLabelText('Delete this answer')[0]);
  expect(JSON.parse(localStorage.getItem('trade_questions')!)).toHaveLength(1);
});

it('finishes an answer while the trader looks at another tab', async () => {
  connect();
  open();
  let reply: (response: Response) => void = () => {};
  fetchMock.mockImplementation(() => new Promise(resolve => { reply = resolve; }));
  type('Which day is worst?');
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  cleanup();
  reply(streamed([{ text: 'Mostly Fridays.' }], 'end_turn'));
  await waitFor(() => expect(localStorage.getItem('trade_questions')).toContain('Mostly Fridays.'));
  open();
  expect(screen.getByText('Mostly Fridays.')).toBeTruthy();
});

it('discards an answer that was cut off or declined, and can be stopped', async () => {
  connect();
  open();
  fetchMock.mockImplementation(async () => streamed([{ text: 'You lost' }], 'max_tokens'));
  type('Why?');
  expect((await screen.findByRole('alert')).textContent).toContain('incomplete');
  fetchMock.mockImplementation(async () => streamed([], 'refusal'));
  fireEvent.click(screen.getByText('Ask again'));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('declined'));
  fetchMock.mockClear();
  fetchMock.mockImplementation((_url, init) => new Promise((_, reject) => init.signal.addEventListener('abort', () => reject(new DOMException('', 'AbortError')))));
  fireEvent.click(screen.getByText('Ask again'));
  await waitFor(() => expect(fetchMock).toHaveBeenCalled());
  fireEvent.click(screen.getByLabelText('Stop'));
  await waitFor(() => expect(screen.getByRole('alert').textContent).toContain('Stopped'));
  expect(localStorage.getItem('trade_questions')).toBeNull();
});

it('ignores damaged saved answers', () => {
  localStorage.setItem('trade_questions', '[null,{"id":"1"},{"id":"2","question":"Q","answer":"A","costUsd":0.01,"at":1,"checks":[null]}]');
  open();
  expect(screen.queryByLabelText('Delete this answer')).toBeNull();
});
