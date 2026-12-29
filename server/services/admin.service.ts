import { and, count, desc, eq, gt, ilike, isNull, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { sessions, users } from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { escapeLikePattern, type ListAdminUsersQuery } from '../validators/admin.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { ADVISORY_LOCK_ADMIN_GOVERNANCE } from './auth.service.ts';
import { revokeAllUserSessions } from './session.service.ts';
import { toSafeProfile, toSafeUser, type SafeProfile, type SafeUser } from './userProjection.ts';

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AdminUserDetail extends SafeProfile {
  activeSessionCount: number;
}

const safeUserColumns = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  department: users.department,
  graduationYear: users.graduationYear,
  role: users.role,
  isActive: users.isActive,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
};

const safeProfileColumns = {
  ...safeUserColumns,
  bio: users.bio,
  interests: users.interests,
  updatedAt: users.updatedAt,
};

export async function listUsersForAdminPaginated(
  query: ListAdminUsersQuery,
): Promise<{ users: SafeUser[]; pagination: PaginationMeta }> {
  const conditions: SQL[] = [];

  if (query.role) {
    conditions.push(eq(users.role, query.role));
  }

  if (query.isActive !== undefined) {
    conditions.push(eq(users.isActive, query.isActive));
  }

  if (query.search) {
    const pattern = `%${escapeLikePattern(query.search)}%`;
    const searchCondition = or(
      ilike(users.fullName, pattern),
      ilike(users.email, pattern),
      ilike(users.department, pattern),
    );
    if (searchCondition) {
      conditions.push(searchCondition);
    }
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(users).where(whereClause),
    db
      .select(safeUserColumns)
      .from(users)
      .where(whereClause)
      .orderBy(desc(users.createdAt), desc(users.id))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    users: rows.map(toSafeUser),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages,
    },
  };
}

export async function getUserDetailForAdmin(targetUserId: number): Promise<AdminUserDetail> {
  const now = new Date();
  const [userRows, sessionCountRows] = await Promise.all([
    db
      .select(safeProfileColumns)
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1),
    db
      .select({ total: count() })
      .from(sessions)
      .where(
        and(
          eq(sessions.userId, targetUserId),
          isNull(sessions.revokedAt),
          gt(sessions.expiresAt, now),
        ),
      ),
  ]);

  const row = userRows[0];
  if (!row) {
    throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
  }

  return {
    ...toSafeProfile(row),
    activeSessionCount: Number(sessionCountRows[0]?.total ?? 0),
  };
}

export async function updateUserActiveStatusByAdmin(
  actorUserId: number,
  targetUserId: number,
  nextIsActive: boolean,
  auditContext: AuditRequestContext = {},
): Promise<{ user: SafeUser; changed: boolean; revokedSessionsCount: number }> {
  if (actorUserId === targetUserId && !nextIsActive) {
    throw new AppError(
      'Administrators cannot deactivate their own account.',
      403,
      'SELF_DEACTIVATION_FORBIDDEN',
    );
  }

  return await db.transaction(async (tx) => {
    // Shared advisory lock with role updates prevents concurrent demote + deactivate races
    // from removing the last active administrator.
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_ADMIN_GOVERNANCE})`);

    const [target] = await tx
      .select(safeUserColumns)
      .from(users)
      .where(eq(users.id, targetUserId))
      .for('update')
      .limit(1);

    if (!target) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }

    if (target.isActive === nextIsActive) {
      return {
        user: toSafeUser(target),
        changed: false,
        revokedSessionsCount: 0,
      };
    }

    if (!nextIsActive && target.role === 'admin' && target.isActive) {
      const [{ total: activeAdmins }] = await tx
        .select({ total: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));

      if (Number(activeAdmins) <= 1) {
        throw new AppError(
          'Cannot deactivate the last active administrator.',
          409,
          'LAST_ADMIN_PROTECTION',
        );
      }
    }

    const [updated] = await tx
      .update(users)
      .set({ isActive: nextIsActive, updatedAt: new Date() })
      .where(eq(users.id, targetUserId))
      .returning(safeUserColumns);

    let revokedSessionsCount = 0;
    if (!nextIsActive) {
      // Atomically revoke all active sessions for the deactivated account.
      revokedSessionsCount = await revokeAllUserSessions(targetUserId, {}, tx);

      await recordAuditEvent(tx, {
        actorUserId,
        targetUserId,
        action: 'admin.user_deactivated',
        resourceType: 'user',
        resourceId: String(targetUserId),
        requestId: auditContext.requestId ?? null,
        ipAddress: auditContext.ipAddress ?? null,
        metadata: {
          previousIsActive: true,
          newIsActive: false,
          revokedSessionsCount,
        },
      });
    } else {
      await recordAuditEvent(tx, {
        actorUserId,
        targetUserId,
        action: 'admin.user_reactivated',
        resourceType: 'user',
        resourceId: String(targetUserId),
        requestId: auditContext.requestId ?? null,
        ipAddress: auditContext.ipAddress ?? null,
        metadata: {
          previousIsActive: false,
          newIsActive: true,
        },
      });
    }

    return {
      user: toSafeUser(updated),
      changed: true,
      revokedSessionsCount,
    };
  });
}

export async function revokeUserSessionsByAdmin(
  actorUserId: number,
  actorSessionId: number,
  targetUserId: number,
  auditContext: AuditRequestContext = {},
): Promise<{
  userId: number;
  revokedSessionsCount: number;
  currentSessionPreserved: boolean;
}> {
  const isSelf = actorUserId === targetUserId;

  return await db.transaction(async (tx) => {
    const [target] = await tx
      .select({ id: users.id })
      .from(users)
      .where(eq(users.id, targetUserId))
      .limit(1);

    if (!target) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }

    const revokedSessionsCount = await revokeAllUserSessions(
      targetUserId,
      isSelf ? { exceptSessionId: actorSessionId } : {},
      tx,
    );

    if (revokedSessionsCount > 0) {
      await recordAuditEvent(tx, {
        actorUserId,
        targetUserId,
        action: 'admin.sessions_revoked',
        resourceType: 'session',
        resourceId: String(targetUserId),
        requestId: auditContext.requestId ?? null,
        ipAddress: auditContext.ipAddress ?? null,
        metadata: {
          revokedSessionsCount,
          currentSessionPreserved: isSelf,
        },
      });
    }

    return {
      userId: targetUserId,
      revokedSessionsCount,
      currentSessionPreserved: isSelf,
    };
  });
}
