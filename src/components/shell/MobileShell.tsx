import React, { useState } from 'react';
import { ChevronDown, Plus, Settings, Sunrise, TrendingUp } from 'lucide-react';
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
  /** Left out while the morning page is switched off */
  onOpenMorning?: () => void;
  isMorning?: boolean;
}

/** Slim bar for phones and upright tablets. Today's figure opens the detail. */
export const MobileHeader: React.FC<MobileHeaderProps> = ({ title, today, openCount, onOpenSettings, onOpenMorning, isMorning, room }) => {
  const [isOpen, setIsOpen] = useState(false);
  const { resultR, isLocked } = today;

  return (
    <header className="mobile-header sticky top-0 z-30 bg-zinc-950 border-b border-zinc-800 text-left">
      <div className="flex items-center gap-2 h-14 px-4">
        <span className="app-mark max-sm:hidden!"><TrendingUp className="w-4 h-4" /></span>
        <h1 className="text-sm font-semibold text-zinc-100 truncate mr-auto">{title}</h1>
        {onOpenMorning && (
          <button
            type="button"
            onClick={onOpenMorning}
            aria-label="Morning page"
            aria-current={isMorning ? 'page' : undefined}
            className={`grid place-items-center w-10 h-10 shrink-0 rounded-lg cursor-pointer ${isMorning ? 'text-purple-400' : 'text-zinc-400'}`}
          >
            <Sunrise className="w-5 h-5" />
          </button>
        )}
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
  activeTab: Tab;
  onSelectTab: (tab: Tab) => void;
  onNewTrade: () => void;
}

/** Bottom bar within thumb reach, with New trade in the middle. */
export function MobileNav<Tab extends string>({ items, activeTab, onSelectTab, onNewTrade }: MobileNavProps<Tab>) {
  const middle = Math.floor(items.length / 2);
  const renderItem = ({ tab, label, icon }: NavItem<Tab>) => (
    <button
      key={tab}
      type="button"
      data-tab={tab}
      aria-current={activeTab === tab ? 'page' : undefined}
      onClick={() => onSelectTab(tab)}
      className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-1 ${items.length > 5 ? 'text-[10px] tracking-tight' : 'text-[11px]'} cursor-pointer ${
        activeTab === tab ? 'is-active text-zinc-100 font-semibold' : 'text-zinc-500'
      }`}
    >
      {icon}
      <span className="max-w-full truncate px-0.5">{label}</span>
    </button>
  );

  return (
    <nav className="mobile-nav fixed bottom-0 inset-x-0 z-40 bg-zinc-950 border-t border-zinc-800">
      <div className="flex h-16 max-w-xl mx-auto">
        <div className="flex flex-1 min-w-0">{items.slice(0, middle).map(renderItem)}</div>
        <button type="button" onClick={onNewTrade} aria-label="New trade" className="sidebar-primary self-center grid place-items-center w-12 h-12 mx-2 shrink-0 rounded-full cursor-pointer">
          <Plus className="w-6 h-6" />
        </button>
        <div className="flex flex-1 min-w-0">{items.slice(middle).map(renderItem)}</div>
      </div>
    </nav>
  );
}
