import { CodeError } from '../types';
import runtimeJs from './runtime.js?raw';
import runtimePy from './runtime.py?raw';

/**
 * The closed box for JavaScript and Python. It is a page of its own inside the app, with no origin: it has no storage,
 * no cookies and no way to the page around it, and its rules allow no network, apart from Python itself. In there a
 * worker runs the code, so that code which never ends can be stopped by taking the box away. All it gets is candles.
 */

const PYTHON = 'https://cdn.jsdelivr.net/pyodide/v314.0.8/full/';

const workerJs = `${runtimeJs}
self.onmessage = e => { const { id, data, code } = e.data; try { postMessage({ id, made: JSON.stringify(runUserScript(data, code)) }); } catch (x) { const at = /<anonymous>:(\\d+):\\d+/.exec(String(x && x.stack)); postMessage({ id, error: String(x && x.message || x).slice(0, 400), kind: /not available here/.test(String(x && x.message)) ? 'unsupported' : x instanceof SyntaxError ? 'wrong' : 'failed', line: at ? Number(at[1]) - 2 : undefined }); } };`;

const workerPy = `
const ready = (async () => {
  const { loadPyodide } = await import('${PYTHON}pyodide.mjs');
  const py = await loadPyodide({ indexURL: '${PYTHON}' });
  await py.loadPackage(['numpy', 'pandas'], { messageCallback() {}, errorCallback() {} });
  // Python in a browser can reach the page through these two. The code of the user has no need for them.
  py.runPython(${JSON.stringify(runtimePy)});
  py.runPython("import sys\\nfor _n in ('js', 'pyodide_js', 'pyodide.http', 'pyodide.code', 'micropip'):\\n    sys.modules[_n] = None");
  return py;
})();
ready.then(() => postMessage({ ready: true }), x => postMessage({ broken: String(x && x.message || x).slice(0, 300) }));
self.onmessage = async e => { const { id, data, code } = e.data; try { const py = await ready; postMessage({ running: id }); const run = py.globals.get('run_user'); postMessage({ id, made: run(JSON.stringify(data), code) }); } catch (x) { postMessage({ id, error: String(x && x.message || x).split('\\n').filter(Boolean).slice(-1)[0].slice(0, 400), kind: 'failed' }); } };`;

const pageOf = (source: string, isPython: boolean) => {
  const rules = isPython
    ? `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob: https://cdn.jsdelivr.net; connect-src https://cdn.jsdelivr.net; worker-src blob:`
    : `default-src 'none'; script-src 'unsafe-inline' 'unsafe-eval' blob:; worker-src blob:`;
  const start = `const w = new Worker(URL.createObjectURL(new Blob([${JSON.stringify(source)}], { type: 'text/javascript' })));
w.onmessage = e => parent.postMessage(e.data, '*');
w.onerror = e => parent.postMessage({ broken: String(e.message || 'It could not start.') }, '*');
addEventListener('message', e => { if (e.source === parent) w.postMessage(e.data); });
parent.postMessage({ open: true }, '*');`;
  return `<!doctype html><meta http-equiv="Content-Security-Policy" content="${rules}"><script>${start.replace(/<\/(script)/gi, '<\\/$1')}</script>`;
};

interface Job { id: number; data: unknown; code: string; ms: number; resolve: (v: string) => void; reject: (e: Error) => void; timer?: number }
class Box {
  private frame: HTMLIFrameElement | null = null;
  private jobs: Job[] = [];
  private last = 0;
  private isOpen = false;
  private idle?: number;
  constructor(private readonly isPython: boolean) {}
  private readonly hear = (e: MessageEvent) => {
    if (!this.frame || e.source !== this.frame.contentWindow) return;
    const said = e.data as { id?: number; made?: unknown; error?: unknown; kind?: unknown; line?: unknown; open?: boolean; broken?: unknown; running?: number };
    if (said.open) { this.isOpen = true; this.next(); return; }
    if (said.broken !== undefined) { console.error('The closed box did not start', said.broken); this.end(new CodeError(this.isPython ? 'Python could not be loaded. It needs the internet the first time. Check the connection and try again.' : 'This code could not be started.', 'failed')); return; }
    const job = this.jobs[0];
    if (!job) return;
    if (said.running === job.id) { this.watch(job); return; }
    if (said.id !== job.id) return;
    clearTimeout(job.timer);
    this.jobs.shift();
    if (typeof said.made === 'string') job.resolve(said.made);
    else job.reject(new CodeError(String(said.error ?? 'This code stopped.'), said.kind === 'unsupported' ? 'unsupported' : said.kind === 'wrong' ? 'wrong' : 'failed', typeof said.line === 'number' && said.line > 0 ? said.line : undefined));
    this.next();
  };
  private watch(job: Job) { clearTimeout(job.timer); job.timer = window.setTimeout(() => this.end(new CodeError('This code takes too long on these candles. Look for a loop that never ends, or use fewer candles.', 'failed')), job.ms); }
  private next() {
    clearTimeout(this.idle);
    const job = this.jobs[0];
    // Python keeps some 100 MB, which goes back after a while
    if (!job) { this.idle = window.setTimeout(() => this.close(), this.isPython ? 180_000 : 20_000); return; }
    if (!this.isOpen) return;
    if (this.isPython) { clearTimeout(job.timer); job.timer = window.setTimeout(() => this.end(new CodeError('Python is taking too long to load. Check the connection and try again.', 'failed')), 120_000); } else this.watch(job);
    this.frame!.contentWindow!.postMessage({ id: job.id, data: job.data, code: job.code }, '*');
  }
  private close() { window.removeEventListener('message', this.hear); this.frame?.remove(); this.frame = null; this.isOpen = false; }
  /** Takes the box away, with whatever still runs in it. Work that waits gets a new one. */
  private end(error: Error) {
    const job = this.jobs.shift();
    clearTimeout(job?.timer);
    this.close();
    job?.reject(error);
    if (this.jobs.length > 0) this.open();
  }
  private open() {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.setAttribute('aria-hidden', 'true');
    frame.title = 'Code';
    frame.style.cssText = 'position:fixed;width:1px;height:1px;left:-9px;border:0;visibility:hidden';
    frame.srcdoc = pageOf(this.isPython ? workerPy : workerJs, this.isPython);
    this.frame = frame;
    window.addEventListener('message', this.hear);
    document.body.append(frame);
  }
  run(data: unknown, code: string, ms: number): Promise<string> {
    return new Promise((resolve, reject) => {
      this.jobs.push({ id: ++this.last, data, code, ms, resolve, reject });
      if (!this.frame) this.open(); else if (this.jobs.length === 1) this.next();
    });
  }
}
const boxes: { python?: Box; javascript?: Box } = {};
export const runInBox = (language: 'python' | 'javascript', data: unknown, code: string, ms = 20_000) => (boxes[language] ??= new Box(language === 'python')).run(data, code, ms);
