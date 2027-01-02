import { saveSetting } from '../storage';
import { ExitPlan } from './engine';
import { isTrail, movesOf } from './trails';

const PLANS_SETTING = 'replay_exit_plans';

const asR = (value: unknown) => (typeof value === 'number' && value > 0 && Number.isFinite(value) ? value : null);

/** The exit plan of each trading system, by the id of the system. */
export const readExitPlans = (): Record<string, ExitPlan> => {
  try {
    const saved: Record<string, Partial<ExitPlan> | null> = JSON.parse(localStorage.getItem(PLANS_SETTING) ?? '{}') ?? {};
    return Object.fromEntries(Object.entries(saved).map(([id, plan]) => [id, { targetR: asR(plan?.targetR), ...movesOf({ trailR: asR(plan?.trailR), trail: isTrail(plan?.trail) ? plan.trail : null, breakEvenR: asR(plan?.breakEvenR) }) }]));
  } catch (e) {
    console.error('Could not read the exit plans', e);
    return {};
  }
};

export const saveExitPlans = (plans: Record<string, ExitPlan>) => saveSetting(PLANS_SETTING, JSON.stringify(plans));
