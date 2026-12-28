import React from 'react';
import { Plus, Settings, TrendingUp } from 'lucide-react';
import { LiveTrade } from '../../types';
import { MarketSessions } from './MarketSessions';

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

/** Net result of trades dated today against the loss limit set under Risk Limits. */
const TodayCard: React.FC<{ liveTrades: LiveTrade[]; lossLimitR: number | '' }> = ({ liveTrades, lossLimitR }) => {
  // The same UTC date that the trade form fills in
  const today = new Date().toISOString().split('T')[0];
  const closedToday = liveTrades.filter(t => t.date === today && t.status !== 'active');
  const openCount = liveTrades.filter(t => t.status === 'active').length;
  const resultR = closedToday.reduce((sum, t) => sum + (t.rMultiple ?? 0), 0);
  const limit = Number(lossLimitR) || 0;
  const used = limit > 0 ? Math.min(1, Math.max(0, -resultR) / limit) : 0;

  return (
    <section className="space-y-2" aria-label="Today">
      <div className="flex items-baseline justify-between">
        <h2 className="text-xs text-zinc-400">Today</h2>
        <span className={`text-lg font-semibold tabular-nums ${resultR > 0 ? 'text-emerald-400' : resultR < 0 ? 'text-rose-400' : 'text-zinc-200'}`}>
          {resultR > 0 ? '+' : ''}{resultR.toFixed(2)}R
        </span>
      </div>
      <div className="h-1 rounded-full bg-zinc-800 overflow-hidden">
        <div className="h-full bg-rose-500" style={{ width: `${used * 100}%` }} />
      </div>
      <p className={`text-xs ${used >= 1 ? 'text-rose-400 font-semibold' : 'text-zinc-500'}`}>
        {used >= 1
          ? 'Daily loss limit reached. Stop trading.'
          : limit > 0 ? `${Math.max(0, limit + Math.min(0, resultR)).toFixed(1)}R left before your loss limit` : 'No loss limit set'}
      </p>
      <p className="text-xs text-zinc-500">{closedToday.length} closed, {openCount} open</p>
    </section>
  );
};

export function DesktopSidebar<Tab extends string>({
  title, subtitle, items, activeTab, onSelectTab, onNewTrade, onOpenSettings, liveTrades, lossLimitR,
}: DesktopSidebarProps<Tab>) {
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

      <button type="button" onClick={onNewTrade} title="Log a live trade (N)" className={`${row} sidebar-primary`}>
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

      <button
        type="button"
        onClick={onOpenSettings}
        title="Open Application Settings"
        className={`${row} mt-auto xl:mt-0 text-zinc-400 hover:text-zinc-100`}
      >
        <Settings className="w-4 h-4 shrink-0" />
        <span className="hidden xl:inline">Settings</span>
      </button>
    </aside>
  );
}
