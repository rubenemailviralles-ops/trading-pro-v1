import React, { useEffect, useRef, useState } from 'react';
import { ArrowLeft, ChevronRight, Compass, Database, Download, FileSpreadsheet, Languages, Sprout, X } from 'lucide-react';
import { Welcoming } from '../useWelcome';
import { LanguageSelect } from './LanguagePicker';
import '../welcome.css';

// Top and height of each candle in the picture, and whether it rises
const CANDLES: [number, number, boolean][] = [
  [56, 20, false], [50, 18, true], [54, 14, false], [40, 24, true], [30, 20, true], [32, 14, false], [18, 24, true], [22, 12, false], [6, 24, true],
];

const IDEAS = ['London breakout', 'Trend pullback', 'Gold scalps', 'Double bottom'];

const Candles = () => (
  <svg viewBox="0 0 180 90" className="welcome-candles" aria-hidden="true">
    {CANDLES.map(([top, height, isUp], i) => (
      <g key={i} className={isUp ? 'is-up' : 'is-down'} style={{ animationDelay: `${i * 70}ms` }}>
        <line x1={10 + i * 20} x2={10 + i * 20} y1={top - 5} y2={top + height + 6} />
        <rect x={5 + i * 20} y={top} width="10" height={height} rx="2" />
      </g>
    ))}
  </svg>
);

const Choice: React.FC<{ icon: React.ReactNode; title: string; text: string; onPress: () => void }> = ({ icon, title, text, onPress }) => (
  <button type="button" className="welcome-choice" onClick={onPress}>
    <span className="welcome-icon">{icon}</span>
    <span className="min-w-0 flex-1">
      <span className="block text-[15px] font-semibold text-zinc-100">{title}</span>
      <span className="block mt-0.5 text-[13px] leading-snug text-zinc-400">{text}</span>
    </span>
    <ChevronRight className="w-4 h-4 shrink-0 text-zinc-500" />
  </button>
);

interface WelcomeProps {
  welcome: Welcoming;
  onImportBroker: () => void;
  onImportSpreadsheet: () => void;
  onRestore: (event: React.ChangeEvent<HTMLInputElement>) => void;
}

/** The first thing a new user sees: bring trades in, start empty, or look around with the samples. */
export const Welcome: React.FC<WelcomeProps> = ({ welcome, onImportBroker, onImportSpreadsheet, onRestore }) => {
  const { page, setPage, canClose, ownSystems } = welcome;
  const [name, setName] = useState('');
  const screen = useRef<HTMLDivElement>(null);
  const backup = useRef<HTMLInputElement>(null);

  useEffect(() => {
    screen.current?.focus();
  }, [page]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape' && canClose) setPage(null);
    if (e.key !== 'Tab') return;
    // The app behind is covered, so the focus stays in here
    const stops = screen.current!.querySelectorAll<HTMLElement>('button:not(:disabled), select, input:not([type="file"])');
    const [first, last] = [stops[0], stops[stops.length - 1]];
    const from = document.activeElement;
    if (e.shiftKey ? from === first || from === screen.current : from === last) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    }
  };

  const startImport = (open: () => void) => {
    welcome.startOwn('import', 'My trades');
    open();
  };

  return (
    <div ref={screen} role="dialog" aria-modal="true" aria-labelledby="welcome-title" tabIndex={-1} onKeyDown={onKeyDown} className="welcome fixed inset-0 z-50 overflow-y-auto outline-none">
      <div className="welcome-bar">
        {page !== 'start' && (
          <button type="button" className="welcome-plain" onClick={() => setPage('start')}><ArrowLeft className="w-4 h-4" />Back</button>
        )}
        {page === 'start' && <label className="welcome-plain"><Languages className="w-4 h-4" /><LanguageSelect /></label>}
        {canClose && (
          <button type="button" className="welcome-plain ml-auto" aria-label="Close" onClick={() => setPage(null)}><X className="w-5 h-5" /></button>
        )}
      </div>

      <div key={page} className="welcome-page rise-in">
        <Candles />
        {page === 'start' && (
          <>
            <h2 id="welcome-title">Welcome to your trading journal</h2>
            <p className="welcome-lead">How do you want to start? You can come back to this page from Settings.</p>
            <div className="welcome-choices">
              <Choice icon={<Download />} title="Import my trades" text="From your broker, MetaTrader, a spreadsheet or a backup." onPress={() => setPage('import')} />
              <Choice
                icon={<Sprout />}
                title="Start empty"
                text={ownSystems.length > 0 ? 'Takes the samples out. Your own systems and trades stay.' : 'A clean journal. Name your first system and go.'}
                onPress={() => (ownSystems.length > 0 ? welcome.startOwn('empty', '') : setPage('name'))}
              />
              <Choice icon={<Compass />} title="Look around first" text="Try everything with sample trades. They are marked, and easy to remove." onPress={welcome.lookAround} />
            </div>
          </>
        )}

        {page === 'import' && (
          <>
            <h2 id="welcome-title">Where are your trades?</h2>
            <p className="welcome-lead">You see every trade before it is added. Files are read on this device.</p>
            <div className="welcome-choices">
              <Choice icon={<Download />} title="At my broker or in MetaTrader" text="Choose the history file, or see which brokers you can connect." onPress={() => startImport(onImportBroker)} />
              <Choice icon={<FileSpreadsheet />} title="In a spreadsheet" text="For backtests. Use a Google Sheets link, a CSV file, or copy and paste." onPress={() => startImport(onImportSpreadsheet)} />
              <Choice icon={<Database />} title="In a backup of this app" text="Brings back everything you saved on another device." onPress={() => backup.current?.click()} />
              <input ref={backup} type="file" accept=".json" aria-label="Backup file" onChange={onRestore} className="hidden" />
            </div>
          </>
        )}

        {page === 'name' && (
          <form
            className="contents"
            onSubmit={e => {
              e.preventDefault();
              welcome.startOwn('empty', name.trim() || 'My first system');
            }}
          >
            <h2 id="welcome-title">Name your first system</h2>
            <p className="welcome-lead">A system is one way you trade, with its own results. You can add more later.</p>
            <div className="welcome-name">
              <input type="text" value={name} onChange={e => setName(e.target.value)} maxLength={60} placeholder="My first system" aria-label="Name of your system" />
              <div className="flex flex-wrap justify-center gap-2" role="group" aria-label="Ideas for a name">
                {IDEAS.map(idea => <button key={idea} type="button" aria-pressed={name === idea} className="welcome-idea" onClick={() => setName(idea)}>{idea}</button>)}
              </div>
              <button type="submit" className="sidebar-primary h-11 w-full rounded-lg text-sm font-semibold cursor-pointer">Start my journal</button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
};
