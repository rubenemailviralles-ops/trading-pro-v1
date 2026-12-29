import {StrictMode} from 'react';
import {createRoot} from 'react-dom/client';
import App from './App.tsx';
import {isCloudOn} from './cloud/config';
import {ProfileGate} from './cloud/ProfileGate';
import {LoadError} from './components/LoadError';
import {loadAppData} from './storage';
import './index.css';

const root = createRoot(document.getElementById('root')!);

// Having the font before the first draw avoids laying out the whole dashboard twice
const fontReady = Promise.race([
  document.fonts?.load('16px "Inter Variable"').catch(() => undefined),
  new Promise(resolve => setTimeout(resolve, 300)),
]);

// With profiles, the gate opens the data once it knows whose it is
Promise.all([isCloudOn ? undefined : loadAppData(), fontReady]).then(
  () => root.render(
    <StrictMode>
      {isCloudOn ? <ProfileGate><App /></ProfileGate> : <App />}
    </StrictMode>,
  ),
  (error) => root.render(<LoadError error={error} />),
);
