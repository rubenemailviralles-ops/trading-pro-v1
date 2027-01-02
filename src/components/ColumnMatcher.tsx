import React, { useEffect, useRef, useState } from 'react';
import { ChosenColumns } from '../brokerImport';
import { field, Labelled, primary } from './BrokerFields';

type Name = keyof ChosenColumns['columns'];
const FILLS: [Name, string, boolean][] = [['symbol', 'Market', true], ['time', 'Date and time', true], ['side', 'Buy or sell', false], ['size', 'Quantity', true], ['price', 'Price', true], ['fee', 'Fee', false]];
const TRADES: [Name, string, boolean][] = [['symbol', 'Market', true], ['side', 'Long or short', false], ['size', 'Quantity', false], ['time', 'Entry time', true], ['price', 'Entry price', true], ['closeTime', 'Exit time', true], ['exitPrice', 'Exit price', true], ['stopLoss', 'Stop loss', false], ['profit', 'Profit', false]];

/** The row with the names of the columns: the first one that is as full as any. */
export const headingOf = (rows: string[][]): string[] => {
  const filled = rows.map(row => row.filter(Boolean).length);
  return rows[filled.indexOf(Math.max(...filled))] ?? [];
};

/** Asks what each column of an unknown file holds. */
export const ColumnMatcher: React.FC<{ rows: string[][]; onMatch: (chosen: ChosenColumns) => void }> = ({ rows, onMatch }) => {
  const [kind, setKind] = useState<ChosenColumns['kind']>('fills');
  const [columns, setColumns] = useState<ChosenColumns['columns']>({});
  const form = useRef<HTMLFormElement>(null);
  useEffect(() => form.current?.scrollIntoView?.({ block: 'start' }), []);
  const heading = headingOf(rows);
  const sample = rows[rows.indexOf(heading) + 1] ?? [];
  const fields = kind === 'fills' ? FILLS : TRADES;
  const isSideMissing = columns.side === undefined && (kind === 'fills' ? columns.size === undefined || !rows.some(row => /^\s*[-(]/.test(row[columns.size!] ?? '')) : columns.size === undefined && columns.profit === undefined);
  const isComplete = fields.every(([name, , isNeeded]) => !isNeeded || columns[name] !== undefined) && !isSideMissing;

  return (
    <form ref={form} className="rounded-xl border border-zinc-800 p-4 space-y-4" onSubmit={e => { e.preventDefault(); onMatch({ kind, columns: Object.fromEntries(fields.flatMap(([name]) => (columns[name] === undefined ? [] : [[name, columns[name]]]))) }); }}>
      <div>
        <h3 className="text-sm font-semibold text-zinc-100">Match the columns</h3>
        <p className="text-xs text-zinc-500 leading-relaxed">This file is new to the app. Say once what each column holds, and it is remembered for the next file.</p>
      </div>
      <Labelled label="Each row is">
        <select value={kind} onChange={e => setKind(e.target.value as ChosenColumns['kind'])} className={field}>
          <option value="fills">One buy or one sell</option>
          <option value="trades">A closed trade with its entry and exit</option>
        </select>
      </Labelled>
      <div className="grid grid-cols-2 sm:grid-cols-3 gap-4">
        {fields.map(([name, label, isNeeded]) => (
          <Labelled key={name} label={isNeeded ? label : `${label} (optional)`}>
            <select value={columns[name] ?? ''} onChange={e => setColumns({ ...columns, [name]: e.target.value === '' ? undefined : Number(e.target.value) })} className={field}>
              <option value="">Not chosen</option>
              {heading.map((title, i) => <option key={i} value={i} translate="no">{`${title || i + 1}${sample[i] ? ` (${sample[i].slice(0, 24)})` : ''}`}</option>)}
            </select>
          </Labelled>
        ))}
      </div>
      {isSideMissing && columns.size !== undefined && columns.price !== undefined && <p className="text-xs text-amber-400">Choose the column that says whether it was bought or sold.</p>}
      <button type="submit" disabled={!isComplete} className={primary}>Read the file</button>
    </form>
  );
};
