import { and, count, desc, eq, sql } from 'drizzle-orm';
import { env } from '../config/env.ts';
import { db } from '../../src/db/index.ts';
import { authBootstrapState, users } from '../../src/db/schema.ts';
import { isPgUniqueViolation } from '../db/errors.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import {
  hashPassword,
  verifyDummyPassword,
  verifyPassword,
  verifySecretConstantTime,
} from './password.service.ts';
import { createSession, toSafeUser, type SafeUser, type UserRole } from './session.service.ts';

const ADVISORY_LOCK_BOOTSTRAP = 72491032;
// Shared across admin role changes and active-status changes to guarantee last-admin protection.
export const ADVISORY_LOCK_ADMIN_GOVERNANCE = 72491033;

export interface RegisterInput {
  fullName: string;
  email: string;
  password: string;
  department?: string | null;
  graduationYear?: number | null;
}

export interface LoginInput {
  email: string;
  password: string;
}

export interface BootstrapAdminInput {
  fullName: string;
  email: string;
  password: string;
  department?: string | null;
}

export interface AuthSessionResult {
  token: string;
  expiresAt: string;
  user: SafeUser;
}

export async function registerStudent(
  input: RegisterInput,
  userAgent?: string | null,
  auditContext: AuditRequestContext = {},
): Promise<AuthSessionResult> {
  const normalizedEmail = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);

  try {
    return await db.transaction(async (tx) => {
      const [created] = await tx
        .insert(users)
        .values({
          email: normalizedEmail,
          fullName: input.fullName.trim(),
          department: input.department?.trim() || null,
          graduationYear: input.graduationYear ?? null,
          passwordHash,
          // Public registration always assigns 'student'. Never trust client-supplied role.
          role: 'student',
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning();

      const session = await createSession(created.id, userAgent, tx);

      await recordAuditEvent(tx, {
        actorUserId: created.id,
        targetUserId: created.id,
        action: 'user.registered',
        resourceType: 'user',
        resourceId: String(created.id),
        requestId: auditContext.requestId ?? null,
        ipAddress: auditContext.ipAddress ?? null,
        metadata: { assignedRole: 'student' },
      });

      return {
        token: session.token,
        expiresAt: session.expiresAt,
        user: toSafeUser(created),
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      throw new AppError(
        'An account with this email address already exists.',
        409,
        'EMAIL_ALREADY_REGISTERED',
      );
    }
    console.error('Student registration failed:', error);
    throw new AppError('Unable to create account right now.', 500, 'REGISTRATION_FAILED', {
      cause: error,
    });
  }
}

async function recordFailedLoginBestEffort(
  targetUserId: number | null,
  auditContext: AuditRequestContext,
): Promise<void> {
  try {
    await recordAuditEvent(db, {
      actorUserId: null,
      targetUserId,
      action: 'user.login_failed',
      resourceType: 'session',
      resourceId: targetUserId ? String(targetUserId) : null,
      requestId: auditContext.requestId ?? null,
      ipAddress: auditContext.ipAddress ?? null,
      metadata: { outcome: 'rejected' },
    });
  } catch (err) {
    // Never mask the 401 INVALID_CREDENTIALS response if audit storage fails.
    console.error('Best-effort failed-login audit write failed:', err);
  }
}

export async function loginUser(
  input: LoginInput,
  userAgent?: string | null,
  auditContext: AuditRequestContext = {},
): Promise<AuthSessionResult> {
  const normalizedEmail = input.email.trim().toLowerCase();

  const [user] = await db
    .select()
    .from(users)
    .where(sql`lower(${users.email}) = ${normalizedEmail}`)
    .limit(1);

  if (!user) {
    await verifyDummyPassword(input.password);
    await recordFailedLoginBestEffort(null, auditContext);
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  const passwordMatches = await verifyPassword(input.password, user.passwordHash);
  if (!passwordMatches || !user.isActive) {
    await recordFailedLoginBestEffort(user.id, auditContext);
    throw new AppError('Invalid email or password.', 401, 'INVALID_CREDENTIALS');
  }

  return await db.transaction(async (tx) => {
    const now = new Date();
    const [updated] = await tx
      .update(users)
      .set({ lastLoginAt: now, updatedAt: now })
      .where(eq(users.id, user.id))
      .returning();

    const session = await createSession(updated.id, userAgent, tx);

    await recordAuditEvent(tx, {
      actorUserId: updated.id,
      targetUserId: updated.id,
      action: 'user.login_succeeded',
      resourceType: 'session',
      resourceId: String(session.sessionId),
      requestId: auditContext.requestId ?? null,
      ipAddress: auditContext.ipAddress ?? null,
      metadata: { sessionId: session.sessionId },
    });

    return {
      token: session.token,
      expiresAt: session.expiresAt,
      user: toSafeUser(updated),
    };
  });
}

export async function getBootstrapStatus(): Promise<{
  completed: boolean;
  keyConfigured: boolean;
}> {
  const [lockRows, adminCountRows] = await Promise.all([
    db.select({ id: authBootstrapState.id }).from(authBootstrapState).limit(1),
    db.select({ total: count() }).from(users).where(eq(users.role, 'admin')),
  ]);

  const completed = lockRows.length > 0 || Number(adminCountRows[0]?.total ?? 0) > 0;
  return {
    completed,
    keyConfigured: env.auth.isBootstrapKeyStrong,
  };
}

export async function bootstrapFirstAdmin(
  input: BootstrapAdminInput,
  providedBootstrapKey: string,
  userAgent?: string | null,
  auditContext: AuditRequestContext = {},
): Promise<AuthSessionResult> {
  if (!env.auth.isBootstrapKeyStrong) {
    throw new AppError(
      'Admin bootstrap is disabled because ADMIN_BOOTSTRAP_KEY is not configured securely on the server.',
      503,
      'BOOTSTRAP_DISABLED',
    );
  }

  if (!verifySecretConstantTime(providedBootstrapKey, env.auth.adminBootstrapKey)) {
    throw new AppError('Invalid admin bootstrap key.', 403, 'INVALID_BOOTSTRAP_KEY');
  }

  const normalizedEmail = input.email.trim().toLowerCase();
  const passwordHash = await hashPassword(input.password);

  try {
    return await db.transaction(async (tx) => {
      // Serialize concurrent bootstrap requests inside PostgreSQL.
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_BOOTSTRAP})`);

      const existingLock = await tx
        .select({ id: authBootstrapState.id })
        .from(authBootstrapState)
        .limit(1);

      const [{ total: existingAdmins }] = await tx
        .select({ total: count() })
        .from(users)
        .where(eq(users.role, 'admin'));

      if (existingLock.length > 0 || Number(existingAdmins) > 0) {
        throw new AppError(
          'Admin bootstrap has already been completed and is permanently disabled.',
          409,
          'BOOTSTRAP_ALREADY_COMPLETED',
        );
      }

      const [adminUser] = await tx
        .insert(users)
        .values({
          email: normalizedEmail,
          fullName: input.fullName.trim(),
          department: input.department?.trim() || null,
          passwordHash,
          role: 'admin',
          isActive: true,
          lastLoginAt: new Date(),
        })
        .returning();

      await tx.insert(authBootstrapState).values({
        id: 1,
        adminUserId: adminUser.id,
      });

      const session = await createSession(adminUser.id, userAgent, tx);

      await recordAuditEvent(tx, {
        actorUserId: adminUser.id,
        targetUserId: adminUser.id,
        action: 'admin.bootstrap_completed',
        resourceType: 'auth_bootstrap_state',
        resourceId: '1',
        requestId: auditContext.requestId ?? null,
        ipAddress: auditContext.ipAddress ?? null,
        metadata: { assignedRole: 'admin' },
      });

      return {
        token: session.token,
        expiresAt: session.expiresAt,
        user: toSafeUser(adminUser),
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isPgUniqueViolation(error)) {
      throw new AppError(
        'An account with this email address already exists.',
        409,
        'EMAIL_ALREADY_REGISTERED',
      );
    }
    console.error('Admin bootstrap failed:', error);
    throw new AppError('Unable to complete admin bootstrap.', 500, 'BOOTSTRAP_FAILED', {
      cause: error,
    });
  }
}

export async function listUsersForAdmin(): Promise<SafeUser[]> {
  const rows = await db.select().from(users).orderBy(desc(users.createdAt));
  return rows.map(toSafeUser);
}

export async function updateUserRoleByAdmin(
  actorUserId: number,
  targetUserId: number,
  newRole: UserRole,
  auditContext: AuditRequestContext = {},
): Promise<SafeUser> {
  if (actorUserId === targetUserId) {
    throw new AppError(
      'Administrators cannot modify their own role.',
      403,
      'SELF_ROLE_MODIFICATION_FORBIDDEN',
    );
  }

  return await db.transaction(async (tx) => {
    await tx.execute(sql`SELECT pg_advisory_xact_lock(${ADVISORY_LOCK_ADMIN_GOVERNANCE})`);

    const [target] = await tx
      .select()
      .from(users)
      .where(eq(users.id, targetUserId))
      .for('update')
      .limit(1);

    if (!target) {
      throw new AppError('User account not found.', 404, 'USER_NOT_FOUND');
    }

    if (target.role === 'admin' && target.isActive && newRole !== 'admin') {
      const [{ total: activeAdmins }] = await tx
        .select({ total: count() })
        .from(users)
        .where(and(eq(users.role, 'admin'), eq(users.isActive, true)));

      if (Number(activeAdmins) <= 1) {
        throw new AppError(
          'Cannot demote the last active administrator.',
          409,
          'LAST_ADMIN_PROTECTION',
        );
      }
    }

    const [updated] = await tx
      .update(users)
      .set({ role: newRole, updatedAt: new Date() })
      .where(eq(users.id, targetUserId))
      .returning();

    if (target.role !== newRole) {
      await recordAuditEvent(tx, {
        actorUserId,
        targetUserId,
        action: 'admin.role_updated',
        resourceType: 'user',
        resourceId: String(targetUserId),
        requestId: auditContext.requestId ?? null,
        ipAddress: auditContext.ipAddress ?? null,
        metadata: {
          previousRole: target.role,
          newRole,
        },
      });
    }

    return toSafeUser(updated);
  });
}
