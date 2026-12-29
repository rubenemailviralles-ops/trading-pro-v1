import { useState, useEffect } from 'react';
import { saveSetting, useSettingsChanged } from '../storage';

const DEFAULT_TAGS = ['News', 'Breakout', 'Momentum'];
const STORAGE_KEY = 'predefined_custom_tags';
const SYNC_EVENT = 'quick-tags-updated';

export function getQuickTags(): string[] {
  try {
    const saved = localStorage.getItem(STORAGE_KEY);
    if (saved) {
      const parsed = JSON.parse(saved);
      if (Array.isArray(parsed) && parsed.length > 0) {
        return parsed;
      }
    }
  } catch (e) {
    console.error('Error reading quick tags', e);
  }
  return DEFAULT_TAGS;
}

export function saveQuickTags(tags: string[]): void {
  try {
    // Unique, trimmed, and non-empty elements
    const cleaned = Array.from(new Set(tags.map(t => t.trim()).filter(t => t.length > 0)));
    saveSetting(STORAGE_KEY, JSON.stringify(cleaned));
    window.dispatchEvent(new Event(SYNC_EVENT));
  } catch (e) {
    console.error('Error saving quick tags', e);
  }
}

export function useQuickTags() {
  const [quickTags, setQuickTags] = useState<string[]>(() => getQuickTags());

  useSettingsChanged([STORAGE_KEY], () => setQuickTags(getQuickTags()));

  useEffect(() => {
    const handleSync = () => {
      setQuickTags(getQuickTags());
    };

    window.addEventListener(SYNC_EVENT, handleSync);
    return () => {
      window.removeEventListener(SYNC_EVENT, handleSync);
    };
  }, []);

  const addQuickTag = (tag: string) => {
    const trimmed = tag.trim();
    if (!trimmed) return;
    const current = getQuickTags();
    if (!current.includes(trimmed)) {
      const updated = [...current, trimmed];
      saveQuickTags(updated);
    }
  };

  const removeQuickTag = (tagToRemove: string) => {
    const updated = getQuickTags().filter(t => t !== tagToRemove);
    saveQuickTags(updated);
  };

  const resetToDefault = () => {
    saveQuickTags(DEFAULT_TAGS);
  };

  return {
    quickTags,
    addQuickTag,
    removeQuickTag,
    resetToDefault
  };
}
