import { useState } from 'react';
import { saveSetting } from './storage';
import { LiveTrade, TradingSystem } from './types';
import { FIRST_STEPS_KEY, hasSamples, isNewUser, makeSystem, Start, WELCOME_KEY, withoutSamples, withSamples } from './welcome';

export type WelcomePage = 'start' | 'import' | 'name';

/** The welcome, the list of first steps, and the samples a new user can look at. */
export const useWelcome = (systems: TradingSystem[], liveTrades: LiveTrade[], onSystems: (systems: TradingSystem[], selectId?: string) => void) => {
  const [isFirst, setIsFirst] = useState(() => isNewUser(systems, liveTrades));
  const [page, setPage] = useState<WelcomePage | null>(isFirst ? 'start' : null);
  const [start, setStart] = useState(() => localStorage.getItem(WELCOME_KEY) as Start | null);
  const [hasFirstSteps, setHasFirstSteps] = useState(() => localStorage.getItem(FIRST_STEPS_KEY) === 'on');

  const own = withoutSamples(systems, liveTrades);
  const showFirstSteps = (isOn: boolean) => {
    setHasFirstSteps(isOn);
    saveSetting(FIRST_STEPS_KEY, isOn ? 'on' : 'off');
  };
  const begin = (choice: Start) => {
    setStart(choice);
    saveSetting(WELCOME_KEY, choice);
    showFirstSteps(true);
    setIsFirst(false);
    setPage(null);
  };

  return {
    page, setPage, start, hasFirstSteps, showFirstSteps,
    /** A new user has to choose. Anyone else can close the welcome again. */
    canClose: !isFirst,
    ownSystems: own,
    hasSamples: systems.some(hasSamples),
    lookAround: () => {
      const all = withSamples(systems);
      onSystems(all, all.find(hasSamples)?.id);
      begin('look');
    },
    /** Leaves only what is the user's own. There is always one system, so without any it makes one with this name. */
    startOwn: (choice: 'import' | 'empty', name: string) => {
      onSystems(own.length > 0 ? own : [makeSystem(name)]);
      begin(choice);
    },
    removeSamples: () => {
      if (own.length > 0) onSystems(own);
      else setPage('name');
    },
  };
};

export type Welcoming = ReturnType<typeof useWelcome>;
