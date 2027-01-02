import { useEffect, useRef } from 'react';
import { showToast } from '../toasts';
import { LiveTrade } from '../types';
import { hurriedTrades, openedMs } from './coolDown';
import { startBreak, useBreakEnd, useGuardSettings } from './settings';

/** A trade that came in longer ago is history, and a break no longer helps. */
const FRESH_MS = 60 * 60_000;

/** Suggests a break when a trade that was made at the broker itself turns out to follow right after a loss. The ticket does so for trades made in the app. */
export function useHurryNotice(trades: LiveTrade[]): void {
  const { coolDown: { isOn, minutes } } = useGuardSettings();
  const isOnBreak = useBreakEnd() > Date.now();
  const known = useRef<Set<string> | null>(null);
  useEffect(() => {
    const before = known.current;
    known.current = new Set(trades.map(t => t.id));
    if (!before || !isOn || isOnBreak) return;
    const isNew = (t: LiveTrade) => !before.has(t.id) && t.broker !== undefined && !t.broker.live && Date.now() - (openedMs(t) ?? 0) < FRESH_MS;
    if (!trades.some(isNew)) return;
    const hurried = hurriedTrades(trades, minutes).find(isNew);
    if (!hurried) return;
    showToast({
      id: 'cool-down', title: 'That was quick after a loss', text: `You opened ${hurried.pair} within ${minutes} minutes of a loss. Take a ${minutes}-minute break?`,
      button: 'Take a break', onPress: () => startBreak(minutes),
    });
  }, [trades, isOn, isOnBreak, minutes]);
}
