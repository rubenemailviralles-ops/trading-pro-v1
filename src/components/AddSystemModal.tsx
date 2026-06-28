import React, { useState } from 'react';
import { TradingSystem } from '../types';
import { X, Plus, AlertCircle, Sparkles } from 'lucide-react';

interface AddSystemModalProps {
  onClose: () => void;
  onSave: (system: TradingSystem) => void;
}

export const AddSystemModal: React.FC<AddSystemModalProps> = ({ onClose, onSave }) => {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [notes, setNotes] = useState('');
  const [error, setError] = useState('');

  // 3 Pictures selector state
  // We'll support selecting from 3 beautiful built-in trading presets OR uploading custom URLs / files.
  const [images, setImages] = useState<string[]>([
    'breakout_pattern', // Preset 1
    'reversal_pattern', // Preset 2
    'trend_pullback_pattern' // Preset 3
  ]);

  const [customUrl1, setCustomUrl1] = useState('');
  const [customUrl2, setCustomUrl2] = useState('');
  const [customUrl3, setCustomUrl3] = useState('');

  const [useUploads, setUseUploads] = useState(false);

  // Handle Base64 file inputs safely without blocking alarms
  const handleFileChange = (idx: number, e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      if (file.size > 2 * 1024 * 1024) {
        setError("File size should not exceed 2MB.");
        return;
      }
      const reader = new FileReader();
      reader.onloadend = () => {
        const base64String = reader.result as string;
        const updatedImages = [...images];
        updatedImages[idx] = base64String;
        setImages(updatedImages);
      };
      reader.readAsDataURL(file);
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setError('System Name is required.');
      return;
    }
    if (!description.trim()) {
      setError('A descriptive summary is required.');
      return;
    }

    // Accumulate final images list
    const finalImages: string[] = [];
    if (useUploads) {
      const url1 = customUrl1.trim() || 'breakout_pattern';
      const url2 = customUrl2.trim() || 'reversal_pattern';
      const url3 = customUrl3.trim() || 'trend_pullback_pattern';
      finalImages.push(url1, url2, url3);
    } else {
      finalImages.push(...images);
    }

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
      notes: notes.trim() || 'Double-click to insert guidelines or setup criteria here...',
      images: finalImages,
      backtests: starterTrades,
      createdAt: new Date().toISOString()
    };

    onSave(newSystem);
  };

  return (
    <div className="fixed inset-0 bg-zinc-950/80 backdrop-blur-md flex items-center justify-center p-4 z-50 overflow-y-auto animate-in fade-in duration-200">
      <div className="bg-zinc-900 border border-zinc-800 rounded-2xl w-full max-w-2xl overflow-hidden shadow-2xl my-8">
        <div className="bg-zinc-950 px-6 py-4 border-b border-zinc-800 flex justify-between items-center">
          <div className="flex items-center gap-2 text-emerald-400">
            <Sparkles className="w-5 h-5 animate-pulse" />
            <h3 className="text-zinc-100 font-bold font-sans tracking-tight">Create Trading System Definition</h3>
          </div>
          <button 
            onClick={onClose}
            className="text-zinc-400 hover:text-zinc-200 transition-colors cursor-pointer"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 space-y-4 max-h-[80vh] overflow-y-auto">
          {error && (
            <div className="flex items-center gap-2 p-3 rounded-lg border border-rose-955 bg-rose-500/10 text-rose-300 text-xs font-mono animate-in shake duration-150">
              <AlertCircle className="w-4 h-4 flex-shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {/* System Name */}
          <div>
            <label className="block text-zinc-300 text-xs font-mono font-medium mb-1.5 uppercase tracking-wider">System Name</label>
            <input
              type="text"
              value={name}
              onChange={(e) => {
                setName(e.target.value);
                setError('');
              }}
              placeholder="e.g. H1 Wyckoff Consolidation Break"
              className="w-full bg-zinc-950 border border-zinc-800 focus:border-zinc-500 hover:border-zinc-700 text-zinc-100 text-sm rounded-lg px-4 py-2.5 focus:outline-none transition-colors"
            />
          </div>

          {/* System Description */}
          <div>
            <label className="block text-zinc-300 text-xs font-mono font-medium mb-1.5 uppercase tracking-wider">System Setup Description</label>
            <textarea
              rows={3}
              value={description}
              onChange={(e) => {
                setDescription(e.target.value);
                setError('');
              }}
              placeholder="Describe the logic, indicators, timeframe, and target market structure for this system..."
              className="w-full bg-zinc-955 border border-zinc-800 focus:border-zinc-500 hover:border-zinc-700 text-zinc-100 text-sm rounded-lg px-4 py-2.5 focus:outline-none transition-colors"
            />
          </div>

          {/* System Rules/Checklist */}
          <div>
            <label className="block text-zinc-300 text-xs font-mono font-medium mb-1.5 uppercase tracking-wider">Rule Checklist & Notes</label>
            <textarea
              rows={3}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Add key guidelines or rules e.g. 
- Minimum Risk-to-Reward Ratio: 1:2
- Stop Loss placed below previous Candlestick range Low...
- Avoid taking trades 30 minutes before high-impact news..."
              className="w-full bg-zinc-955 border border-zinc-800 focus:border-zinc-500 hover:border-zinc-705 text-zinc-100 text-sm rounded-lg px-4 py-2.5 focus:outline-none transition-colors"
            />
          </div>

          {/* Demonstration Images (Exactly 3 required) */}
          <div className="border border-zinc-800 bg-zinc-950/40 rounded-xl p-4">
            <div className="flex justify-between items-center mb-3">
              <div>
                <label className="text-zinc-300 text-xs font-mono font-semibold uppercase tracking-wider">Demonstration Images (3 Photos Required)</label>
                <p className="text-[11px] text-zinc-500 mt-0.5">Showcase breakouts, invalidation zones, or structural patterns.</p>
              </div>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setUseUploads(false)}
                  className={`px-3 py-1 rounded text-[10px] font-mono transition-all border cursor-pointer ${
                    !useUploads 
                      ? 'bg-zinc-100 text-zinc-950 border-zinc-300 font-bold' 
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:bg-zinc-800'
                  }`}
                >
                  Interactive Presets
                </button>
                <button
                  type="button"
                  onClick={() => setUseUploads(true)}
                  className={`px-3 py-1 rounded text-[10px] font-mono transition-all border cursor-pointer ${
                    useUploads 
                      ? 'bg-zinc-100 text-zinc-950 border-zinc-300 font-bold' 
                      : 'bg-zinc-900 text-zinc-400 border-zinc-800 hover:bg-zinc-800'
                  }`}
                >
                  Files or Custom URLs
                </button>
              </div>
            </div>

            {!useUploads ? (
              <div className="bg-zinc-905 border border-zinc-800 rounded-lg p-3 text-center">
                <p className="text-emerald-400 text-xs font-sans leading-relaxed">
                  🚀 <strong>Premium Built-In Presets Enabled:</strong>
                </p>
                <p className="text-[11px] text-zinc-400 mt-1 leading-relaxed">
                  We have pre-compiled 3 gorgeous vector schematics for you: **Breakout Pattern**, **Double Bottom Reversal**, and **Exponential Trend Pullback**. These load instantly and render candles perfectly!
                </p>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                  {/* Photo 1 */}
                  <div className="bg-zinc-900/40 p-2.5 rounded-lg border border-zinc-800">
                    <label className="block text-[10px] font-mono text-zinc-400 mb-1 font-bold">Image 1 (Breakout)</label>
                    <input
                      type="text"
                      value={customUrl1}
                      onChange={(e) => setCustomUrl1(e.target.value)}
                      placeholder="Paste Image URL..."
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none mb-1.5 focus:border-zinc-500"
                    />
                    <div className="relative">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">OR File Upload:</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileChange(0, e)}
                        className="text-[10px] text-zinc-400 block w-full mt-1 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[9px] file:font-semibold file:bg-zinc-800 file:text-zinc-200 hover:file:bg-zinc-700 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Photo 2 */}
                  <div className="bg-zinc-900/40 p-2.5 rounded-lg border border-zinc-800">
                    <label className="block text-[10px] font-mono text-zinc-400 mb-1 font-bold">Image 2 (Reversal)</label>
                    <input
                      type="text"
                      value={customUrl2}
                      onChange={(e) => setCustomUrl2(e.target.value)}
                      placeholder="Paste Image URL..."
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-200 text-xs rounded p-2 focus:outline-none mb-1.5 focus:border-zinc-500"
                    />
                    <div className="relative">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">OR File Upload:</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileChange(1, e)}
                        className="text-[10px] text-zinc-400 block w-full mt-1 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[9px] file:font-semibold file:bg-zinc-800 file:text-zinc-200 hover:file:bg-zinc-700 cursor-pointer"
                      />
                    </div>
                  </div>

                  {/* Photo 3 */}
                  <div className="bg-zinc-900/40 p-2.5 rounded-lg border border-zinc-800">
                    <label className="block text-[10px] font-mono text-zinc-400 mb-1 font-bold">Image 3 (Pullback)</label>
                    <input
                      type="text"
                      value={customUrl3}
                      onChange={(e) => setCustomUrl3(e.target.value)}
                      placeholder="Paste Image URL..."
                      className="w-full bg-zinc-950 border border-zinc-800 text-zinc-205 text-xs rounded p-2 focus:outline-none mb-1.5 focus:border-zinc-500"
                    />
                    <div className="relative">
                      <span className="text-[9px] font-mono text-zinc-500 uppercase block mb-1">OR File Upload:</span>
                      <input
                        type="file"
                        accept="image/*"
                        onChange={(e) => handleFileChange(2, e)}
                        className="text-[10px] text-zinc-400 block w-full mt-1 file:mr-2 file:py-1 file:px-2 file:rounded file:border-0 file:text-[9px] file:font-semibold file:bg-zinc-800 file:text-zinc-200 hover:file:bg-zinc-700 cursor-pointer"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Action buttons */}
          <div className="flex justify-end gap-3 pt-4 border-t border-zinc-800">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 border border-zinc-800 hover:bg-zinc-950 rounded-xl text-xs text-zinc-350 hover:text-zinc-100 transition-colors cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-5 py-2 bg-zinc-100 hover:bg-zinc-200 rounded-xl text-xs font-mono text-zinc-950 font-bold transition-all cursor-pointer shadow-md"
            >
              Save Trading System
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
