import { TriangleExclamationPoint } from 'lucide-react';
import { useEffect, useId, useRef } from 'react';
import {
  get,
  type FieldError,
  type FieldErrors,
  type FieldValues,
  type Path,
  type UseFormReturn,
} from 'react-hook-form';

export interface SummaryError<TValues extends FieldValues> {
  name: Path<TValues>;
  message: string;
}

/** The form's field errors in the order the fields appear, for the summary. */
export function errorsInOrder<TValues extends FieldValues>(
  errors: FieldErrors<TValues>,
  order: readonly Path<TValues>[],
): SummaryError<TValues>[] {
  return order.flatMap((name) => {
    const message = (get(errors, name) as FieldError | undefined)?.message;
    return message ? [{ name, message }] : [];
  });
}

interface ErrorSummaryProps<TValues extends FieldValues> {
  form: Pick<UseFormReturn<TValues>, 'setFocus'>;
  errors: SummaryError<TValues>[];
  /** Increase it to move focus to the summary, e.g. after a submit that failed. */
  focusRequest: number;
}

/**
 * Lists every field error above the form and takes focus after a failed submit, so keyboard and
 * screen-reader users learn at once what to fix. Each entry moves focus to its field. Renders
 * nothing when there are no errors.
 */
export function ErrorSummary<TValues extends FieldValues>({
  form,
  errors,
  focusRequest,
}: ErrorSummaryProps<TValues>) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const hasErrors = errors.length > 0;

  useEffect(() => {
    if (focusRequest > 0 && hasErrors) ref.current?.focus();
  }, [focusRequest, hasErrors]);

  if (!hasErrors) return null;

  return (
    <div
      ref={ref}
      tabIndex={-1}
      role="group"
      aria-labelledby={titleId}
      className="grid gap-2 rounded-lg border border-l-4 border-border border-l-destructive bg-card px-4 py-3 text-sm focus:outline-2 focus:outline-offset-2 focus:outline-ring"
    >
      {/* Not a heading: the summary sits at different depths of the page outline. */}
      <p id={titleId} className="flex items-center gap-2 font-semibold">
        <TriangleExclamationPoint className="size-4 text-destructive" aria-hidden />
        {errors.length === 1 ? 'There is a problem' : `There are ${errors.length} problems`}
      </p>
      <ul className="grid gap-1">
        {errors.map((error) => (
          <li key={error.name}>
            <button
              type="button"
              className="text-left text-destructive underline underline-offset-4 hover:no-underline"
              onClick={() => form.setFocus(error.name)}
            >
              {error.message}
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
