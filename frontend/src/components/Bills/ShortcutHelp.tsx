import {Overlay} from '@/components/ui';
import {keysOf, Shortcut} from '@/hooks/useShortcuts';
import {Keyboard, X} from 'lucide-react';

interface Props {
  open: boolean;
  onClose: () => void;
  title?: string;
  shortcuts: Shortcut[];
}

/** The list of keyboard shortcuts of a screen (opened with ?) */
export default function ShortcutHelp({
  open,
  onClose,
  title = 'Keyboard shortcuts',
  shortcuts,
}: Props) {
  const shown = shortcuts.filter((s) => !s.hidden);
  return (
    <Overlay open={open} onClose={onClose} label={title}>
      <div className="w-full max-w-md overflow-hidden rounded-xl border border-ivory-300 bg-white shadow-2xl">
        <div className="flex items-center justify-between border-b border-ivory-200 bg-ivory-50 px-5 py-3">
          <h3 className="flex items-center gap-2 font-serif text-lg font-bold text-espresso">
            <Keyboard size={18} className="text-burgundy" /> {title}
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded p-1 text-outline hover:bg-ivory-200 hover:text-espresso"
          >
            <X size={18} />
          </button>
        </div>
        <ul className="max-h-[70vh] divide-y divide-ivory-100 overflow-y-auto px-5 py-2">
          {shown.map((s) => (
            <li
              key={`${keysOf(s)}-${s.label}`}
              className="flex items-center justify-between gap-4 py-2 text-sm"
            >
              <span className="text-espresso">{s.label}</span>
              <kbd className="font-mono whitespace-nowrap rounded border border-ivory-300 bg-ivory-50 px-2 py-0.5 text-xs font-semibold text-on-surface-variant">
                {keysOf(s)}
              </kbd>
            </li>
          ))}
        </ul>
        <p className="border-t border-ivory-200 bg-ivory-50 px-5 py-2 text-xs text-outline">
          Letter keys work when you are not typing in a box. F-keys and Ctrl
          keys work anywhere.
        </p>
      </div>
    </Overlay>
  );
}
