import type { AuditDiff } from '../../db/schema.js';

/** Makes a value JSON-friendly and comparable: dates become ISO strings, undefined becomes null. */
function normalise(value: unknown): unknown {
  if (value instanceof Date) {
    return value.toISOString();
  }
  return value === undefined ? null : value;
}

/**
 * Lists the fields whose value differs between two snapshots of a record, for the audit log:
 *
 *   diffFields({ title: 'Alien', year: 1979 }, { title: 'Aliens', year: 1979 })
 *   -> { title: { from: 'Alien', to: 'Aliens' } }
 *
 * Values are compared by their JSON form, so arrays (genre slugs, director ids) compare by
 * content. Pass `fields` to restrict the comparison, for example to leave out `updatedAt`.
 * Returns an empty object when nothing changed.
 */
export function diffFields<T extends object>(
  before: T,
  after: T,
  fields?: ReadonlyArray<keyof T & string>,
): AuditDiff {
  const keys = fields ?? [
    ...new Set([...Object.keys(before), ...Object.keys(after)] as Array<keyof T & string>),
  ];
  const diff: AuditDiff = {};
  for (const key of keys) {
    const from = normalise(before[key]);
    const to = normalise(after[key]);
    if (JSON.stringify(from) !== JSON.stringify(to)) {
      diff[key] = { from, to };
    }
  }
  return diff;
}
