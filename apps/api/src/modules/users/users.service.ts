import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuditService } from '../../common/audit/audit.service.js';
import { diffFields } from '../../common/audit/diff-fields.js';
import type { AuthUser } from '../../common/auth/auth-user.js';
import { SessionService } from '../../common/auth/session.service.js';
import { decodeCursor } from '../../common/pagination/cursor.js';
import { buildPage, type Page } from '../../common/pagination/page.js';
import type { AppTransaction } from '../../db/connection.js';
import { DatabaseService } from '../../db/database.service.js';
import {
  checkUserUpdate,
  USER_UPDATE_REFUSAL_DETAILS,
  type UserUpdateRequest,
} from './user-update-policy.js';
import {
  UsersRepository,
  type UserChanges,
  type UserListFilter,
  type UserOverview,
} from './users.repository.js';

/** Sort key stamped into list cursors. The list has one order: newest first. */
const LIST_SORT = 'newest';

export interface UserListQuery extends UserListFilter {
  cursor?: string;
  limit: number;
}

/** User administration: list, change role or disabled flag, force sign-out. Admins only. */
@Injectable()
export class UsersService {
  constructor(
    private readonly database: DatabaseService,
    private readonly users: UsersRepository,
    private readonly sessions: SessionService,
    private readonly audit: AuditService,
  ) {}

  list(query: UserListQuery): Page<UserOverview> {
    const beforeId = query.cursor ? decodeCursor(query.cursor, LIST_SORT).id : undefined;
    const { rows, total } = this.users.list(
      { q: query.q, role: query.role },
      query.limit,
      beforeId,
    );
    return buildPage(rows, {
      limit: query.limit,
      total,
      sort: LIST_SORT,
      keyOf: (row) => ({ value: row.id, id: row.id }),
    });
  }

  /**
   * Applies a role change and/or (dis|en)abling, after checkUserUpdate's rules. Each actual change
   * writes its own audit entry. A role change or a disable also ends all of the user's sessions,
   * so the user signs in again with the new rights. Fields that already have the requested value
   * change nothing and are not audited.
   */
  update(
    actor: AuthUser,
    id: number,
    request: UserUpdateRequest,
    requestId: string,
    now: Date = new Date(),
  ): UserOverview {
    return this.database.transaction((tx) => {
      const target = this.requireUser(tx, id);
      const refusal = checkUserUpdate(
        actor.id,
        { ...target, disabled: target.disabledAt !== null },
        request,
        this.users.countActiveAdmins(tx),
      );
      if (refusal) {
        throw new ForbiddenException(USER_UPDATE_REFUSAL_DETAILS[refusal]);
      }

      const changes: UserChanges = {};
      const entry = { actor, entityType: 'user', entityId: id, requestId };

      if (request.role !== undefined && request.role !== target.role) {
        changes.role = request.role;
        this.audit.record(tx, {
          ...entry,
          action: 'user.role_change',
          diff: diffFields({ role: target.role }, { role: request.role }),
        });
      }
      const disabling = request.disabled === true && target.disabledAt === null;
      const enabling = request.disabled === false && target.disabledAt !== null;
      if (disabling || enabling) {
        changes.disabledAt = disabling ? now : null;
        this.audit.record(tx, {
          ...entry,
          action: disabling ? 'user.disable' : 'user.enable',
          diff: diffFields({ disabledAt: target.disabledAt }, { disabledAt: changes.disabledAt }),
        });
      }

      if (Object.keys(changes).length === 0) {
        return target;
      }
      this.users.update(tx, id, changes);
      if (changes.role !== undefined || disabling) {
        // SessionService runs on the same SQLite connection, so this is part of the transaction.
        this.sessions.revokeAllForUser(id);
      }
      return this.requireUser(tx, id);
    });
  }

  /** Signs the user out everywhere. Allowed on demo accounts (it changes nothing shared). */
  revokeSessions(actor: AuthUser, id: number, requestId: string): void {
    this.database.transaction((tx) => {
      this.requireUser(tx, id);
      // SessionService runs on the same SQLite connection, so this is part of the transaction.
      const ended = this.sessions.revokeAllForUser(id);
      this.audit.record(tx, {
        actor,
        action: 'user.sessions_revoke',
        entityType: 'user',
        entityId: id,
        diff: { sessions: { from: ended, to: 0 } },
        requestId,
      });
    });
  }

  private requireUser(tx: AppTransaction, id: number): UserOverview {
    const user = this.users.findOverview(id, tx);
    if (!user) {
      throw new NotFoundException('User not found.');
    }
    return user;
  }
}
