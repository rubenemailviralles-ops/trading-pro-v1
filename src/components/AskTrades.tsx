import React, { useMemo, useState, useSyncExternalStore } from 'react';
import { ArrowUp, ChevronDown, Sparkles, Square, Trash2 } from 'lucide-react';
import { checkJournals } from '../checkData';
import { Answered, ask, getQuestions, removeAnswer, stopAsking, subscribeQuestions } from '../questionStore';
import { getApiKey, isAiOn, setAiOn, setApiKey } from '../reviewStore';
import { localeOr, tr } from '../i18n';
import { readData } from '../storage';
import { Check, suggestions, TradeData } from '../tradeQuestions';
import { LiveTrade, TradingSystem } from '../types';
import { signedR, toneOf } from './shell/Today';
import { KeyForm } from './KeyForm';
import { Switch } from './WeeklyReview';

const MAX_LENGTH = 1000;

/** Bold words inside a line. Everything else the AI writes is shown as plain text. */
const Words: React.FC<{ text: string }> = ({ text }) => (
  <>{text.split(/\*\*(.+?)\*\*/g).map((part, i) => (i % 2 ? <strong key={i} translate="no" className="font-semibold text-zinc-100">{part}</strong> : part && <span key={i} translate="no">{part}</span>))}</>
);

/** Paragraphs and simple lists. */
const Answer: React.FC<{ text: string }> = ({ text }) => {
  const blocks: { isList: boolean; lines: string[] }[] = [];
  let isNew = true;
  text.split('\n').forEach(raw => {
    const line = raw.trim();
    if (!line) { isNew = true; return; }
    const item = line.match(/^(?:[-*•]|\d+[.)])\s+(.*)$/);
    const last = blocks.at(-1);
    if (item && last?.isList) last.lines.push(item[1]);
    else if (item) blocks.push({ isList: true, lines: [item[1]] });
    else if (last && !last.isList && !isNew) last.lines.push(line);
    else blocks.push({ isList: false, lines: [line] });
    isNew = false;
  });
  return (
    <div className="space-y-3 text-sm leading-relaxed text-zinc-300 break-words">
      {blocks.map((block, i) => (block.isList
        ? <ul key={i} className="list-disc pl-5 space-y-1.5">{block.lines.map((line, j) => <li key={j}><Words text={line} /></li>)}</ul>
        : <p key={i}><Words text={block.lines.join(' ')} /></p>))}
    </div>
  );
};

/** "Live trades, Weekday: Friday". The parts are translated one by one, as their mix is never the same. */
const wordsOf = (check: Check) => check.about.map(({ text, values }) => tr(text) + (values ? `: ${values.map(tr).join(' / ')}` : '')).join(', ');

const CheckDetail: React.FC<{ check: Check }> = ({ check }) => (
  <li className="space-y-2">
    <p className="text-xs text-zinc-300 break-words">
      <span translate="no">{wordsOf(check)}</span>
      {check.total && <span className="ml-2 text-zinc-500">{check.total.trades} trades, {check.total.winRatePct}% won, <span className="tabular-nums">{signedR(check.total.netR)}</span></span>}
    </p>
    {check.tables.map(table => (
      <table key={table.by} className="w-full text-xs tabular-nums">
        <thead>
          <tr className="text-zinc-500">
            <th scope="col" className="py-1 pr-2 text-left font-normal">{table.by}</th>
            <th scope="col" className="w-14 py-1 text-right font-normal">Trades</th>
            <th scope="col" className="w-14 py-1 text-right font-normal">Won</th>
            <th scope="col" className="w-20 py-1 text-right font-normal">Net R</th>
          </tr>
        </thead>
        <tbody>
          {table.rows.map(row => (
            <tr key={row.label} className="border-t border-zinc-850">
              <td className="py-1.5 pr-2 text-zinc-300 break-words">{row.label}</td>
              <td className="py-1.5 text-right text-zinc-400">{row.trades}</td>
              <td className="py-1.5 text-right text-zinc-400">{row.winRatePct}%</td>
              <td className={`py-1.5 text-right ${toneOf(row.netR)}`}>{signedR(row.netR)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    ))}
  </li>
);

const AnswerCard: React.FC<{ item: Answered }> = ({ item }) => {
  const [isOpen, setIsOpen] = useState(false);
  return (
    <article className="panel" aria-label={item.question}>
      <div className="space-y-3">
        <h3 className="text-[15px] font-semibold text-zinc-100 break-words" translate="no">{item.question}</h3>
        <Answer text={item.answer} />
        <div className="flex items-center gap-3 pt-1 text-xs text-zinc-500">
          {item.checks.length > 0 && (
            <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)} className="flex items-center gap-1 min-h-8 text-zinc-300 cursor-pointer">
              Where this answer comes from <ChevronDown className={`w-3.5 h-3.5 ${isOpen ? 'rotate-180' : ''}`} />
            </button>
          )}
          <span className="ml-auto text-right">
            {new Date(item.at).toLocaleDateString(localeOr('en-GB'), { day: 'numeric', month: 'short' })}, cost ${item.costUsd.toFixed(2)}
          </span>
          <button type="button" aria-label="Delete this answer" title="Delete this answer" onClick={() => removeAnswer(item.id)} className="grid place-items-center w-8 h-8 -mr-2 cursor-pointer">
            <Trash2 className="w-3.5 h-3.5" />
          </button>
        </div>
        {isOpen && (
          <ul className="space-y-5 pt-3 border-t border-zinc-850">
            {item.checks.map((check, i) => <CheckDetail key={i} check={check} />)}
          </ul>
        )}
      </div>
    </article>
  );
};

interface AskTradesProps {
  trades: LiveTrade[];
  systems: TradingSystem[];
  /** English name of the app's language, for the AI to write in. */
  language: string;
}

/** Questions in the trader's own words, answered from their trades, notes and journal. */
export const AskTrades: React.FC<AskTradesProps> = ({ trades, systems, language }) => {
  const { answers, running, failed } = useSyncExternalStore(subscribeQuestions, getQuestions);
  const [isOn, setIsOn] = useState(isAiOn);
  const [apiKey, setKey] = useState(getApiKey);
  const [draft, setDraft] = useState('');
  const data = useMemo((): TradeData => ({
    trades, systems, journals: checkJournals(readData('trading_journals_data')), today: new Date().toISOString().split('T')[0],
  }), [trades, systems]);
  const ideas = useMemo(() => suggestions(data), [data]);
  const isReady = isOn && apiKey !== '';

  const send = (question: string) => {
    if (!question.trim() || !isReady || running) return;
    setDraft('');
    void ask(question.trim(), data, language);
  };

  return (
    <div className="grid gap-4 items-start text-left lg:grid-cols-[minmax(0,1fr)_minmax(300px,360px)]">
      <div className={`min-w-0 lg:order-last ${isReady ? 'order-last' : ''}`}>
        <section className="panel" aria-label="AI answers">
          <div className="space-y-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-4 h-4 text-purple-400" />
              <h3 className="text-sm font-semibold text-zinc-100 mr-auto">AI answers</h3>
              <Switch on={isOn} label="AI answers" onChange={on => { setAiOn(on); setIsOn(on); }} />
            </div>
            {!isOn && (
              <p className="text-[13px] leading-relaxed text-zinc-400">
                Switch this on to ask Claude about your trades. It is the same switch as for the weekly AI review. While it is off, nothing is sent and nothing is spent.
              </p>
            )}
            {isOn && !apiKey && (
              <KeyForm
                about="To answer questions, the app needs your own Anthropic key. Anthropic sells credit from $5, and a question usually uses a few cents."
                onSaved={setKey}
              />
            )}
            {isReady && (
              <>
                <p className="text-xs leading-relaxed text-zinc-500">
                  A question usually costs a few cents, and each answer shows its price. It sends Anthropic your question, your last few answers, your results, and the trade notes and journal days it needs. Pictures, prices and balances stay here.
                </p>
                <p className="flex justify-end text-xs text-zinc-500">
                  <button type="button" disabled={!!running} onClick={() => { setApiKey(''); setKey(''); }} className="underline underline-offset-4 cursor-pointer disabled:opacity-50">Remove key</button>
                </p>
              </>
            )}
          </div>
        </section>
      </div>

      <div className="min-w-0 space-y-4">
        <section className="panel" aria-label="Ask about your trades">
          <div className="space-y-3">
            <div className="space-y-0.5">
              <h2 className="text-lg font-semibold text-zinc-100">Ask about your trades</h2>
              <p className="text-xs text-zinc-400">Ask in your own words. The app works out the figures and Claude explains them.</p>
            </div>
            {ideas.length === 0 ? (
              <p className="py-4 text-sm text-zinc-400">Close your first live trade or log a backtest, and you can ask about it here.</p>
            ) : (
              <>
                <form onSubmit={e => { e.preventDefault(); send(draft); }} className="flex items-end gap-2">
                  <textarea
                    value={draft}
                    onChange={e => setDraft(e.target.value)}
                    onKeyDown={e => {
                      if (e.key !== 'Enter' || e.shiftKey || e.nativeEvent.isComposing) return;
                      e.preventDefault();
                      send(draft);
                    }}
                    rows={2}
                    maxLength={MAX_LENGTH}
                    disabled={!isReady}
                    aria-label="Your question"
                    placeholder={!isOn ? 'Switch on AI answers first' : !apiKey ? 'Add your key first' : answers.length ? 'Ask something else, or follow up' : ideas[0]}
                    className="flex-1 min-w-0 resize-none bg-zinc-950 border border-zinc-800 rounded-lg text-base sm:text-sm px-3 py-2 text-zinc-200 disabled:opacity-60"
                  />
                  {running ? (
                    <button type="button" aria-label="Stop" onClick={stopAsking} className="grid place-items-center w-11 h-11 shrink-0 rounded-lg border border-zinc-800 text-zinc-200 cursor-pointer"><Square className="w-4 h-4" /></button>
                  ) : (
                    <button type="submit" aria-label="Ask a question" disabled={!isReady || !draft.trim()} className="sidebar-primary grid place-items-center w-11 h-11 shrink-0 rounded-lg cursor-pointer disabled:opacity-50 disabled:cursor-default"><ArrowUp className="w-5 h-5" /></button>
                  )}
                </form>
                {!running && (
                  <div className="flex flex-wrap gap-2" role="group" aria-label="Suggested questions">
                    {ideas.map(idea => (
                      <button key={idea} type="button" disabled={!isReady} onClick={() => send(tr(idea))} className="replay-chip text-left text-[13px] disabled:opacity-50 disabled:cursor-default">{idea}</button>
                    ))}
                  </div>
                )}
              </>
            )}
          </div>
        </section>

        {running && (
          <section className="panel" aria-label="Answer in progress" aria-busy="true">
            <div className="space-y-3">
              <h3 className="text-[15px] font-semibold text-zinc-100 break-words" translate="no">{running.question}</h3>
              {running.text ? <Answer text={running.text} /> : (
                <p role="status" className="flex items-start gap-2 text-sm text-zinc-400 break-words">
                  <Sparkles className="w-4 h-4 mt-0.5 shrink-0 text-purple-400 animate-pulse" />
                  {running.checks.length ? <span translate="no">{wordsOf(running.checks.at(-1)!)}</span> : 'Looking through your trades…'}
                </p>
              )}
            </div>
          </section>
        )}

        {failed && !running && (
          <section className="panel" aria-label="Not answered">
            <div className="space-y-2">
              <h3 className="text-[15px] font-semibold text-zinc-100 break-words" translate="no">{failed.question}</h3>
              <p role="alert" className="text-sm text-rose-400">{failed.message}</p>
              <button type="button" disabled={!isReady} onClick={() => send(failed.question)} className="min-h-8 text-xs text-zinc-200 underline underline-offset-4 cursor-pointer disabled:opacity-50">Ask again</button>
            </div>
          </section>
        )}

        {answers.map(item => <AnswerCard key={item.id} item={item} />)}
      </div>
    </div>
  );
};
