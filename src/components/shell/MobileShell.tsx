import React, { useEffect, useState } from 'react';
import { ChevronDown, Ellipsis, Plus, Settings, TrendingUp } from 'lucide-react';
import { LossLimit } from '../../lossLimit';
import type { NavItem } from './DesktopSidebar';
import { MarketSessions } from './MarketSessions';
import { signedR, toneOf, TodayCard } from './Today';

interface MobileHeaderProps {
  title: string;
  today: LossLimit;
  openCount: number;
  onOpenSettings: () => void;
  /** What is left in a prop firm account. */
  room?: React.ReactNode;
}

/** Slim bar for phones and upright tablets. Today's figure opens the detail. */
export const MobileHeader: React.FC<MobileHeaderProps> = ({ title, today, openCount, onOpenSettings, room }) => {
  const [isOpen, setIsOpen] = useState(false);
  const { resultR, isLocked } = today;

  return (
    <header className="mobile-header sticky top-0 z-30 bg-zinc-950 border-b border-zinc-800 text-left">
      <div className="flex items-center gap-2 h-14 px-4">
        <span className="app-mark max-sm:hidden!"><TrendingUp className="w-4 h-4" /></span>
        <h1 className="text-lg font-semibold text-zinc-100 truncate mr-auto">{title}</h1>
        <button
          type="button"
          aria-expanded={isOpen}
          onClick={() => setIsOpen(!isOpen)}
          className={`flex items-center gap-1.5 h-10 px-3 rounded-lg border text-xs cursor-pointer ${isLocked ? 'border-rose-500' : 'border-zinc-800'}`}
        >
          <span className="text-zinc-400">Today</span>
          <span className={`font-semibold tabular-nums ${toneOf(resultR)}`}>{signedR(resultR)}</span>
          <ChevronDown className={`w-3.5 h-3.5 text-zinc-500 ${isOpen ? 'rotate-180' : ''}`} />
        </button>
        <button
          type="button"
          id="settings-trigger"
          onClick={onOpenSettings}
          title="Open Application Settings"
          className="grid place-items-center w-10 h-10 -mr-2 rounded-lg text-zinc-400 cursor-pointer"
        >
          <Settings className="w-5 h-5" />
        </button>
      </div>
      {room}
      {isOpen && (
        <div className="grid sm:grid-cols-2 gap-5 px-4 pt-1 pb-4">
          <TodayCard today={today} openCount={openCount} />
          <MarketSessions />
        </div>
      )}
    </header>
  );
};

interface MobileNavProps<Tab extends string> {
  items: NavItem<Tab>[];
  /** Pages that a phone keeps behind More, as the bar has room for four. */
  inMore: string[];
  activeTab: Tab;
  onSelectTab: (tab: Tab) => void;
  onNewTrade: () => void;
}

/** Bottom bar within thumb reach, with New trade in the middle. */
export function MobileNav<Tab extends string>({ items, inMore, activeTab, onSelectTab, onNewTrade }: MobileNavProps<Tab>) {
  const [isMoreOpen, setIsMoreOpen] = useState(false);
  const inBar = items.filter(item => !inMore.includes(item.tab));
  const more = items.filter(item => inMore.includes(item.tab));
  const middle = Math.ceil((inBar.length + (more.length > 0 ? 1 : 0)) / 2);

  useEffect(() => {
    if (!isMoreOpen) return;
    const closeOnEscape = (e: KeyboardEvent) => { if (e.key === 'Escape') setIsMoreOpen(false); };
    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [isMoreOpen]);

  const select = (tab: Tab) => {
    setIsMoreOpen(false);
    onSelectTab(tab);
  };
  const renderItem = ({ tab, label, shortLabel, icon }: NavItem<Tab>) => (
    <button key={tab} type="button" data-tab={tab} aria-current={activeTab === tab ? 'page' : undefined} onClick={() => select(tab)}>
      {icon}
      <span>{shortLabel ?? label}</span>
    </button>
  );

  return (
    <>
      {isMoreOpen && <div className="more-backdrop" onClick={() => setIsMoreOpen(false)} />}
      <nav className="mobile-nav fixed bottom-0 inset-x-0 z-40 bg-zinc-950 border-t border-zinc-800">
        {isMoreOpen && (
          <div id="more-pages" className="more-pages">
            {more.map(({ tab, label, icon }) => (
              <button key={tab} type="button" data-tab={tab} aria-current={activeTab === tab ? 'page' : undefined} onClick={() => select(tab)}>
                {icon}
                <span>{label}</span>
              </button>
            ))}
          </div>
        )}
        <div className="mobile-nav-bar">
          {inBar.slice(0, middle).map(renderItem)}
          <div className="grid place-items-center">
            <button type="button" onClick={() => { setIsMoreOpen(false); onNewTrade(); }} aria-label="New trade" className="sidebar-primary mobile-nav-new">
              <Plus className="w-6 h-6" />
            </button>
          </div>
          {inBar.slice(middle).map(renderItem)}
          {more.length > 0 && (
            <button
              type="button"
              aria-expanded={isMoreOpen}
              aria-controls="more-pages"
              aria-current={more.some(item => item.tab === activeTab) ? 'page' : undefined}
              onClick={() => setIsMoreOpen(!isMoreOpen)}
            >
              <Ellipsis className="w-4 h-4 shrink-0" />
              <span>More</span>
            </button>
          )}
        </div>
      </nav>
    </>
  );
}
