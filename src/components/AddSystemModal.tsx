import React, { useState } from 'react';
import { TradingSystem } from '../types';
import { readPicture } from '../pictures';
import { X, AlertCircle, BookOpen } from 'lucide-react';

const READY_MADE = ['breakout_pattern', 'reversal_pattern', 'trend_pullback_pattern'];

interface AddSystemModalProps {
  onClose: () => void;
  onSave: (system: TradingSystem) => void;
}

export const AddSystemModal: React.FC<AddSystemModalProps> = ({ onClose, onSave }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  const [uploads, setUploads] = useState<(string | null)[]>([null, null, null]);

  const [customUrl1, setCustomUrl1] = useState('');
  const [customUrl2, setCustomUrl2] = useState('');
  const [customUrl3, setCustomUrl3] = useState('');

  const [useUploads, setUseUploads] = useState(false);

  const handleFileChange = async (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const field = e.target;
    const file = field.files?.[0];
    const put = (picture: string | null) => setUploads(now => now.map((old, i) => (i === idx ? picture : old)));
    setError('');
    put(null);
    if (!file) return;
    try {
      const picture = await readPicture(file);
      if (field.files?.[0] === file) put(picture); // another one can have been picked since
    } catch {
      field.value = '';
      setError('This file could not be read.');
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('Give your system a name.');
      return;
    }
    if (!description.trim()) {
      setError('Say what the setup is.');
      return;
    }

    const images = useUploads ? [customUrl1, customUrl2, customUrl3].map((url, i) => url.trim() || uploads[i] || READY_MADE[i]) : READY_MADE;

    // Default starter trades representing 10 starter backtest slots (completely empty to not skew stats)
    const starterTrades = Array.from({ length: 10 }).map((_, i) => ({
      id: `bt-trade-${Math.random().toString(36).substr(2, 9)}`,
      tradeNumber: i + 1,
      outcome: '' as const,
      rMultiple: '' as const,
      notes: '',
      date: ''
    }));

    const newSystem: TradingSystem = {
      id: `system-${Math.random().toString(36).substr(2, 9)}`,
      name: name.trim(),
      description: description.trim(),
      notes: notes.trim() || '',
      images,
      backtests: starterTrades,
      createdAt: new Date().toISOString()
    };

    onSave(newSystem);
  };

  const pictures = [[customUrl1, setCustomUrl1], [customUrl2, setCustomUrl2], [customUrl3, setCustomUrl3]] as const;

  return (
    <div className="sheet-backdrop">
      <form onSubmit={handleSubmit} className="sheet" role="dialog" aria-modal="true" aria-label="New trading system">
        <header className="sheet-head">
          <BookOpen />
          <h3>New trading system</h3>
          <button type="button" onClick={onClose} className="replay-icon" aria-label="Close"><X className="w-4 h-4" /></button>
        </header>

        <div className="sheet-body">
          {error && <p role="alert" className="sheet-alert"><AlertCircle />{error}</p>}

          <label className="field">
            <span>Name</span>
            <input type="text" value={name} onChange={(e) => { setName(e.target.value); setError(''); }} placeholder="Such as: London breakout" />
          </label>

          <label className="field">
            <span>What is the setup?</span>
            <textarea rows={3} value={description} onChange={(e) => { setDescription(e.target.value); setError(''); }} placeholder="When do you enter, on which markets and which timeframe?" />
          </label>

          <label className="field">
            <span>Rules</span>
            <textarea rows={4} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder={'One rule on each line, such as:\nTake profit at 2R or more\nNo trades 30 minutes before big news'} />
          </label>

          <div className="space-y-3">
            <div>
              <h4 className="sheet-title">Example pictures</h4>
              <p className="text-xs text-zinc-400">Three charts that show what the setup looks like.</p>
            </div>
            <div className="replay-segment">
              <button type="button" aria-pressed={!useUploads} onClick={() => setUseUploads(false)}>Ready-made</button>
              <button type="button" aria-pressed={useUploads} onClick={() => setUseUploads(true)}>My own</button>
            </div>
            {!useUploads ? (
              <p className="text-xs text-zinc-400">A breakout, a double bottom and a pullback in a trend are added for you.</p>
            ) : (
              <div className="sheet-fields">
                {pictures.map(([url, setUrl], i) => (
                  <div key={i} className="field">
                    <span>Picture {i + 1}</span>
                    <input type="text" value={url} onChange={(e) => setUrl(e.target.value)} placeholder="Paste a link" aria-label={`Link to picture ${i + 1}`} />
                    <input type="file" accept="image/*" onChange={(e) => handleFileChange(i, e)} aria-label={`File for picture ${i + 1}`} />
                    {uploads[i] && !url.trim() && <img src={uploads[i]!} alt="" className="h-20 w-full rounded-lg object-cover" />}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        <footer className="sheet-foot">
          <button type="button" onClick={onClose} className="replay-button">Cancel</button>
          <button type="submit" className="replay-button is-strong">Save system</button>
        </footer>
      </form>
    </div>
  );
};
