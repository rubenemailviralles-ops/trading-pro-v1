import React, { useState } from 'react';
import { ArrowDown, ArrowUp, NotebookPen } from 'lucide-react';
import { levelName } from '../replay/engine';
import { useChartLook } from '../replay/chartLook';
import { zonedText } from '../replay/timezone';
import { BacktestTrade, ClosedBy, LiveTrade, Snapshot } from '../types';
import { signedR, toneOf } from './shell/Today';
import { TradeSnapshots } from './TradeSnapshots';

const FEW = 3;

/** What the list shows of a trade, whether it is a live or a practice one. */
export interface NoteTrade {
  id: string;
  pair: string;
  direction?: 'long' | 'short';
  r?: number;
  exitPrice?: number;
  closedAt?: number; // in UTC seconds
  closedBy?: ClosedBy;
  /** The broker that closed it */
  broker?: string;
  snapshots?: { open?: Snapshot | null; close?: Snapshot | null };
}

const closingTime = (date?: string, time?: string, minutes?: number | '') => (date && time && typeof minutes === 'number' ? Date.parse(`${date}T${time.slice(0, 5)}:00Z`) / 1000 + minutes * 60 : undefined);

export const liveNotesNeeded = (trades: LiveTrade[]): NoteTrade[] => trades.filter(t => t.needsNote && t.status !== 'active').map(t => ({
  id: t.id, pair: t.pair, direction: t.direction, r: t.rMultiple, exitPrice: t.exitPrice, closedAt: closingTime(t.date, t.time, t.duration), closedBy: t.closedBy, broker: t.broker?.live && t.broker.name, snapshots: t.snapshots,
})).sort((a, b) => (b.closedAt ?? 0) - (a.closedAt ?? 0));

/** Practice trades are in the order in which they were made. */
export const replayNotesNeeded = (trades: BacktestTrade[]): NoteTrade[] => trades.filter(t => t.needsNote).map(t => ({
  id: t.id, pair: t.pair ?? '', direction: t.direction, r: t.rMultiple === '' ? undefined : t.rMultiple, exitPrice: t.exitPrice === '' ? undefined : t.exitPrice,
  closedAt: closingTime(t.date, t.time, t.duration), closedBy: t.closedBy, snapshots: t.snapshots,
})).reverse();

export const addNote = (notes: string | undefined, note: string) => [notes?.trim(), note.trim()].filter(Boolean).join('\n');

/** Brings the note of a trade into view, once the page that it is on has been drawn. */
export const showNote = (id: string) => {
  let tries = 0;
  const look = () => {
    const field = document.getElementById(`note-${id}`);
    if (!field) { if (tries++ < 20) setTimeout(look, 100); return; }
    field.scrollIntoView({ block: 'center' });
    field.focus({ preventScroll: true });
  };
  setTimeout(look, 50);
};

const NoteForm: React.FC<{ trade: NoteTrade; onSave: (note: string) => void; onSkip: () => void; onReopen?: () => void }> = ({ trade, onSave, onSkip, onReopen }) => {
  const { timezone } = useChartLook();
  const [note, setNote] = useState('');
  const Arrow = trade.direction === 'short' ? ArrowDown : ArrowUp;
  const how = trade.closedBy ? `Hit your ${levelName(trade.closedBy, trade.r)}` : `Closed on ${trade.broker ?? 'your broker'}`;
  const when = trade.closedAt && zonedText(trade.closedAt, timezone, { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <li className="note-needed">
      <div className="note-needed-head">
        <Arrow className={`w-4 h-4 shrink-0 ${trade.direction === 'short' ? 'text-rose-400' : 'text-emerald-400'}`} aria-label={trade.direction === 'short' ? 'Sell' : 'Buy'} />
        <p><b>{trade.pair}</b><span>{how}{trade.exitPrice !== undefined && ` at ${trade.exitPrice}`}{when && `, ${when}`}</span></p>
        {trade.r !== undefined && <strong className={`tabular-nums ${toneOf(trade.r)}`}>{signedR(trade.r)}</strong>}
      </div>
      <TradeSnapshots trade={{ pair: trade.pair, snapshots: trade.snapshots?.close ? { close: trade.snapshots.close } : trade.snapshots }} className="note-needed-pictures" />
      <form onSubmit={e => { e.preventDefault(); if (note.trim()) onSave(note); }}>
        <textarea
          id={`note-${trade.id}`} rows={2} value={note} onChange={e => setNote(e.target.value)} className="live-field h-auto py-2"
          aria-label={`Note for ${trade.pair}`} placeholder="What went well, and what would you do differently?"
        />
        <div className="note-needed-buttons">
          <button type="submit" disabled={!note.trim()} className="replay-button is-strong">Save note</button>
          <button type="button" onClick={onSkip} className="replay-button">No note</button>
          {onReopen && <button type="button" onClick={onReopen} className="replay-button" title="Open this trade again, if you still have it">Still open</button>}
        </div>
      </form>
    </li>
  );
};

interface NotesNeededProps {
  trades: NoteTrade[];
  onSave: (id: string, note: string) => void;
  onSkip: (id: string) => void;
  /** For trades that the app closed, but that the trader still has */
  onReopen?: (id: string) => void;
}

/** Trades that closed without the trader and still need a note. Shows nothing when there are none. */
export const NotesNeeded: React.FC<NotesNeededProps> = ({ trades, onSave, onSkip, onReopen }) => {
  const [isAll, setIsAll] = useState(false);
  if (trades.length === 0) return null;
  const shown = isAll ? trades : trades.slice(0, FEW);
  return (
    <section className="notes-needed" aria-label="Trades that need a note">
      <h3><NotebookPen className="w-4 h-4" /> {trades.length === 1 ? 'This trade needs a note' : `${trades.length} trades need a note`}</h3>
      <ul>
        {shown.map(t => <NoteForm key={t.id} trade={t} onSave={note => onSave(t.id, note)} onSkip={() => onSkip(t.id)} onReopen={onReopen && t.closedBy ? () => onReopen(t.id) : undefined} />)}
      </ul>
      {trades.length > shown.length && <button type="button" onClick={() => setIsAll(true)} className="replay-button w-full">Show {trades.length - shown.length} more</button>}
    </section>
  );
};
