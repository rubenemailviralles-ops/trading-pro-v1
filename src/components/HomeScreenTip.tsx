import React, { useState } from 'react';
import { Share, X } from 'lucide-react';
import { isHomeScreenApp, isIphone } from '../iphone';
import { saveSetting } from '../storage';

const CLOSED_SETTING = 'home_screen_tip_closed';

interface HomeScreenTipProps {
  /** Whether there is anything to take along to the Home Screen. */
  hasTrades: boolean;
  onBackup: () => void;
  /** On the first page it can be closed for good. In Settings it always shows. */
  canClose?: boolean;
}

/** How to put the app on an iPhone. iPhones have no button for it that a website can show. */
export const HomeScreenTip: React.FC<HomeScreenTipProps> = ({ hasTrades, onBackup, canClose }) => {
  const [isClosed, setIsClosed] = useState(() => canClose === true && localStorage.getItem(CLOSED_SETTING) !== null);
  if (!isIphone() || isHomeScreenApp() || isClosed) return null;
  return (
    <section className={`home-screen-tip ${canClose ? 'mb-6' : ''}`} aria-label="Put Trading Pro on your Home Screen">
      <div className="flex items-start justify-between gap-3">
        <p><b>Put Trading Pro on your Home Screen</b><br />It opens full screen, like an app.</p>
        {canClose && (
          <button type="button" aria-label="Close" className="replay-icon -mt-1 -mr-1" onClick={() => { saveSetting(CLOSED_SETTING, 'true'); setIsClosed(true); }}><X className="w-4 h-4" /></button>
        )}
      </div>
      <ol>
        <li>Tap <b>Share</b> <Share aria-hidden="true" className="inline w-3.5 h-3.5 align-[-2px]" />. It can be behind the <b>•••</b> button.</li>
        <li>Choose <b>Add to Home Screen</b>. You may have to scroll down.</li>
        <li>Leave <b>Open as Web App</b> on if you see it, and tap <b>Add</b>.</li>
      </ol>
      {hasTrades && (<>
        <p>The app on your Home Screen starts empty, because iPhones keep its trades apart from this page. To take yours along, save a backup here and restore it there, in Settings.</p>
        <button type="button" onClick={onBackup} className="replay-button justify-self-start">Save a backup</button>
      </>)}
    </section>
  );
};
