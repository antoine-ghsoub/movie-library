import { Info, Sparkles, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';

export interface CatalogNoteModel {
  /** "ai": how the AI read the request; "fallback": why plain search ran instead. */
  kind: 'ai' | 'fallback';
  message: string;
}

interface CatalogNoteProps {
  note: CatalogNoteModel | null;
  onDismiss: () => void;
}

/**
 * A short note above the grid about Ask AI. The live region around it is always rendered, so
 * screen readers read a note when it appears.
 */
export function CatalogNote({ note, onDismiss }: CatalogNoteProps) {
  const Icon = note?.kind === 'ai' ? Sparkles : Info;

  return (
    <div aria-live="polite">
      {note && (
        <div
          className={cn(
            'flex items-start gap-3 rounded-lg border p-3 pl-4 text-sm',
            note.kind === 'ai' ? 'border-primary/40 bg-highlight' : 'border-border bg-card',
          )}
        >
          <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
          <p className="flex-1 leading-relaxed">
            <span className="font-semibold">
              {note.kind === 'ai' ? 'Ask AI understood: ' : 'Ask AI could not help. '}
            </span>
            {note.message}
          </p>
          <Button
            variant="ghost"
            size="icon-sm"
            className="-my-1 -mr-1"
            aria-label="Dismiss note"
            onClick={onDismiss}
          >
            <X aria-hidden />
          </Button>
        </div>
      )}
    </div>
  );
}
