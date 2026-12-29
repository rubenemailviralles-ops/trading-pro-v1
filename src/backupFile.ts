import { REVIEWS_KEY } from './reviewStore';
import { readData } from './storage';
import type { JournalEntry, LiveTrade, TradingSystem } from './types';

/** User-entered data kept only in localStorage, copied as-is into JSON backups. */
export const BACKUP_LOCAL_DATA_KEYS = [
  'live_daily_balances',
  'live_daily_drawdowns',
  'live_daily_drawdown_limits',
  'live_yellow_limit',
  'live_red_limit',
  'live_risk_per_trade',
  'account_balance',
  'predefined_custom_tags',
  'app_block_layouts',
  'replay_indicators',
  'replay_own_indicators',
  'replay_favourites',
  'replay_exit_plans',
  'live_chart',
  'chart_look',
  'saved_charts',
  'drawing_prefs',
  'drawing_styles',
  REVIEWS_KEY,
];

export const BACKUP_SETTINGS = ['theme', 'lang', 'winColor', 'lossColor', 'accentColor'] as const;

/** Everything a JSON backup holds, as it is on this device now. */
export const buildBackup = () => {
  const pick = (names: readonly string[], prefix = '') => Object.fromEntries(
    names.map(name => [name, localStorage.getItem(prefix + name)]).filter((entry): entry is [string, string] => entry[1] !== null),
  );
  return {
    version: '1.0.0',
    exportDate: new Date().toISOString(),
    systems: readData<TradingSystem[]>('trading_systems_data') ?? [],
    liveTrades: readData<LiveTrade[]>('live_trades_data') ?? [],
    journals: readData<Record<string, JournalEntry>>('trading_journals_data') ?? {},
    settings: pick(BACKUP_SETTINGS, 'setting_'),
    localData: pick(BACKUP_LOCAL_DATA_KEYS),
  };
};

export type Backup = ReturnType<typeof buildBackup>;

export const downloadBackup = (backup: Backup = buildBackup(), name = 'trading_vault_backup'): void => {
  const url = URL.createObjectURL(new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}_${backup.exportDate.split('T')[0]}.json`;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};
