import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {readLanguage, showLanguage, useLanguage} from './i18n';
import {CrashGuard} from './components/CrashGuard';
import {loadAppData, readData} from './storage';
import './index.css';
import './polish.css';
import './account.css';
import './iphone.css';
import './morning.css';
import './guards.css';
import './prop.css';
import './design.css';
import {prepareIphone} from './iphone';

prepareIphone();

/** A backup that Settings can restore, for when the app itself no longer opens. */
const downloadData = () => {
  const data = {
    systems: readData('trading_systems_data'), liveTrades: readData('live_trades_data'), journals: readData('trading_journals_data'),
  };
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(data)], {type: 'application/json'}));
  link.download = 'trading_vault_rescue.json';
  link.click();
};

/** A new language starts the app anew, as parts of it keep what they have drawn. */
const AppInLanguage = () => <App key={useLanguage()} />;

const root = createRoot(document.getElementById('root')!);

// Having the font before the first draw avoids laying out the whole dashboard twice
const fontReady = Promise.race([
  document.fonts?.load('16px "Inter Variable"').catch(() => undefined),
  new Promise(resolve => setTimeout(resolve, 300)),
]);

// Without its texts, such as when offline, the app opens in English
const language = readLanguage();
const languageReady = language === 'en' ? true : showLanguage(language);

Promise.all([loadAppData(), fontReady, languageReady]).then(
  () => root.render(
    <StrictMode>
      <CrashGuard name="The app" actions={<button type="button" className="replay-button" onClick={downloadData}>Download my data</button>}>
        <AppInLanguage />
      </CrashGuard>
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
