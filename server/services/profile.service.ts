import { and, eq } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { users } from '../../src/db/schema.ts';
import { isPgCheckViolation, isPgUniqueViolation } from '../db/errors.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { ChangePasswordInput } from '../validators/auth.validators.ts';
import type { UpdateProfileInput } from '../validators/user.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { hashPassword, verifyPassword } from './password.service.ts';
import { revokeAllUserSessions } from './session.service.ts';
import { toSafeProfile, type SafeProfile } from './userProjection.ts';
export { toSafeProfile, type SafeProfile };

const safeProfileColumns = {
  id: users.id,
  email: users.email,
  fullName: users.fullName,
  department: users.department,
  graduationYear: users.graduationYear,
  bio: users.bio,
  interests: users.interests,
  role: users.role,
  isActive: users.isActive,
  lastLoginAt: users.lastLoginAt,
  createdAt: users.createdAt,
  updatedAt: users.updatedAt,
};

function areStringArraysEqual(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  return a.every((value, index) => value === b[index]);
}

export async function getOwnProfile(userId: number): Promise<SafeProfile> {
  const [row] = await db
    .select(safeProfileColumns)
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);

  if (!row || !row.isActive) {
    throw new AppError('User profile not found.', 404, 'PROFILE_NOT_FOUND');
  }

  return toSafeProfile(row);
}

export async function updateOwnProfile(
  userId: number,
  input: UpdateProfileInput,
  context: AuditRequestContext = {},
): Promise<{ profile: SafeProfile; changedFields: string[]; updated: boolean }> {
  try {
    return await db.transaction(async (tx) => {
      // Acquire a row-level lock so concurrent profile edits or deactivations serialize cleanly.
      const [current] = await tx
        .select(safeProfileColumns)
        .from(users)
        .where(eq(users.id, userId))
        .for('update')
        .limit(1);

      if (!current || !current.isActive) {
        throw new AppError('User profile not found.', 404, 'PROFILE_NOT_FOUND');
      }

      const updateValues: {
        fullName?: string;
        department?: string | null;
        graduationYear?: number | null;
        bio?: string;
        interests?: string[];
        updatedAt?: Date;
      } = {};
      const changedFields: string[] = [];

      if (input.fullName !== undefined && input.fullName !== current.fullName) {
        updateValues.fullName = input.fullName;
        changedFields.push('fullName');
      }

      if (input.department !== undefined && input.department !== current.department) {
        updateValues.department = input.department;
        changedFields.push('department');
      }

      if (
        input.graduationYear !== undefined &&
        input.graduationYear !== current.graduationYear
      ) {
        updateValues.graduationYear = input.graduationYear;
        changedFields.push('graduationYear');
      }

      if (input.bio !== undefined && input.bio !== current.bio) {
        updateValues.bio = input.bio;
        changedFields.push('bio');
      }

      if (
        input.interests !== undefined &&
        !areStringArraysEqual(input.interests, current.interests)
      ) {
        updateValues.interests = input.interests;
        changedFields.push('interests');
      }

      if (changedFields.length === 0) {
        return {
          profile: toSafeProfile(current),
          changedFields: [],
          updated: false,
        };
      }

      updateValues.updatedAt = new Date();

      const [updatedRow] = await tx
        .update(users)
        .set(updateValues)
        .where(and(eq(users.id, userId), eq(users.isActive, true)))
        .returning(safeProfileColumns);

      if (!updatedRow) {
        throw new AppError('User profile not found.', 404, 'PROFILE_NOT_FOUND');
      }

      await recordAuditEvent(tx, {
        actorUserId: userId,
        targetUserId: userId,
        action: 'user.profile_updated',
        resourceType: 'user_profile',
        resourceId: String(userId),
        requestId: context.requestId ?? null,
        ipAddress: context.ipAddress ?? null,
        metadata: {
          changedFields,
        },
      });

      return {
        profile: toSafeProfile(updatedRow),
        changedFields,
        updated: true,
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    if (isPgCheckViolation(error)) {
      throw new AppError(
        'One or more profile fields violate validation constraints.',
        400,
        'VALIDATION_ERROR',
      );
    }
    if (isPgUniqueViolation(error)) {
      throw new AppError(
        'Profile update conflicts with an existing record.',
        409,
        'PROFILE_CONFLICT',
      );
    }
    console.error('Profile update failed:', {
      userId,
      requestId: context.requestId ?? null,
      error,
    });
    throw new AppError('Unable to update profile right now.', 500, 'PROFILE_UPDATE_FAILED', {
      cause: error,
    });
  }
}

export interface ChangePasswordResult {
  message: string;
  revokedOtherSessionsCount: number;
  currentSessionPreserved: true;
}

export async function changeOwnPassword(
  userId: number,
  currentSessionId: number,
  input: ChangePasswordInput,
  context: AuditRequestContext = {},
): Promise<ChangePasswordResult> {
  try {
    return await db.transaction(async (tx) => {
      // Lock the user row to serialize concurrent password changes or account deactivations.
      const [current] = await tx
        .select({
          id: users.id,
          passwordHash: users.passwordHash,
          isActive: users.isActive,
        })
        .from(users)
        .where(eq(users.id, userId))
        .for('update')
        .limit(1);

      if (!current || !current.isActive) {
        throw new AppError('User account not found.', 404, 'PROFILE_NOT_FOUND');
      }

      const currentMatches = await verifyPassword(input.currentPassword, current.passwordHash);
      if (!currentMatches) {
        throw new AppError('Current password is incorrect.', 401, 'INVALID_CURRENT_PASSWORD');
      }

      // Checked only after verifying currentPassword so callers cannot probe the existing password.
      if (input.newPassword === input.currentPassword) {
        throw new AppError(
          'New password must be different from your current password.',
          400,
          'SAME_PASSWORD',
        );
      }

      const newPasswordHash = await hashPassword(input.newPassword);

      const [updated] = await tx
        .update(users)
        .set({ passwordHash: newPasswordHash, updatedAt: new Date() })
        .where(and(eq(users.id, userId), eq(users.isActive, true)))
        .returning({ id: users.id });

      if (!updated) {
        throw new AppError('User account not found.', 404, 'PROFILE_NOT_FOUND');
      }

      let revokedOtherSessionsCount = 0;
      if (input.revokeOtherSessions) {
        revokedOtherSessionsCount = await revokeAllUserSessions(
          userId,
          { exceptSessionId: currentSessionId },
          tx,
        );
      }

      await recordAuditEvent(tx, {
        actorUserId: userId,
        targetUserId: userId,
        action: 'user.password_changed',
        resourceType: 'user',
        resourceId: String(userId),
        requestId: context.requestId ?? null,
        ipAddress: context.ipAddress ?? null,
        metadata: {
          revokeOtherSessions: input.revokeOtherSessions,
          revokedOtherSessionsCount,
          currentSessionPreserved: true,
        },
      });

      return {
        message: 'Password updated successfully.',
        revokedOtherSessionsCount,
        currentSessionPreserved: true,
      };
    });
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    console.error('Password change failed:', {
      userId,
      requestId: context.requestId ?? null,
    });
    throw new AppError('Unable to update password right now.', 500, 'PASSWORD_CHANGE_FAILED', {
      cause: error,
    });
  }
}
