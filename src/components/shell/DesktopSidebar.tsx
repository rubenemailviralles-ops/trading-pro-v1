import React from 'react';
import { Plus, Settings, TrendingUp } from 'lucide-react';
import { LossLimit } from '../../lossLimit';
import { signedR, toneOf, TodayCard } from './Today';

export interface NavItem<Tab extends string> {
  tab: Tab;
  label: string;
  icon: React.ReactNode;
  /** The number key that opens it. Counted from the top when it is left out. */
  shortcut?: number;
  /** The heading it stands under in the sidebar. */
  group?: string;
  /** For the bar at the bottom of phones and tablets, which has less room. */
  shortLabel?: string;
}

interface DesktopSidebarProps<Tab extends string> {
  title: string;
  subtitle: string;
  items: NavItem<Tab>[];
  activeTab: Tab;
  onSelectTab: (tab: Tab) => void;
  onNewTrade: () => void;
  onOpenSettings: () => void;
  today: LossLimit;
  openCount: number;
  /** What is left in a prop firm account, and the same for the narrow sidebar. */
  room?: React.ReactNode;
  narrowRoom?: React.ReactNode;
}

const Key: React.FC<{ children: React.ReactNode }> = ({ children }) => (
  <kbd className="hidden xl:inline ml-auto text-[10px] font-sans opacity-60 border border-current rounded px-1.5 leading-4">{children}</kbd>
);

export function DesktopSidebar<Tab extends string>({
  title, subtitle, items, activeTab, onSelectTab, onNewTrade, onOpenSettings, today, openCount, room, narrowRoom,
}: DesktopSidebarProps<Tab>) {
  const row = 'w-full flex items-center justify-center xl:justify-start gap-3 h-9 px-2.5 rounded-lg text-[13px] font-medium cursor-pointer transition-colors focus-visible:outline-2 focus-visible:outline-purple-400';

  return (
    <aside id="desktop-sidebar" className="sticky top-0 h-screen w-16 xl:w-60 shrink-0 flex flex-col gap-5 p-3 border-r border-zinc-800 bg-zinc-950 overflow-y-auto text-left">
      <div className="flex items-center justify-center xl:justify-start gap-2.5 px-1 pt-1">
        <span className="app-mark"><TrendingUp className="w-4 h-4" /></span>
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
        {items.map(({ tab, label, icon, shortcut, group }, index) => (
          <React.Fragment key={tab}>
          {group && group !== items[index - 1]?.group && <p className="nav-group"><span className="hidden xl:inline">{group}</span></p>}
          <button
            type="button"
            data-tab={tab}
            onClick={() => onSelectTab(tab)}
            aria-current={activeTab === tab ? 'page' : undefined}
            title={`${label} (${shortcut ?? index + 1})`}
            className={`${row} ${activeTab === tab ? 'sidebar-active' : 'text-zinc-400 hover:text-zinc-100'}`}
          >
            {icon}
            <span className="hidden xl:inline min-w-0 text-start leading-tight">{label}</span>
            <Key>{shortcut ?? index + 1}</Key>
          </button>
          </React.Fragment>
        ))}
      </nav>

      <div className="mt-auto hidden xl:block space-y-5 px-2.5">
        {room}
        <TodayCard today={today} openCount={openCount} />
      </div>

      {/* The narrow sidebar has room for the figure only */}
      <div className="mt-auto xl:hidden text-center" title={today.message}>
        {narrowRoom}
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
