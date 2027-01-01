import React, { useState } from 'react';
import { LiveTrade, TradingSystem } from '../types';
import { AskTrades } from './AskTrades';
import { WeeklyReview } from './WeeklyReview';

interface ReviewPageProps {
  trades: LiveTrade[];
  systems: TradingSystem[];
  /** English name of the app's language, for the AI to write in. */
  language: string;
}

const VIEWS = [{ id: 'week', label: 'Weekly review' }, { id: 'ask', label: 'Ask about your trades' }] as const;
// Remembered until the app is closed, so a look at a trade does not lose the place
let lastView: typeof VIEWS[number]['id'] = 'week';

export const ReviewPage: React.FC<ReviewPageProps> = props => {
  const [view, setView] = useState(lastView);
  return (
    <div className="space-y-4">
      <div className="replay-segment sm:max-w-md" role="group" aria-label="Review or ask">
        {VIEWS.map(({ id, label }) => (
          <button key={id} type="button" aria-pressed={view === id} onClick={() => { lastView = id; setView(id); }}>{label}</button>
        ))}
      </div>
      {view === 'week' ? <WeeklyReview {...props} /> : <AskTrades {...props} />}
    </div>
  );
};
