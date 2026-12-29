import React from 'react';
import { ExternalLink, KeyRound } from 'lucide-react';

export const PriceKeyField: React.FC<{ value: string; onChange: (key: string) => void }> = ({ value, onChange }) => (
  <div className="rounded-xl border border-zinc-800 bg-zinc-950/40 p-4 space-y-3">
    <label htmlFor="price-key" className="flex items-center gap-2 text-[13px] font-medium text-zinc-200"><KeyRound className="w-4 h-4 text-zinc-500" /> Your Twelve Data key</label>
    <input
      id="price-key" type="password" autoComplete="off" value={value} onChange={e => onChange(e.target.value)} placeholder="Paste the key here"
      className="w-full h-10 px-3 rounded-lg border border-zinc-800 bg-zinc-950 text-[13px] text-zinc-100"
    />
    <p className="text-xs text-zinc-500">
      Prices for this market come from Twelve Data, which is free for your own use. One key opens every market marked Key. The key is kept on this device only.{' '}
      <a href="https://twelvedata.com/pricing" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-zinc-300 underline underline-offset-2">Get a free key <ExternalLink className="w-3 h-3" /></a>
    </p>
  </div>
);
