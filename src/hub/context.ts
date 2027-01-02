import { createContext, useContext } from 'react';
import { LiveTrade, TradingSystem } from '../types';
import { ReportTarget } from './parts';
import { Home, Me, SharedSystem } from './types';

export type View =
  | { page: 'room'; id: string }
  | { page: 'communities' }
  | { page: 'community'; id: string }
  | { page: 'competitions' }
  | { page: 'competition'; id: string }
  | { page: 'systems' }
  | { page: 'ranking' }
  | { page: 'person'; id: string }
  | { page: 'reports' };

/** What the app lends to the hub. */
export interface AppSide {
  systems: TradingSystem[];
  liveTrades: LiveTrade[];
  onAddSystem: (system: TradingSystem) => void;
  onUpdateSystem: (id: string, change: Partial<TradingSystem>) => void;
  /** Leaves the hub for the page where a system is tested or traded */
  onOpenSystem: (id: string, where: 'backtesting' | 'live') => void;
}

export interface HubState extends AppSide {
  me: Me;
  home: Home;
  blocked: Set<string>;
  /** Reads the list of rooms and communities again */
  refresh: () => Promise<void>;
  go: (view: View) => void;
  back: () => void;
  report: (target: ReportTarget) => void;
  takeSystem: (system: SharedSystem) => Promise<void>;
  markRead: (roomId: string) => void;
}

export const HubContext = createContext<HubState | null>(null);
export const useHub = (): HubState => useContext(HubContext)!;
