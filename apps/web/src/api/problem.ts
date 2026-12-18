import type { FieldPath, FieldValues, UseFormReturn } from 'react-hook-form';
import { isApiError } from '@/api/error';

/** A user-facing sentence for any error a request can end with, for toasts and alerts. */
export function describeApiError(error: unknown): string {
  if (!isApiError(error)) return 'Something went wrong. Please try again.';

  const detail = error.problem?.detail;
  switch (error.status) {
    case 0:
      return 'Could not reach the server. Check your connection and try again.';
    case 400:
      return detail ?? 'Some of the information is not valid.';
    case 401:
      return 'Your session has ended. Sign in again to continue.';
    case 403:
      return detail ?? 'You do not have permission to do that.';
    case 404:
      return detail ?? 'This item does not exist any more.';
    case 409:
      return detail ?? 'This clashes with something that already exists.';
    case 429:
      return error.retryAfterSeconds
        ? `Too many requests. Try again in ${formatWait(error.retryAfterSeconds)}.`
        : 'Too many requests. Wait a moment and try again.';
    default:
      if (error.status >= 500) {
        const reference = error.requestId ? ` (reference ${error.requestId.slice(0, 8)})` : '';
        return `Something went wrong on the server${reference}. Try again in a moment.`;
      }
      return detail ?? error.message;
  }
}

function formatWait(seconds: number): string {
  if (seconds < 60) return seconds === 1 ? '1 second' : `${seconds} seconds`;
  const minutes = Math.ceil(seconds / 60);
  return minutes === 1 ? '1 minute' : `${minutes} minutes`;
}

/** Server messages start lower-case ("title should not be empty"); fields show a sentence. */
function asSentence(message: string): string {
  return message.charAt(0).toUpperCase() + message.slice(1);
}

/**
 * The first message for each failed field, in the order the server listed them. The server sends
 * one entry per failed rule, so a field can appear more than once.
 */
export function firstErrorPerField(error: unknown): Map<string, string> {
  const byPath = new Map<string, string>();
  if (!isApiError(error)) return byPath;
  for (const { path, message } of error.fieldErrors) {
    if (!byPath.has(path)) byPath.set(path, asSentence(message));
  }
  return byPath;
}

export interface MapServerErrorsOptions<TValues extends FieldValues> {
  /**
   * Server field name to form field name, for fields named differently, e.g.
   * `{ genreSlugs: 'genres' }`. Nested paths are renamed by their prefix: with
   * `{ directors: 'crew.directors' }`, `directors.0.name` becomes `crew.directors.0.name`.
   */
  rename?: Partial<Record<string, FieldPath<TValues>>>;
  /**
   * Form fields that can display an error. Defaults to the top-level keys of the form's values,
   * so give every field a default value or list them here.
   */
  fields?: readonly string[];
}

export interface ServerErrorsResult {
  /** How many fields received an error (the first of them also receives focus). */
  fieldCount: number;
  /**
   * What to show above the form, or null: messages for fields the form does not have, or the
   * general description when the error carried no field errors at all.
   */
  formMessage: string | null;
}

/**
 * Shows a failed request's validation errors on a react-hook-form form:
 *
 *   onError: (error) => {
 *     const { formMessage } = mapServerErrors(error, form);
 *     setFormMessage(formMessage);
 *   },
 *
 * Every error type works: field errors go onto the fields, anything else (a 403, a network
 * failure) comes back as `formMessage`.
 */
export function mapServerErrors<TValues extends FieldValues>(
  error: unknown,
  form: Pick<UseFormReturn<TValues>, 'setError' | 'getValues'>,
  options: MapServerErrorsOptions<TValues> = {},
): ServerErrorsResult {
  const errors = firstErrorPerField(error);
  if (errors.size === 0) return { fieldCount: 0, formMessage: describeApiError(error) };

  const fields = new Set(options.fields ?? Object.keys(form.getValues() ?? {}));
  const unmatched: string[] = [];
  let fieldCount = 0;

  for (const [serverPath, message] of errors) {
    const path = renamePath(serverPath, options.rename);
    const top = path.split('.')[0] ?? path;
    if (!fields.has(top) && !fields.has(path)) {
      unmatched.push(message);
      continue;
    }
    form.setError(
      path as FieldPath<TValues>,
      { type: 'server', message },
      { shouldFocus: fieldCount === 0 },
    );
    fieldCount += 1;
  }

  return { fieldCount, formMessage: unmatched.length > 0 ? unmatched.join(' ') : null };
}

function renamePath(path: string, rename: Partial<Record<string, string>> | undefined): string {
  if (!rename) return path;
  const exact = rename[path];
  if (exact) return exact;
  for (const [from, to] of Object.entries(rename)) {
    if (to && path.startsWith(`${from}.`)) return `${to}${path.slice(from.length)}`;
  }
  return path;
}
