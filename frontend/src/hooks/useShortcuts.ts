import {useEffect, useRef} from 'react';

export interface Shortcut {
  /** KeyboardEvent.key, e.g. 'F2', 'Enter', 'p', 'Delete', '?' */
  key: string;
  ctrl?: boolean;
  alt?: boolean;
  /** What the help overlay shows, e.g. 'Ctrl + Enter' (defaults to the key) */
  keys?: string;
  label: string;
  run: (e: KeyboardEvent) => void;
  /** Also while typing in a field. Default: only F-keys and Ctrl / Alt combinations */
  inInputs?: boolean;
  /** false: listed but not active right now */
  when?: boolean;
  /** Left out of the help overlay */
  hidden?: boolean;
}

/** The focus is in a text field, select or editable area */
export const isTyping = (target: EventTarget | null) => {
  const el = target as HTMLElement | null;
  if (!el) return false;
  const tag = el.tagName;
  return (
    tag === 'INPUT' ||
    tag === 'TEXTAREA' ||
    tag === 'SELECT' ||
    el.isContentEditable
  );
};

/** The label a shortcut shows: 'Ctrl + S', 'F9', 'P' */
export const keysOf = (s: Shortcut) =>
  s.keys ??
  [
    s.ctrl && 'Ctrl',
    s.alt && 'Alt',
    s.key.length === 1 ? s.key.toUpperCase() : s.key,
  ]
    .filter(Boolean)
    .join(' + ');

/**
 * Window-wide keyboard shortcuts. The list is read on every key press, so
 * handlers always see the latest state. Off while `enabled` is false (a
 * dialog is open, for example).
 */
export default function useShortcuts(list: Shortcut[], enabled = true) {
  const ref = useRef(list);
  ref.current = list;

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat && !/^F\d+$/.test(e.key)) return;
      const typing = isTyping(e.target);
      for (const s of ref.current) {
        if (s.when === false) continue;
        if (e.key.toLowerCase() !== s.key.toLowerCase()) continue;
        if (!!s.ctrl !== (e.ctrlKey || e.metaKey)) continue;
        if (!!s.alt !== e.altKey) continue;
        const fieldSafe =
          s.inInputs ?? (/^F\d+$/.test(s.key) || !!s.ctrl || !!s.alt);
        if (typing && !fieldSafe) continue;
        e.preventDefault();
        s.run(e);
        return;
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}
