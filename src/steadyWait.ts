// Browsers slow down the timers of a page that is not in view, to once a minute after a while. Those of a worker keep
// their time, so an order that waits for a candle is not late because the trader looks at another tab.

const SOURCE = 'onmessage = e => setTimeout(() => postMessage(e.data[0]), e.data[1]);';
const waiting = new Map<number, () => void>();
let worker: Worker | null | undefined;
let nextId = 1;

const getWorker = (): Worker | null => {
  if (worker !== undefined) return worker;
  try {
    worker = new Worker(URL.createObjectURL(new Blob([SOURCE], { type: 'text/javascript' })));
    worker.onmessage = ({ data }) => waiting.get(data as number)?.();
  } catch {
    worker = null; // the page's own timer does it then
  }
  return worker;
};

/** Waits, or ends at once when it is called off. */
export const steadyWait = (ms: number, signal: AbortSignal): Promise<void> => new Promise(resolve => {
  if (signal.aborted || ms <= 0) { resolve(); return; }
  const id = nextId++;
  const done = () => {
    waiting.delete(id);
    clearTimeout(timer);
    signal.removeEventListener('abort', done);
    resolve();
  };
  const timer = setTimeout(done, ms);
  waiting.set(id, done);
  signal.addEventListener('abort', done);
  getWorker()?.postMessage([id, ms]);
});
