import {useCallback, useEffect, useState} from 'react';

/** Products this browser looked at, newest first (for "Recently viewed" and "Picked for you") */
const KEY = 'furnipro.recentlyViewed';
const MAX = 12;
const EVENT = 'furnipro:recent';

export const readRecent = (): string[] => {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) || '[]');
    return Array.isArray(v)
      ? v.filter((x) => typeof x === 'string').slice(0, MAX)
      : [];
  } catch {
    return [];
  }
};

export const rememberViewed = (id: string) => {
  try {
    const next = [id, ...readRecent().filter((x) => x !== id)].slice(0, MAX);
    localStorage.setItem(KEY, JSON.stringify(next));
    window.dispatchEvent(new Event(EVENT));
  } catch {
    // storage blocked: nothing is remembered
  }
};

export const clearRecent = () => {
  try {
    localStorage.removeItem(KEY);
    window.dispatchEvent(new Event(EVENT));
  } catch {
    /* ignore */
  }
};

/** The remembered ids, kept in step across tabs and pages */
export const useRecentIds = () => {
  const [ids, setIds] = useState<string[]>(readRecent);
  const sync = useCallback(() => setIds(readRecent()), []);
  useEffect(() => {
    window.addEventListener(EVENT, sync);
    window.addEventListener('storage', sync);
    return () => {
      window.removeEventListener(EVENT, sync);
      window.removeEventListener('storage', sync);
    };
  }, [sync]);
  return ids;
};
