import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {loadAppData} from './storage';
import './index.css';
import './polish.css';

const root = createRoot(document.getElementById('root')!);

// Having the font before the first draw avoids laying out the whole dashboard twice
const fontReady = Promise.race([
  document.fonts?.load('16px "Inter Variable"').catch(() => undefined),
  new Promise(resolve => setTimeout(resolve, 300)),
]);

Promise.all([loadAppData(), fontReady]).then(
  () => root.render(
    <StrictMode>
      <App />
    </StrictMode>,
  ),
  (error) => {
    console.error('Could not open saved data', error);
    root.render(
      <div role="alert" className="min-h-screen bg-zinc-950 text-zinc-100 flex flex-col items-center justify-center gap-4 p-6 text-center">
        <h1 className="text-lg font-bold">Your saved data could not be opened</h1>
        <p className="text-sm text-zinc-300 max-w-md">
          Nothing has been changed or deleted. Close other tabs of this app, then reload. If this keeps happening, restart your browser.
        </p>
        <button
          type="button"
          onClick={() => window.location.reload()}
          className="bg-emerald-500 hover:bg-emerald-600 text-black text-sm font-bold px-4 py-2 rounded-lg cursor-pointer"
        >
          Reload
        </button>
      </div>,
    );
  },
);
