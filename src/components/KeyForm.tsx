import React, { useState } from 'react';
import { ExternalLink } from 'lucide-react';
import { setApiKey } from '../reviewStore';

/** Takes the user's own Anthropic key, checks it and keeps it on this device. */
export const KeyForm: React.FC<{ about: string; onSaved: (key: string) => void }> = ({ about, onSaved }) => {
  const [draft, setDraft] = useState('');
  const [isChecking, setIsChecking] = useState(false);
  const [error, setError] = useState('');

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const key = draft.trim();
    if (!key) return;
    setIsChecking(true);
    setError('');
    try {
      const { checkKey } = await import('../reviewWriter');
      await checkKey(key);
      setApiKey(key);
      onSaved(key);
    } catch (err) {
      setError((err as Error).message);
      setIsChecking(false);
    }
  };

  return (
    <form onSubmit={save} className="space-y-3">
      <p className="text-[13px] leading-relaxed text-zinc-300">
        {about}
      </p>
      <a href="https://platform.claude.com/settings/keys" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1.5 text-xs text-zinc-200 underline underline-offset-4">
        Create a key in the Claude Console <ExternalLink className="w-3 h-3" />
      </a>
      <div className="flex gap-2">
        <input
          type="password"
          value={draft}
          onChange={e => setDraft(e.target.value)}
          aria-label="Anthropic key"
          placeholder="Paste your key"
          autoComplete="off"
          className="flex-1 min-w-0 bg-zinc-950 border border-zinc-800 rounded-lg text-xs px-3 py-2 text-zinc-200"
        />
        <button type="submit" disabled={isChecking || !draft.trim()} className="sidebar-primary px-4 rounded-lg text-xs font-semibold cursor-pointer disabled:opacity-50 disabled:cursor-default">
          {isChecking ? 'Checking' : 'Save'}
        </button>
      </div>
      {error && <p role="alert" className="text-xs text-rose-400">{error}</p>}
      <p className="text-xs text-zinc-500">The key stays on this device and is left out of backups. Checking it is free.</p>
    </form>
  );
};
