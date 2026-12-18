import { TriangleExclamationPoint } from 'lucide-react';
import { useEffect, useId, useRef, type MouseEvent } from 'react';
import type { ErrorSummaryItem } from '../form-errors';

interface ErrorSummaryProps {
  items: ErrorSummaryItem[];
  /** A problem that belongs to no field, e.g. "Could not reach the server". */
  formMessage: string | null;
  /** Increase it after a failed submit: the summary then takes focus, so it is read first. */
  focusRequest: number;
}

/**
 * The list of problems above the form after a failed submit, each a link to its field (the
 * GOV.UK error summary pattern). Focusing it makes screen readers read the heading and the
 * list; following a link moves focus to the field, whose own message is linked to it with
 * aria-describedby.
 */
export function ErrorSummary({ items, formMessage, focusRequest }: ErrorSummaryProps) {
  const headingId = useId();
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (focusRequest > 0) ref.current?.focus();
  }, [focusRequest]);

  if (items.length === 0 && !formMessage) return null;

  function focusField(event: MouseEvent<HTMLAnchorElement>, targetId: string) {
    // Move focus ourselves: following "#id" would also change the URL's hash.
    event.preventDefault();
    const target = document.getElementById(targetId);
    target?.focus();
    target?.scrollIntoView({ block: 'center' });
  }

  return (
    <div
      ref={ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      className="grid gap-2 rounded-lg border-2 border-destructive bg-card p-4 focus-visible:outline-offset-4"
    >
      <h2 id={headingId} className="flex items-center gap-2 font-display text-xl font-semibold">
        <TriangleExclamationPoint className="size-5 text-destructive" aria-hidden />
        There is a problem
      </h2>
      {formMessage && <p>{formMessage}</p>}
      {items.length > 0 && (
        <ul className="grid gap-1.5">
          {items.map((item) => (
            <li key={`${item.targetId}:${item.message}`}>
              <a
                href={`#${item.targetId}`}
                onClick={(event) => focusField(event, item.targetId)}
                className="font-medium text-destructive underline underline-offset-4"
              >
                {item.message}
              </a>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
