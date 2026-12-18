import type { FieldErrors } from 'react-hook-form';
import type { CreditListName, MovieFormValues } from './schema';

/**
 * Element ids in the movie form. They are fixed (not generated) so the error summary can link
 * to each field, and only one movie form is ever on the page.
 */
export const fieldId = (name: keyof MovieFormValues) => `movie-${name}`;

export const creditButtonId = (
  list: CreditListName,
  index: number,
  action: 'up' | 'down' | 'remove',
) => `movie-${list}-${index}-${action}`;

export const addCreditButtonId = (list: CreditListName) => `movie-${list}-add`;

/**
 * The first error message anywhere inside a react-hook-form error tree. Server errors can land
 * deeper than the form shows them (`genreSlugs.1`, `directors.2.id`), so fields read their
 * message through this rather than `error.message` alone.
 */
export function firstErrorMessage(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { message } = error as { message?: unknown };
  if (typeof message === 'string' && message) return message;
  for (const [key, value] of Object.entries(error)) {
    // `ref` is the field's DOM element and `types` repeats the messages.
    if (key === 'ref' || key === 'types') continue;
    const nested = firstErrorMessage(value);
    if (nested) return nested;
  }
  return undefined;
}

/** A list's own error ("Add at least one director"), apart from the errors of its rows. */
export function listErrorMessage(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  const { message, root } = error as { message?: unknown; root?: { message?: unknown } };
  if (typeof message === 'string' && message) return message;
  return typeof root?.message === 'string' && root.message ? root.message : undefined;
}

/** The error of row `index` in a list, e.g. from the server's `directors.2.name`. */
export function rowErrorMessage(error: unknown, index: number): string | undefined {
  if (typeof error !== 'object' || error === null) return undefined;
  return firstErrorMessage((error as Record<string, unknown>)[String(index)]);
}

export interface ErrorSummaryItem {
  /** Id of the element the link moves focus to. */
  targetId: string;
  message: string;
}

/** Fields in the order the form shows them, so the summary reads top to bottom. */
const FIELD_ORDER = [
  'title',
  'originalTitle',
  'year',
  'runtimeMinutes',
  'overview',
  'genreSlugs',
  'directors',
  'cast',
  'language',
  'country',
  'posterUrl',
] as const satisfies readonly (keyof MovieFormValues)[];

const ROW_LABELS: Record<CreditListName, string> = { directors: 'Director', cast: 'Cast member' };

/** Every error on the form as one line each, linked to the field (or list row) it belongs to. */
export function collectErrorSummary(
  errors: FieldErrors<MovieFormValues>,
  values: MovieFormValues,
): ErrorSummaryItem[] {
  const items: ErrorSummaryItem[] = [];
  for (const name of FIELD_ORDER) {
    const error = errors[name];
    if (!error) continue;
    if (name !== 'directors' && name !== 'cast') {
      const message = firstErrorMessage(error);
      if (message) items.push({ targetId: fieldId(name), message });
      continue;
    }
    const listMessage = listErrorMessage(error);
    if (listMessage) items.push({ targetId: fieldId(name), message: listMessage });
    values[name].forEach((credit, index) => {
      const message = rowErrorMessage(error, index);
      if (!message) return;
      items.push({
        targetId: creditButtonId(name, index, 'remove'),
        message: `${ROW_LABELS[name]} ${index + 1} (${credit.name}): ${message}`,
      });
    });
  }
  return items;
}
