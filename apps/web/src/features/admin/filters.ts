import { ROLES, type Role } from '@/lib/roles';

/**
 * The admin lists keep their filters in the URL, under the API's own parameter names. Values
 * the API would refuse with a 400 are dropped when read, so a hand-edited link still loads.
 */

/** AdminUserQueryDto.q: trimmed, then 1 to 100 characters. */
export const MAX_USER_SEARCH_LENGTH = 100;

export interface UserFilters {
  q?: string;
  role?: Role;
}

function isRole(value: string | null): value is Role {
  return ROLES.some((role) => role === value);
}

export function readUserFilters(params: URLSearchParams): UserFilters {
  const q = params.get('q')?.trim().slice(0, MAX_USER_SEARCH_LENGTH);
  const role = params.get('role');
  return {
    ...(q ? { q } : {}),
    ...(isRole(role) ? { role } : {}),
  };
}

/** Always in the same order, so equal filters give equal URLs and share a cache entry. */
export function writeUserFilters(filters: UserFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.q) params.set('q', filters.q);
  if (filters.role) params.set('role', filters.role);
  return params;
}

export interface AuditFilters {
  action?: string;
  entityType?: string;
  /** User id of whoever acted. */
  actor?: number;
}

// AuditQueryDto: action 1 to 60 of [a-z_.], entityType 1 to 30 of [a-z_], actor an integer >= 1.
const ACTION_PATTERN = /^[a-z_.]{1,60}$/;
const ENTITY_TYPE_PATTERN = /^[a-z_]{1,30}$/;

/** A user id typed by hand or read from the URL; null unless it is a whole number from 1. */
export function parseActorId(value: string | null | undefined): number | null {
  const trimmed = value?.trim() ?? '';
  if (!/^\d{1,15}$/.test(trimmed)) return null;
  const id = Number(trimmed);
  return id >= 1 ? id : null;
}

export function readAuditFilters(params: URLSearchParams): AuditFilters {
  const action = params.get('action') ?? '';
  const entityType = params.get('entityType') ?? '';
  const actor = parseActorId(params.get('actor'));
  return {
    ...(ACTION_PATTERN.test(action) ? { action } : {}),
    ...(ENTITY_TYPE_PATTERN.test(entityType) ? { entityType } : {}),
    ...(actor !== null ? { actor } : {}),
  };
}

export function writeAuditFilters(filters: AuditFilters): URLSearchParams {
  const params = new URLSearchParams();
  if (filters.action) params.set('action', filters.action);
  if (filters.entityType) params.set('entityType', filters.entityType);
  if (filters.actor !== undefined) params.set('actor', String(filters.actor));
  return params;
}
