/**
 * Step / section navigator shown above an opened children's book. Before payment it shows the
 * creation steps (text, hero, payment, drawing, finished); on a finished book it lists the book's
 * sections. Every reachable item is a button, including on the last step; nothing is reset by
 * clicking. The page decides what each click does (pages/dashboard/tools/childrens-book.tsx).
 */
import { CheckCircle2 } from 'lucide-react';

export type BookStepState = 'done' | 'current' | 'todo';

export interface BookStepItem {
  key: string;
  label: string;
  state: BookStepState;
  // Missing = not reachable yet (a future step).
  onClick?: () => void;
}

export default function BookStepNav({ items, label }: { items: BookStepItem[]; label: string }) {
  return (
    <nav aria-label={label} className="mb-5">
      <ol className="grid gap-2" style={{ gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))` }}>
        {items.map((item, i) => (
          <li key={item.key}>
            <button
              type="button"
              disabled={!item.onClick}
              onClick={item.onClick}
              aria-current={item.state === 'current' ? 'step' : undefined}
              aria-label={item.label}
              title={item.label}
              className="w-full min-h-[44px] text-left disabled:cursor-not-allowed group"
              data-testid={`book-step-${item.key}`}
            >
              <span className={`block h-1.5 rounded-full mb-2 ${item.state === 'todo' ? 'bg-cdc-border' : 'bg-gradient-to-r from-cyan-500 to-purple-600'}`} />
              <span className={`flex items-center gap-1.5 text-xs font-bold ${item.state === 'current' ? 'text-purple-700' : item.state === 'done' ? 'text-cdc-ink' : 'text-cdc-muted'} ${item.onClick ? 'group-hover:text-purple-700' : ''}`}>
                <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-[11px] ${item.state === 'done' ? 'bg-emerald-500 text-white' : item.state === 'current' ? 'bg-purple-600 text-white' : 'bg-cdc-border text-cdc-muted'}`}>
                  {item.state === 'done' ? <CheckCircle2 className="w-3.5 h-3.5" /> : i + 1}
                </span>
                <span className="hidden sm:inline truncate">{item.label}</span>
              </span>
            </button>
          </li>
        ))}
      </ol>
    </nav>
  );
}
