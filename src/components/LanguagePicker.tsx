import React, { useState } from 'react';
import { Check, Search } from 'lucide-react';
import { LANGUAGE_SETTING, LANGUAGES, showLanguage, useLanguage } from '../i18n';
import { saveSetting } from '../storage';

const choose = async (code: string) => {
  const isShown = await showLanguage(code);
  if (isShown) saveSetting(LANGUAGE_SETTING, code);
  return isShown;
};

/** The short form, for the first page that a new user sees. */
export const LanguageSelect: React.FC = () => (
  <select aria-label="Language" value={useLanguage()} onChange={e => choose(e.target.value)} className="max-w-44 bg-transparent cursor-pointer outline-none">
    {LANGUAGES.map(({ code, nativeName }) => <option key={code} value={code} lang={code} translate="no" className="bg-zinc-900">{nativeName}</option>)}
  </select>
);

/** Choosing a language draws the whole app again, so it shows in every part at once. */
export const LanguagePicker: React.FC = () => {
  const language = useLanguage();
  const [search, setSearch] = useState('');
  const [failed, setFailed] = useState(false);
  const query = search.trim().toLowerCase();
  const shown = LANGUAGES.filter(l => [l.name, l.nativeName, l.code].some(text => text.toLowerCase().includes(query)));
  return (
    <div className="space-y-2.5 border-t border-zinc-800/60 pt-5" role="group" aria-label="Language">
      <p className="text-[11px] font-mono text-zinc-400 uppercase tracking-widest">Language</p>
      <div className="relative">
        <Search className="absolute start-3 top-3 w-4 h-4 text-zinc-500" />
        <input
          type="search" value={search} onChange={e => setSearch(e.target.value)} aria-label="Search languages" placeholder="Search languages"
          className="w-full ps-9 pe-4 py-2.5 bg-zinc-950 border border-zinc-800 rounded-xl text-sm text-zinc-200 focus:outline-none focus:border-zinc-700"
        />
      </div>
      {failed && <p role="alert" className="text-xs text-rose-400">This language could not be loaded. Check your internet connection and try again.</p>}
      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 border border-zinc-850 bg-zinc-950/50 rounded-xl p-2 max-h-64 overflow-y-auto">
        {shown.length === 0 && <p className="sm:col-span-2 py-4 text-center text-zinc-500 text-xs">No matching languages found</p>}
        {shown.map(({ code, name, nativeName }) => (
          <button
            key={code} type="button" lang={code} aria-pressed={code === language} onClick={async () => setFailed(code !== language && !(await choose(code)))}
            className={`flex items-center justify-between gap-2 min-h-11 px-3 py-1.5 rounded-lg text-start cursor-pointer ${code === language ? 'bg-zinc-800' : 'hover:bg-zinc-800/40'}`}
          >
            <span className="min-w-0">
              <span translate="no" className="block truncate text-sm font-semibold text-zinc-200">{nativeName}</span>
              <span translate="no" className="block truncate text-xs text-zinc-500">{name}</span>
            </span>
            {code === language && <Check className="w-4 h-4 shrink-0 text-emerald-400" />}
          </button>
        ))}
      </div>
      <p className="text-xs text-zinc-500">These translations were made by a computer, so some words may read oddly. What you write yourself stays as it is.</p>
    </div>
  );
};
