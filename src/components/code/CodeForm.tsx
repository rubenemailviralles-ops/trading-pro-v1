import React, { useEffect, useRef, useState } from 'react';
import { Code2, FileUp, MessageSquareText, Play } from 'lucide-react';
import { guessLanguage, languageOf, LANGUAGES } from '../../code/languages';
import { isSameWork } from '../../code/recipeOf';
import type { CodeEnv, CodeResult, CodeSource, LanguageId } from '../../code/types';
import { CodeError } from '../../code/types';
import type { Candle } from '../../replay/engine';
import { getApiKey } from '../../reviewStore';
import { KeyForm } from '../KeyForm';

export type Way = 'words' | 'code';

/** Switches between describing something in plain English and giving the code of it. */
export const WaySwitch: React.FC<{ way: Way; onChange: (way: Way) => void }> = ({ way, onChange }) => (
  <div className="replay-segment code-switch" role="group" aria-label="How to make it">
    <button type="button" aria-pressed={way === 'words'} onClick={() => onChange('words')}><MessageSquareText className="w-4 h-4 shrink-0" /> Plain English</button>
    <button type="button" aria-pressed={way === 'code'} onClick={() => onChange('code')}><Code2 className="w-4 h-4 shrink-0" /> Code</button>
  </div>
);

export interface ReadCode { source: CodeSource; result: CodeResult; candles: Candle[] }
interface Trouble { title: string; text: string; line?: number; code?: string }

const OTHER = 'other';
const KIND_TITLES = { wrong: 'There is a mistake in the code', unsupported: 'The app can’t run this', failed: 'The code stopped' };
const FILES = '.pine,.mq4,.mq5,.mqh,.cs,.py,.js,.mjs,.ts,.tos,.thinkscript,.ts.txt,.eld,.el,.afl,.itf,.mst,.txt,text/*';
const BY_FILE: Record<string, LanguageId> = { pine: 'pine', mq4: 'mql4', mq5: 'mql5', py: 'python', js: 'javascript', mjs: 'javascript', afl: 'afl' };

/** Editors such as MetaEditor save files in another alphabet size than the rest. */
const textOf = (bytes: ArrayBuffer): string => {
  const [a, b] = new Uint8Array(bytes);
  return new TextDecoder(a === 0xff && b === 0xfe ? 'utf-16le' : a === 0xfe && b === 0xff ? 'utf-16be' : 'utf-8').decode(bytes).replace(/^\uFEFF/, '');
};

interface CodeFormProps {
  /** Code that was read before, to change it */
  initial?: CodeSource;
  /** The candles to try it on */
  load: () => Promise<Candle[]>;
  env: CodeEnv;
  onRead: (read: ReadCode) => void;
  runLabel?: string;
  isDisabled?: boolean;
}

/** Whether other code was put over what was there, instead of a change somewhere in it */
export const isReplaced = (before: string, after: string): boolean => {
  const most = Math.min(before.length, after.length);
  let start = 0;
  while (start < most && before[start] === after[start]) start++;
  let end = 0;
  while (end < most - start && before[before.length - 1 - end] === after[after.length - 1 - end]) end++;
  return before.trim().length > 20 && after.trim().length > 20 && start + end < 0.4 * most;
};

/** Takes the code of an indicator or strategy and runs it. What goes wrong is told here; what works goes on. */
export const CodeForm: React.FC<CodeFormProps> = ({ initial, load, env, onRead, runLabel = 'Run my code', isDisabled = false }) => {
  const [language, setLanguage] = useState<LanguageId | typeof OTHER>(initial?.language ?? 'pine');
  const [isChosen, setIsChosen] = useState(Boolean(initial));
  const [text, setText] = useState(initial?.text ?? '');
  const [otherName, setOtherName] = useState('');
  const [hasKey, setHasKey] = useState(() => getApiKey() !== '');
  const [busy, setBusy] = useState<string | null>(null);
  const [trouble, setTrouble] = useState<Trouble | null>(null);
  const isGone = useRef(false);
  useEffect(() => { isGone.current = false; return () => { isGone.current = true; }; }, []);

  const known = language === OTHER ? null : languageOf(language);
  const guess = guessLanguage(text);
  const isOdd = guess !== null && guess !== language;

  const put = (next: string, named?: LanguageId) => {
    setText(next);
    setTrouble(null);
    const found = named ?? guessLanguage(next);
    // Pasting is enough. Who picked a language keeps it, and is told when the code looks like another one. Other code over the old starts anew.
    const isOther = isReplaced(text, next);
    if (isOther) setIsChosen(false);
    if (found && (named || isOther || !isChosen)) setLanguage(found);
  };
  const open = async (file: File | undefined) => {
    if (!file) return;
    if (/\.(?:ex4|ex5|dll|algo|zip|eld|ela)$/i.test(file.name)) { setTrouble({ title: 'This file has no readable code', text: 'It was made for the platform only. Open the indicator in its editor there, copy the code and paste it here.' }); return; }
    if (file.size > 2_000_000) { setTrouble({ title: 'This file is too big', text: 'The code of an indicator is smaller than 2 MB.' }); return; }
    put(textOf(await file.arrayBuffer()), BY_FILE[file.name.split('.').pop()!.toLowerCase()]);
  };

  const run = async () => {
    setTrouble(null);
    let source: CodeSource = { language: 'pine', text, inputs: {} };
    try {
      if (language === OTHER) {
        setBusy('Claude is translating your code…');
        const { translateToPine } = await import('../../code/translate');
        source = { ...source, text: await translateToPine(getApiKey(), otherName.trim(), text) };
      } else source = { language, text, inputs: initial?.language === language && isSameWork(initial.text, text) ? initial.inputs : {} };
      setBusy('Loading prices…');
      const candles = await load();
      setBusy(source.language === 'python' ? 'Starting Python. The first time takes longer…' : 'Running your code…');
      const { checkCode } = await import('../../code/run');
      const result = await checkCode(source, candles, env);
      if (isGone.current) return;
      if (result.lines.length + result.events.length + result.trades.length === 0 && !result.isStrategy && !Object.values(result.drawn).some(d => d && Object.keys(d).length > 0)) {
        setTrouble({ title: 'It ran, but gave nothing to show', text: `No line, signal or trade came out of it on ${candles.length} candles. ${languageOf(source.language).id === 'python' ? 'End with plot(values, "Name"), buy(condition) or sell(condition).' : languageOf(source.language).id === 'javascript' ? 'End with plot(values, "Name"), buy(conditions) or sell(conditions).' : 'Check that it plots something, or try a longer period.'}` });
        return;
      }
      onRead({ source, result, candles });
    } catch (e) {
      if (isGone.current) return;
      const isCode = e instanceof CodeError;
      const own = isCode && e.line ? source.text.split('\n')[e.line - 1]?.trim().slice(0, 120) : undefined;
      if (!isCode) console.error('The code could not be tried', e);
      setTrouble({ title: isCode ? KIND_TITLES[e.kind] : 'This did not work', text: (e as Error).message, line: isCode ? e.line : undefined, code: own });
    } finally {
      if (!isGone.current) setBusy(null);
    }
  };

  return (
    <div className="code-form" role="group" aria-label="Your own code">
      <label className="code-row">
        <span>Written in</span>
        <select aria-label="Language of the code" value={language} className="maker-select" onChange={e => { setLanguage(e.target.value as LanguageId); setIsChosen(true); setTrouble(null); }}>
          {LANGUAGES.map(l => <option key={l.id} value={l.id}>{l.name}</option>)}
          <option value={OTHER}>Another language</option>
        </select>
      </label>
      <p className="text-xs text-zinc-500">{known ? known.hint : 'Claude turns it into Pine Script first, which the app then runs. You can read and change what it wrote.'}</p>
      {language === OTHER && (hasKey
        ? <input type="text" value={otherName} maxLength={40} onChange={e => setOtherName(e.target.value)} placeholder="Which language? For example R, Lua or C++" aria-label="Name of the language" className="maker-select code-name" />
        : <KeyForm about="To translate other languages, the app needs your own Anthropic key. Anthropic sells credit from $5, and translating an indicator usually uses 5 to 20 cents." onSaved={() => setHasKey(true)} />)}
      <textarea
        value={text} onChange={e => put(e.target.value)} spellCheck={false} autoCapitalize="off" autoCorrect="off" autoComplete="off" wrap="off" rows={12} aria-label="Your code" dir="ltr" className="code-text"
        placeholder={known ? `Paste your code here. For example:\n\n${known.example}` : 'Paste your code here.'}
      />
      {isOdd && text.trim() && <p className="maker-note"><span>This looks like {languageOf(guess).name}.</span><button type="button" className="underline whitespace-nowrap" onClick={() => { setLanguage(guess); setIsChosen(true); setTrouble(null); }}>Use that</button></p>}
      {trouble && (
        <div role="alert" className="code-trouble">
          <strong>{trouble.title}{trouble.line ? `, line ${trouble.line}` : ''}</strong>
          {trouble.code && <code translate="no" dir="ltr">{trouble.code}</code>}
          <p>{trouble.text}</p>
        </div>
      )}
      <div className="code-actions">
        <button type="button" onClick={() => void run()} disabled={!text.trim() || busy !== null || isDisabled || (language === OTHER && !hasKey)} className="replay-button is-strong"><Play className="w-4 h-4" /> <span aria-live="polite">{busy ?? runLabel}</span></button>
        {!busy && <label className="replay-button code-file"><FileUp className="w-4 h-4" /> Open a file<input type="file" accept={FILES} className="sr-only" onChange={e => { void open(e.target.files?.[0]); e.target.value = ''; }} /></label>}
        {!busy && known && !text.trim() && <button type="button" onClick={() => put(known.example, known.id)} className="maker-link">Try an example</button>}
      </div>
      <p className="text-xs text-zinc-500">{language === OTHER ? 'Your code goes to Anthropic to be translated. ' : ''}Your code only gets prices. It runs closed off from your trades, your keys and your accounts.</p>
    </div>
  );
};
