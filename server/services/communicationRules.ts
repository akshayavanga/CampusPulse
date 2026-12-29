import { matchesTargetScope, type PermissionSubject } from './permissions.ts';
import type { UserRole } from './userProjection.ts';

/**
 * Pure, database-free communication helper functions shared by notices and alerts services
 * and directly testable in unit suites without initializing a PostgreSQL pool.
 */

export function getDefinedChangedFields(input: Record<string, unknown>): string[] {
  return Object.keys(input).filter((key) => input[key] !== undefined);
}

export function isNoticeVisibleToSubject(
  subject: PermissionSubject,
  notice: {
    authorId: number;
    targetDepartment: string | null;
    targetGraduationYear: number | null;
    targetRole: UserRole | null;
    startsAt: Date;
  },
  now: Date = new Date(),
): boolean {
  if (subject.role === 'admin') return true;
  if (notice.authorId === subject.id) return true;
  if (notice.startsAt.getTime() > now.getTime()) return false;
  return matchesTargetScope(subject, {
    targetDepartment: notice.targetDepartment,
    targetGraduationYear: notice.targetGraduationYear,
    targetRole: notice.targetRole,
  });
}

export function calculateComplianceMetrics(
  totalTargetedRaw: number,
  breakdown: { safeCount: number; needHelpCount: number; acknowledgedCount: number },
) {
  const totalTargeted = Math.max(0, totalTargetedRaw);
  const safeCount = Math.max(0, breakdown.safeCount);
  const needHelpCount = Math.max(0, breakdown.needHelpCount);
  const acknowledgedCount = Math.max(0, breakdown.acknowledgedCount);
  const rawTotal = safeCount + needHelpCount + acknowledgedCount;
  const acknowledgedTotal = Math.min(rawTotal, totalTargeted);
  const pendingCount = Math.max(0, totalTargeted - acknowledgedTotal);
  const complianceRate =
    totalTargeted === 0 ? 100 : Math.min(100, Math.round((acknowledgedTotal / totalTargeted) * 100));

  return {
    totalTargeted,
    acknowledgedTotal,
    safeCount,
    needHelpCount,
    acknowledgedCount,
    pendingCount,
    complianceRate,
  };
}

export function isAnnouncementVisibleToSubject(
  subject: PermissionSubject,
  announcement: {
    authorId: number;
    targetDepartment: string | null;
    targetGraduationYear: number | null;
    publishedAt: Date;
  },
  now: Date = new Date(),
): boolean {
  if (subject.role === 'admin') return true;
  if (announcement.authorId === subject.id) return true;
  if (announcement.publishedAt.getTime() > now.getTime()) return false;
  return matchesTargetScope(subject, {
    targetDepartment: announcement.targetDepartment,
    targetGraduationYear: announcement.targetGraduationYear,
  });
}

export function evaluateAnnouncementReadEligibility(
  subject: PermissionSubject,
  announcement: {
    authorId: number;
    targetDepartment: string | null;
    targetGraduationYear: number | null;
    publishedAt: Date;
    archivedAt: Date | null;
  },
  now: Date = new Date(),
): { allowed: true } | { allowed: false; statusCode: 404 | 409; code: string; message: string } {
  if (!isAnnouncementVisibleToSubject(subject, announcement, now)) {
    return {
      allowed: false,
      statusCode: 404,
      code: 'ANNOUNCEMENT_NOT_FOUND',
      message: 'Announcement not found.',
    };
  }
  if (announcement.archivedAt) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'ANNOUNCEMENT_ARCHIVED',
      message: 'Archived announcements cannot be marked as read.',
    };
  }
  if (announcement.publishedAt.getTime() > now.getTime()) {
    return {
      allowed: false,
      statusCode: 409,
      code: 'ANNOUNCEMENT_NOT_PUBLISHED',
      message: 'Future-scheduled announcements cannot be marked as read before publication.',
    };
  }
  return { allowed: true };
}

export function computeCapacityUtilizationPercent(
  registeredCount: number,
  totalCapacity: number,
  hasUnlimitedCapacityEvent: boolean,
): number | null {
  if (hasUnlimitedCapacityEvent || totalCapacity <= 0) return null;
  const clamped = Math.max(0, registeredCount);
  return Math.min(100, Math.round((clamped / totalCapacity) * 100));
}
