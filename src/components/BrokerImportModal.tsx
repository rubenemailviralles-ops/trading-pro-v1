import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CheckCircle2, Download, TrendingDown, TrendingUp, Upload, X } from 'lucide-react';
import { applyImport, BrokerClock, ChosenColumns, DateOrder, FileContent, formatMoney, ImportError, ImportRow, openFile, parseBrokerFile, planImport, UnknownColumns } from '../brokerImport';
import { CatalogueBroker } from '../brokers/catalogue';
import { saveSetting } from '../storage';
import { LiveTrade, TradingSystem } from '../types';
import type { BrokerSync } from '../brokerSync';
import { BrokerTrading } from '../useBrokerTrading';
import { AutoImportPanel } from './AutoImportPanel';
import { BrokerPicker } from './BrokerPicker';
import { BrokerTradePanel } from './BrokerTradePanel';
import { ColumnMatcher, headingOf } from './ColumnMatcher';
import { ModalPortal } from './ModalPortal';
import { signedR, toneOf } from './shell/Today';

const SETTINGS_KEY = 'broker_import_settings';
const COLUMNS_KEY = 'broker_import_columns';
// Long histories are listed in steps to keep the window quick
const ROWS_PER_STEP = 50;

const CLOCKS: [BrokerClock, string][] = [
  ['metatrader', 'MetaTrader (UTC+2 / +3)'],
  ['device', 'My local time'],
  ['newyork', 'New York time'],
  ['0', 'UTC'],
  ['1', 'UTC+1'],
  ['2', 'UTC+2 all year'],
  ['3', 'UTC+3 all year'],
];

interface SavedSettings {
  systemId?: string;
  /** From before there was one for each kind of file. */
  clock?: BrokerClock;
  clocks?: Record<string, BrokerClock>;
  risk?: string;
}

const loadSettings = (): SavedSettings => {
  try {
    return JSON.parse(localStorage.getItem(SETTINGS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
};

/** What the trader said about files with these headings before. */
const loadColumns = (): Record<string, ChosenColumns> => {
  try {
    return JSON.parse(localStorage.getItem(COLUMNS_KEY) ?? '{}') ?? {};
  } catch {
    return {};
  }
};
const signatureOf = (rows: string[][]) => headingOf(rows).join('|');

const plural = (count: number, word: string) => `${count} ${word}${count === 1 ? '' : 's'}`;

interface BrokerImportModalProps {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
  onChange: (trades: LiveTrade[]) => void;
  onClose: () => void;
  sync: BrokerSync;
  trading: BrokerTrading;
  /** Off hides every connection, and leaves only importing a file. */
  hasConnections: boolean;
  /** Opened to place trades, so that comes first. */
  isForTrading?: boolean;
}

/** Adds finished trades from a broker's history file to the live journal, after a review. */
export const BrokerImportModal: React.FC<BrokerImportModalProps> = ({ systems, liveTrades, onChange, onClose, sync, trading, hasConnections, isForTrading = false }) => {
  const [saved] = useState(loadSettings);
  const [source, setSource] = useState<{ name: string; content: FileContent } | null>(null);
  const [readError, setReadError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [systemId, setSystemId] = useState(systems.some(s => s.id === saved.systemId) ? saved.systemId! : systems[0]?.id ?? '');
  // MetaTrader has its own clock, so the choice is kept for each kind of file
  const [clocks, setClocks] = useState<Record<string, BrokerClock>>(saved.clocks ?? (saved.clock ? { MetaTrader: saved.clock } : {}));
  const [risk, setRisk] = useState(saved.risk ?? '');
  const [broker, setBroker] = useState<CatalogueBroker | null>(null);
  const [chosenOrder, setDateOrder] = useState<DateOrder>();
  const dateOrder = chosenOrder ?? (broker?.isAmerican ? 'mdy' : 'dmy');
  const [knownColumns, setKnownColumns] = useState(loadColumns);
  // Only the rows whose tick differs from the suggestion are kept
  const [flipped, setFlipped] = useState<Set<string>>(new Set());
  const [visibleRows, setVisibleRows] = useState(ROWS_PER_STEP);
  const [done, setDone] = useState<{ added: number; closed: number; before: LiveTrade[] } | null>(null);
  const picker = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    panel.current?.focus();
  }, []);
  useEffect(() => {
    const closeOnEscape = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [onClose]);

  const { file, parseError, unknown } = useMemo(() => {
    if (!source) return { file: null, parseError: null, unknown: null };
    const read = (chosen?: ChosenColumns) => {
      try {
        return { file: parseBrokerFile(source.content, dateOrder, chosen), parseError: null, unknown: null };
      } catch (e) {
        if (e instanceof UnknownColumns) return { file: null, parseError: null, unknown: e.rows };
        if (!(e instanceof ImportError)) console.error('Could not read the broker file', e);
        return { file: null, parseError: e instanceof ImportError ? e.message : 'This file could not be read.', unknown: null };
      }
    };
    const first = read();
    const chosen = first.unknown && knownColumns[signatureOf(first.unknown)];
    if (!chosen) return first;
    const second = read(chosen);
    // A wrong choice can be made again
    return second.file ? second : { ...second, unknown: first.unknown };
  }, [source, dateOrder, knownColumns]);
  const error = readError ?? parseError;

  const clock = clocks[file?.format ?? ''] ?? file?.clock ?? (file?.format === 'MetaTrader' ? 'metatrader' : 'device');
  const riskAmount = Number(risk) > 0 ? Number(risk) : undefined;
  const plan = useMemo(
    () => (file ? planImport(file, liveTrades, { clock, riskAmount }) : null),
    [file, liveTrades, clock, riskAmount],
  );

  const isChosen = (row: ImportRow) => (row.kind !== 'logged') !== flipped.has(row.trade.id);
  const chosen = plan?.rows.filter(isChosen) ?? [];
  const known = chosen.filter(row => row.trade.rMultiple !== undefined);
  const totalR = known.reduce((sum, row) => sum + row.trade.rMultiple!, 0);
  const missingR = chosen.length - known.length;
  const money = chosen.filter(row => row.profit !== undefined);
  // Money in different currencies cannot be added up
  const isMixed = new Set(file?.trades.map(t => t.currency)).size > 1;
  const totalMoney = money.reduce((sum, row) => sum + row.profit!, 0);
  const wins = chosen.filter(row => row.trade.status === 'won').length;
  const needsSystem = chosen.some(row => row.kind !== 'closes') && !systemId;

  const readFile = async (picked?: File) => {
    if (!picked) return;
    setReadError(null);
    setSource(null);
    setFlipped(new Set());
    setVisibleRows(ROWS_PER_STEP);
    try {
      setSource({ name: picked.name, content: await openFile(await picked.arrayBuffer()) });
    } catch (e) {
      setReadError(e instanceof ImportError ? e.message : 'This file could not be opened.');
    }
  };

  const toggle = (row: ImportRow) => {
    const next = new Set(flipped);
    if (!next.delete(row.trade.id)) next.add(row.trade.id);
    setFlipped(next);
  };

  const toggleAll = () => {
    const wanted = chosen.length === 0;
    setFlipped(new Set(plan!.rows.filter(row => (row.kind !== 'logged') !== wanted).map(row => row.trade.id)));
  };

  const confirm = () => {
    saveSetting(SETTINGS_KEY, JSON.stringify({ systemId, clocks, risk } satisfies SavedSettings));
    const closed = chosen.filter(row => row.kind === 'closes').length;
    onChange(applyImport(liveTrades, chosen, systemId));
    setDone({ added: chosen.length - closed, closed, before: liveTrades });
  };

  const field = 'w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded-lg px-3 h-10';
  const secondary = 'h-10 px-4 rounded-lg border border-zinc-700 text-xs font-semibold text-zinc-200 cursor-pointer';
  const primary = 'sidebar-primary h-10 px-5 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed';

  const summary = done && [
    done.added > 0 && `${plural(done.added, 'trade')} added`,
    done.closed > 0 && `${plural(done.closed, 'open trade')} closed`,
  ].filter(Boolean).join(', ');

  return (
    <ModalPortal>
      <div className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-zinc-950/80 backdrop-blur-md sm:p-4">
        <div
          ref={panel}
          role="dialog"
          aria-modal="true"
          aria-labelledby="broker-import-title"
          tabIndex={-1}
          className="w-full max-w-3xl max-h-[94dvh] flex flex-col bg-zinc-900 border border-zinc-800 rounded-t-2xl sm:rounded-2xl shadow-2xl text-left outline-none overflow-hidden"
        >
          <header className="flex items-center gap-3 px-5 py-4 border-b border-zinc-800">
            <Download className="w-4 h-4 text-emerald-400 shrink-0" />
            <div className="min-w-0 mr-auto">
              <h2 id="broker-import-title" className="text-sm font-semibold text-zinc-100">{hasConnections ? 'Broker connections' : 'Import trades'}</h2>
              {source && <p className="text-xs text-zinc-500 truncate">{source.name}</p>}
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid place-items-center w-10 h-10 -mr-2 text-zinc-400 hover:text-zinc-100 cursor-pointer">
              <X className="w-5 h-5" />
            </button>
          </header>

          <input
            ref={picker}
            type="file"
            accept=".htm,.html,.csv,.txt,.tsv,.xlsx,.xml"
            aria-label="Broker history file"
            className="hidden"
            onChange={(e) => {
              void readFile(e.target.files?.[0]);
              e.target.value = '';
            }}
          />

          {done ? (
            <div className="px-5 py-12 flex flex-col items-center gap-2 text-center" role="status">
              <CheckCircle2 className="w-10 h-10 text-emerald-400" />
              <p className="text-base font-semibold text-zinc-100">{summary}</p>
              <p className="text-xs text-zinc-400 max-w-sm">Your results are up to date. Next time, choose a newer file and only the new trades will be added.</p>
              <div className="flex gap-2 pt-4">
                <button
                  type="button"
                  className={secondary}
                  onClick={() => {
                    onChange(done.before);
                    setDone(null);
                  }}
                >
                  Undo
                </button>
                <button type="button" className={primary} onClick={onClose}>Done</button>
              </div>
            </div>
          ) : !plan ? (
            <div className="p-5 space-y-5 overflow-y-auto">
              {error && <p role="alert" className="p-3 border border-rose-500 text-rose-400 rounded-lg text-xs leading-relaxed">{error}</p>}
              {unknown && <ColumnMatcher key={source!.name} rows={unknown} onMatch={chosen => {
                const next = { ...knownColumns, [signatureOf(unknown)]: chosen };
                setKnownColumns(next);
                saveSetting(COLUMNS_KEY, JSON.stringify(next));
              }} />}
              {hasConnections && isForTrading && <BrokerTradePanel trading={trading} />}
              {hasConnections && <AutoImportPanel systems={systems} sync={sync} />}
              <BrokerPicker systems={systems} sync={sync} hasConnections={hasConnections} picked={broker} onPick={setBroker} />
              <button
                type="button"
                onClick={() => picker.current?.click()}
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  void readFile(e.dataTransfer.files[0]);
                }}
                className={`w-full py-7 px-4 flex flex-col items-center gap-2 rounded-xl border border-dashed cursor-pointer transition-colors ${isDragging ? 'border-emerald-500' : 'border-zinc-700 hover:border-zinc-500'}`}
              >
                <Upload className="w-6 h-6 text-emerald-400" />
                <span className="text-sm font-semibold text-zinc-100">Choose your trade history file</span>
                <span className="text-xs text-zinc-500">MetaTrader report, CSV or Excel. It is read on this device and not uploaded.</span>
              </button>
              {hasConnections && !isForTrading && <BrokerTradePanel trading={trading} />}
            </div>
          ) : (
            <>
              <div className="overflow-y-auto">
                <div className="grid grid-cols-3 gap-3 px-5 py-4 border-b border-zinc-800">
                  {([
                    ['Selected', String(chosen.length), 'text-zinc-100'],
                    ['Net R', known.length ? signedR(totalR) : 'Unknown', known.length ? toneOf(totalR) : 'text-zinc-400'],
                    money.length && !isMixed
                      ? [file!.currency ? `Result (${file!.currency})` : 'Result', formatMoney(totalMoney), toneOf(totalMoney)]
                      : ['Win rate', chosen.length ? `${Math.round((wins / chosen.length) * 100)}%` : '0%', 'text-zinc-100'],
                  ]).map(([label, value, tone]) => (
                    <div key={label} className="min-w-0">
                      <p className="text-xs text-zinc-400">{label}</p>
                      <p className={`text-base sm:text-xl font-semibold tabular-nums ${tone}`}>{value}</p>
                    </div>
                  ))}
                </div>

                <div className="grid sm:grid-cols-3 gap-4 px-5 py-4 border-b border-zinc-800">
                  <label className="space-y-1.5">
                    <span className="block text-xs text-zinc-400">Add to system</span>
                    <select value={systemId} onChange={(e) => setSystemId(e.target.value)} className={field}>
                      {systems.length === 0 && <option value="">Create a system first</option>}
                      {systems.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
                    </select>
                  </label>
                  {file!.trades.some(t => !t.timesAreUtc) && <label className="space-y-1.5">
                    <span className="block text-xs text-zinc-400">Times in the file</span>
                    <select value={clock} onChange={(e) => setClocks({ ...clocks, [file!.format]: e.target.value as BrokerClock })} className={field}>
                      {CLOCKS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
                    </select>
                  </label>}
                  <label className="space-y-1.5">
                    <span className="block text-xs text-zinc-400">Risk per trade{file!.currency ? ` (${file!.currency})` : ' (money)'}</span>
                    <input type="number" inputMode="decimal" min="0" step="any" value={risk} onChange={(e) => setRisk(e.target.value)} placeholder="Optional" className={field} />
                  </label>
                  {file!.dateOrderUnclear && (
                    <label className="space-y-1.5">
                      <span className="block text-xs text-zinc-400">Dates in the file</span>
                      <select value={dateOrder} onChange={(e) => setDateOrder(e.target.value as DateOrder)} className={field}>
                        <option value="dmy">Day first (31/12)</option>
                        <option value="mdy">Month first (12/31)</option>
                      </select>
                    </label>
                  )}
                  <div className="sm:col-span-3 space-y-1 text-xs text-zinc-500 leading-relaxed">
                    <p>
                      {riskAmount
                        ? 'R is the money result divided by your risk.'
                        : 'R uses the stop loss in the file, which is the last one you set. If you move your stops, enter your usual risk instead.'}
                    </p>
                    {missingR > 0 && (
                      <p className="text-amber-400">{plural(missingR, 'trade')} without a usable stop loss will have no R and count as 0R in your totals. Enter your risk per trade to fill it in.</p>
                    )}
                    {plan.alreadyImported > 0 && <p>{plural(plan.alreadyImported, 'trade')} from an earlier import left out.</p>}
                    {file!.fills && file!.fills.stillOpen > 0 && <p>Left out because they were still open when the file ends: {file!.fills.stillOpen}.</p>}
                    {file!.fills && file!.fills.startedEarlier > 0 && <p>Left out because they were opened before the file starts: {file!.fills.startedEarlier}. Export a longer period to get them too.</p>}
                    {file!.fills && file!.fills.plainSales > 0 && <p className="text-amber-400">Read as shorts because they start with a sale: {file!.fills.plainSales}. If you already owned these, export a longer period or clear their ticks.</p>}
                    {file!.unreadable > 0 && <p className="text-amber-400">{plural(file!.unreadable, 'row')} could not be read and will be left out.</p>}
                  </div>
                </div>

                {plan.rows.length === 0 ? (
                  <p className="px-5 py-10 text-center text-sm text-zinc-300">You're up to date. Every trade in this file is already in your journal.</p>
                ) : (
                  <>
                    <div className="flex items-center justify-between px-5 pt-3 text-xs text-zinc-400">
                      <span>{plural(plan.rows.length, 'trade')}, times in UTC</span>
                      <button type="button" onClick={toggleAll} className="h-9 text-zinc-200 cursor-pointer">{chosen.length === 0 ? 'Select all' : 'Clear all'}</button>
                    </div>
                    <ul className="px-5 pb-3">
                      {plan.rows.slice(0, visibleRows).map(row => {
                        const { trade } = row;
                        return (
                          <li key={trade.id} className="border-b border-zinc-800 last:border-b-0">
                            <label className="flex items-center gap-3 py-2.5 cursor-pointer">
                              <input type="checkbox" checked={isChosen(row)} onChange={() => toggle(row)} aria-label={`${trade.pair} ${trade.direction} ${trade.date} ${trade.time}`} className="accent-emerald-500 w-4 h-4 shrink-0" />
                              {trade.direction === 'long'
                                ? <TrendingUp className="w-4 h-4 text-emerald-400 shrink-0" aria-hidden />
                                : <TrendingDown className="w-4 h-4 text-rose-400 shrink-0" aria-hidden />}
                              <span className="min-w-0 flex-1">
                                <span className="flex flex-wrap items-center gap-x-2 text-sm font-semibold text-zinc-100">
                                  {trade.pair}
                                  {row.kind === 'closes' && <span className="text-xs font-normal text-amber-400">Closes your open trade</span>}
                                  {row.kind === 'logged' && <span className="text-xs font-normal text-amber-400">Looks already logged</span>}
                                </span>
                                <span className="block text-xs text-zinc-500 tabular-nums">
                                  {trade.date} {trade.time}<span className="hidden sm:inline"> · {trade.entryPrice} to {trade.exitPrice}</span>
                                </span>
                              </span>
                              <span className="text-right tabular-nums shrink-0">
                                <span className={`block text-sm font-semibold ${trade.rMultiple === undefined ? 'text-zinc-500' : toneOf(trade.rMultiple)}`}>
                                  {trade.rMultiple === undefined ? 'No R' : signedR(trade.rMultiple)}
                                </span>
                                {row.profit !== undefined && <span className="block text-xs text-zinc-500">{formatMoney(row.profit, isMixed ? trade.broker?.currency : undefined)}</span>}
                              </span>
                            </label>
                          </li>
                        );
                      })}
                    </ul>
                    {plan.rows.length > visibleRows && (
                      <div className="px-5 pb-4">
                        <button type="button" onClick={() => setVisibleRows(visibleRows + ROWS_PER_STEP)} className={`${secondary} w-full`}>
                          Show {Math.min(ROWS_PER_STEP, plan.rows.length - visibleRows)} more
                        </button>
                      </div>
                    )}
                  </>
                )}
              </div>

              <footer className="flex items-center justify-between gap-3 px-5 py-4 border-t border-zinc-800">
                <button type="button" onClick={() => picker.current?.click()} className={secondary}>Other file</button>
                {plan.rows.length === 0
                  ? <button type="button" onClick={onClose} className={primary}>Done</button>
                  : <button type="button" onClick={confirm} disabled={chosen.length === 0 || needsSystem} className={primary}>Import {plural(chosen.length, 'trade')}</button>}
              </footer>
            </>
          )}
        </div>
      </div>
    </ModalPortal>
  );
};
