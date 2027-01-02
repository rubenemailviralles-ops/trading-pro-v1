import React from 'react';
import { FlaskRound } from 'lucide-react';
import '../welcome.css';

export const SampleBadge = () => <span className="sample-badge">Sample</span>;

/** Says that the results on this page are made up. */
export const SampleNote: React.FC<{ onRemove: () => void }> = ({ onRemove }) => (
  <div className="sample-note" role="note">
    <FlaskRound className="w-4 h-4 shrink-0" />
    <p><b>These are sample trades, not yours.</b> They show what your own results will look like.</p>
    <button type="button" onClick={onRemove}>Remove samples</button>
  </div>
);
