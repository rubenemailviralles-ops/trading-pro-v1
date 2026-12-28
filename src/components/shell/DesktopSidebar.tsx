import React from 'react';
import { Plus, Settings, TrendingUp } from 'lucide-react';
import { LiveTrade } from '../../types';
import { MarketSessions } from './MarketSessions';
import { signedR, toneOf, TodayCard, useToday } from './Today';

export interface NavItem<Tab extends string> {
  tab: Tab;
  label: string;
  icon: React.ReactNode;
}

interface DesktopSidebarProps<Tab extends string> {
  title: string;
  subtitle: string;
  items: NavItem<Tab>[];
  activeTab: Tab;
  onSelectTab: (tab: Tab) => void;
  onNewTrade: () => void;
  onOpenSettings: () => void;
  liveTrades: LiveTrade[];
  lossLimitR: number | '';
}

const Key: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="hidden xl:inline ml-auto text-[10px] font-sans opacity-60 border border-current rounded px-1.5 leading-4">{children}</kbd>
);

export function DesktopSidebar<Tab extends string>({
  title, subtitle, items, activeTab, onSelectTab, onNewTrade, onOpenSettings, liveTrades, lossLimitR,
}: DesktopSidebarProps<Tab>) {
  const today = useToday(liveTrades, lossLimitR);
  const row = 'w-full flex items-center justify-center xl:justify-start gap-3 h-9 px-2.5 rounded-lg text-[13px] font-medium cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-emerald-500';

  return (
    <aside id="desktop-sidebar" className="sticky top-0 h-screen w-16 xl:w-60 shrink-0 flex flex-col gap-5 p-3 border-r border-zinc-800 bg-zinc-950 overflow-y-auto text-left">
      <div className="flex items-center justify-center xl:justify-start gap-2.5 px-1 pt-1">
        <TrendingUp className="w-5 h-5 text-emerald-400 shrink-0" />
        <div className="hidden xl:block min-w-0">
          <h1 className="text-[13px] font-semibold text-zinc-100 truncate">{title}</h1>
          <p className="text-[11px] text-zinc-500 truncate">{subtitle}</p>
        </div>
      </div>

      <button type="button" onClick={onNewTrade} aria-label="New trade" title="Log a live trade (N)" className={`${row} sidebar-primary`}>
        <Plus className="w-4 h-4 shrink-0" />
        <span className="hidden xl:inline">New trade</span>
        <Key>N</Key>
      </button>

      <nav className="space-y-1">
        {items.map(({ tab, label, icon }, index) => (
          <button
            key={tab}
            type="button"
            data-tab={tab}
            onClick={() => onSelectTab(tab)}
            aria-current={activeTab === tab ? 'page' : undefined}
            title={`${label} (${index + 1})`}
            className={`${row} ${activeTab === tab ? 'sidebar-active' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {icon}
            <span className="hidden xl:inline truncate">{label}</span>
            <Key>{index + 1}</Key>
          </button>
        ))}
      </nav>

      <div className="mt-auto hidden xl:block space-y-5 px-2.5">
        <TodayCard liveTrades={liveTrades} lossLimitR={lossLimitR} />
        <MarketSessions />
      </div>

      {/* The narrow sidebar has room for the figure only */}
      <div className="mt-auto xl:hidden text-center" title={today.message}>
        <span className="block text-[11px] text-zinc-500">Today</span>
        <span className={`text-xs font-semibold tabular-nums ${toneOf(today.resultR)}`}>{signedR(today.resultR)}</span>
      </div>

      <button
        type="button"
        id="settings-trigger"
        onClick={onOpenSettings}
        title="Open Application Settings"
        className={`${row} text-zinc-400 hover:text-zinc-100`}
      >
        <Settings className="w-4 h-4 shrink-0" />
        <span className="hidden xl:inline">Settings</span>
      </button>
    </aside>
  );
}
