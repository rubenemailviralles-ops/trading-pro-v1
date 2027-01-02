import React from 'react';
import { CheckCircle2, Pencil } from 'lucide-react';
import { languageOf } from '../../code/languages';
import type { PartCode } from '../../code/part';
import type { CodeResult } from '../../code/types';

const many = (n: number, one: string, more = `${one}s`) => `${n.toLocaleString('en')} ${n === 1 ? one : more}`;
const joined = (items: string[]) => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`);

/** What the code gave on the candles that it was tried on. */
export const foundIn = (result: CodeResult): string => {
  const shown = result.lines.filter(l => !l.isHidden).length;
  const at = (side: 'buy' | 'sell') => result.events.filter(e => e.side === side).reduce((most, e) => Math.max(most, e.at.length), 0);
  const won = result.trades.filter(t => (t.isLong ? 1 : -1) * (t.exit - t.entry) > 0).length;
  const parts = [
    ...(shown > 0 ? [many(shown, 'line')] : []),
    ...(result.isStrategy
      ? [result.trades.length === 0 ? 'no trades yet' : `${many(result.trades.length, 'trade')}, of which ${Math.round((won / result.trades.length) * 100)}% won`]
      : result.events.some(e => e.side === 'buy' || e.side === 'sell') ? [many(at('buy'), 'buy signal'), many(at('sell'), 'sell signal')] : result.events.length > 0 ? [many(result.events.length, 'kind of mark', 'kinds of marks')] : []),
  ];
  return parts.length > 0 ? joined(parts) : 'drawings';
};

/** Says whether the code works, what it gives and what to know about it. */
export const CodeReport: React.FC<{ code: PartCode; found?: { text: string; candles: number } | null; onEdit?: () => void }> = ({ code, found, onEdit }) => (
  <div className="code-report" role="status">
    <p className="code-works"><CheckCircle2 className="w-4 h-4" /> <strong>{found ? 'Your code works' : `Your ${languageOf(code.language).short} ${code.isStrategy ? 'strategy' : 'indicator'}`}</strong>
      {onEdit && <button type="button" onClick={onEdit} className="maker-link ml-auto"><Pencil className="w-3.5 h-3.5" /> Change the code</button>}
    </p>
    {found && <p>On {found.candles.toLocaleString('en')} candles it gave {found.text}.</p>}
    {code.repaints && <p className="is-warning"><strong>It looks at later candles.</strong> Its past lines or signals change when new candles come, so they look better afterwards than they were. A test of it shows more profit than you would have made.</p>}
    {code.notes.length > 0 && <ul>{code.notes.map(n => <li key={n}>{n}</li>)}</ul>}
  </div>
);
