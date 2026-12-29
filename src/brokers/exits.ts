import { BrokerError, Exits } from './broker';

/** An exit order that waits at the broker. One order can hold both a stop and a target. */
export interface HeldExit {
  id: string;
  stop?: string;
  target?: string;
}

const isPrice = (text?: string): text is string => Number(text) > 0;
export const stopOf = (held: HeldExit[]): number | null => Number(held.map(h => h.stop).find(isPrice)) || null;
export const targetOf = (held: HeldExit[]): number | null => Number(held.map(h => h.target).find(isPrice)) || null;

interface ExitTools {
  place: (kind: 'stop' | 'target', price: string) => Promise<unknown>;
  cancel: (ids: string[]) => Promise<unknown>;
}

/**
 * Changes exits at a broker that keeps them as orders of their own. The new one always goes in before the old one is
 * taken out, so the trade never is without a stop.
 */
export async function swapExits(held: HeldExit[], { stopLoss, takeProfit, trailingStop }: Exits, { place, cancel }: ExitTools): Promise<void> {
  if (trailingStop) throw new BrokerError('The app cannot trail a stop at this broker. Move the stop yourself.', 'no-trailing');
  if (stopLoss !== undefined && !isPrice(stopLoss)) throw new BrokerError('A trade at a broker always needs a stop.', 'no-stop');
  const isStale = ({ stop, target }: HeldExit) => (stopLoss !== undefined && isPrice(stop)) || (takeProfit !== undefined && isPrice(target));
  const stale = held.filter(isStale);
  // An order that holds both goes as a whole, so the half that stays is placed again
  const stop = stopLoss ?? stale.map(h => h.stop).find(isPrice);
  const target = takeProfit === undefined ? stale.map(h => h.target).find(isPrice) : takeProfit;
  if (stop) await place('stop', stop);
  if (target) await place('target', target);
  if (stale.length > 0) await cancel(stale.map(h => h.id));
}
