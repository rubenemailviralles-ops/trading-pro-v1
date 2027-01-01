import { useSyncExternalStore } from 'react';
import { fileOf, LANGUAGES, RIGHT_TO_LEFT } from './languages';
import { setDictionary } from './translate';

export { LANGUAGES } from './languages';
export { tr } from './translate';

export const LANGUAGE_SETTING = 'setting_lang';
const files = import.meta.glob<string[]>('./langs/*.json', { import: 'default' });

let current = 'en';
const listeners = new Set<() => void>();

export const readLanguage = () => {
  let saved: string | null = null;
  try { saved = localStorage.getItem(LANGUAGE_SETTING); } catch { /* the app explains blocked storage itself */ }
  return LANGUAGES.some(l => l.code === saved) ? saved! : 'en';
};

/** Shows the whole app in another language. Returns false when its texts could not be loaded, and then nothing changes. */
export const showLanguage = async (code: string): Promise<boolean> => {
  const load = files[`./langs/${fileOf(code)}.json`];
  if (code !== 'en' && !load) return false;
  try {
    if (code === 'en') setDictionary(null);
    else {
      const [texts, translations] = await Promise.all([import('./texts.json'), load()]);
      setDictionary(texts.default, translations, code, RIGHT_TO_LEFT.has(code));
    }
  } catch (error) {
    console.error('Could not load the language', error);
    return false;
  }
  current = code;
  document.documentElement.lang = code;
  document.documentElement.dir = RIGHT_TO_LEFT.has(code) ? 'rtl' : 'ltr';
  listeners.forEach(notify => notify());
  return true;
};

export const useLanguage = () => useSyncExternalStore(notify => { listeners.add(notify); return () => { listeners.delete(notify); }; }, () => current);

/** For dates and times. English keeps the form that the code asks for. Digits and years are the same everywhere, like the prices. */
export const localeOr = (english: string) => (current === 'en' ? english : `${current}-u-ca-gregory-nu-latn`);
