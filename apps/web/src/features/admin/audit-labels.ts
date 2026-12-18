/**
 * Readable names for what the audit log stores. Actions are `<entity>.<verb>` as written by the
 * API's AuditService; an action or field not listed here is shown as it is stored.
 */

export const ACTION_LABELS: Record<string, string> = {
  'movie.create': 'Film added',
  'movie.update': 'Film edited',
  'movie.delete': 'Film deleted',
  'movie.restore': 'Film restored',
  'review.hide': 'Review hidden',
  'review.show': 'Review shown again',
  'review.delete': 'Review deleted',
  'user.role_change': 'Role changed',
  'user.disable': 'Account disabled',
  'user.enable': 'Account enabled',
  'user.sessions_revoke': 'Signed out everywhere',
  'demo.reset': 'Demo data reset',
};

export const ENTITY_LABELS: Record<string, string> = {
  movie: 'Film',
  review: 'Review',
  user: 'User',
  demo: 'Demo data',
};

export function actionLabel(action: string): string {
  return ACTION_LABELS[action] ?? action;
}

export function entityLabel(entityType: string): string {
  return ENTITY_LABELS[entityType] ?? entityType;
}

const FIELD_LABELS: Record<string, string> = {
  posterUrl: 'Poster URL',
  genreSlugs: 'Genres',
  runtimeMinutes: 'Runtime (minutes)',
  disabledAt: 'Disabled',
  deletedAt: 'Deleted',
};

/** "originalTitle" -> "Original title". */
export function fieldLabel(field: string): string {
  const known = FIELD_LABELS[field];
  if (known) return known;
  const words = field.replace(/([a-z0-9])([A-Z])/g, '$1 $2').toLowerCase();
  return words.charAt(0).toUpperCase() + words.slice(1);
}
