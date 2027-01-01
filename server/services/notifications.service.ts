import { and, count, desc, eq, isNotNull, isNull, sql, type SQL } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { notifications, users } from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import {
  sanitizeNotificationLinkPath,
  type ListNotificationsQuery,
} from '../validators/communication.validators.ts';
import type { DbExecutor } from './audit.service.ts';
import { normalizeDepartment } from './permissions.ts';
import type { UserRole } from './userProjection.ts';

export type NotificationType = (typeof notifications.$inferInsert)['type'];

export interface AudienceNotificationInput {
  type: NotificationType;
  title: string;
  titleTe?: string | null;
  body: string;
  bodyTe?: string | null;
  linkPath?: string | null;
  sourceType: string;
  sourceId: string | number;
  targetDepartment?: string | null;
  targetGraduationYear?: number | null;
  targetRole?: UserRole | null;
  excludeUserId?: number;
}

export interface PublicNotification {
  id: number;
  type: NotificationType;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  linkPath: string | null;
  sourceType: string | null;
  sourceId: string | null;
  readAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

function toPublicNotification(row: typeof notifications.$inferSelect): PublicNotification {
  return {
    id: row.id,
    type: row.type,
    title: row.title,
    titleTe: row.titleTe ?? null,
    body: row.body,
    bodyTe: row.bodyTe ?? null,
    linkPath: sanitizeNotificationLinkPath(row.linkPath),
    sourceType: row.sourceType ?? null,
    sourceId: row.sourceId ?? null,
    readAt: row.readAt ? row.readAt.toISOString() : null,
    archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

function buildAudienceConditions(target: {
  targetDepartment?: string | null;
  targetGraduationYear?: number | null;
  targetRole?: UserRole | null;
}): SQL[] {
  const conditions: SQL[] = [eq(users.isActive, true)];
  const deptNorm = normalizeDepartment(target.targetDepartment);
  if (deptNorm !== null) {
    conditions.push(sql`lower(regexp_replace(btrim(${users.department}), '\s+', ' ', 'g')) = ${deptNorm}`);
  }
  if (target.targetGraduationYear !== null && target.targetGraduationYear !== undefined) {
    conditions.push(eq(users.graduationYear, target.targetGraduationYear));
  }
  if (target.targetRole) {
    conditions.push(eq(users.role, target.targetRole));
  }
  return conditions;
}

/**
 * Fans out persistent notifications to active users matching the target scope
 * inside the caller's transaction. Never exposes bearer tokens or external URLs.
 */
export async function createNotificationsForAudience(
  executor: DbExecutor,
  input: AudienceNotificationInput,
): Promise<number> {
  const conditions = buildAudienceConditions(input);
  const recipients = await executor
    .select({ id: users.id })
    .from(users)
    .where(and(...conditions));

  const targetUserIds = recipients
    .map((r) => r.id)
    .filter((id) => id !== input.excludeUserId);

  if (targetUserIds.length === 0) return 0;

  const safeTitle = input.title.trim().slice(0, 180);
  const safeTitleTe = input.titleTe?.trim().slice(0, 240) || null;
  const safeBody = input.body.trim().slice(0, 1000);
  const safeBodyTe = input.bodyTe?.trim().slice(0, 1500) || null;
  const safeLink = sanitizeNotificationLinkPath(input.linkPath);
  const safeSourceType = input.sourceType.trim().slice(0, 60);
  const safeSourceId = String(input.sourceId).trim().slice(0, 100);

  const CHUNK_SIZE = 500;
  for (let i = 0; i < targetUserIds.length; i += CHUNK_SIZE) {
    const chunk = targetUserIds.slice(i, i + CHUNK_SIZE);
    await executor.insert(notifications).values(
      chunk.map((userId) => ({
        userId,
        type: input.type,
        title: safeTitle,
        titleTe: safeTitleTe,
        body: safeBody,
        bodyTe: safeBodyTe,
        linkPath: safeLink,
        sourceType: safeSourceType,
        sourceId: safeSourceId,
      })),
    );
  }

  return targetUserIds.length;
}

/**
 * Inserts persistent notifications for explicit user IDs inside the caller's transaction.
 */
export async function createNotificationsForUsers(
  executor: DbExecutor,
  userIds: number[],
  input: Omit<AudienceNotificationInput, 'targetDepartment' | 'targetGraduationYear' | 'targetRole'>,
): Promise<number> {
  const uniqueIds = [...new Set(userIds)].filter((id) => id !== input.excludeUserId);
  if (uniqueIds.length === 0) return 0;

  const safeTitle = input.title.trim().slice(0, 180);
  const safeTitleTe = input.titleTe?.trim().slice(0, 240) || null;
  const safeBody = input.body.trim().slice(0, 1000);
  const safeBodyTe = input.bodyTe?.trim().slice(0, 1500) || null;
  const safeLink = sanitizeNotificationLinkPath(input.linkPath);
  const safeSourceType = input.sourceType.trim().slice(0, 60);
  const safeSourceId = String(input.sourceId).trim().slice(0, 100);

  const CHUNK_SIZE = 500;
  for (let i = 0; i < uniqueIds.length; i += CHUNK_SIZE) {
    const chunk = uniqueIds.slice(i, i + CHUNK_SIZE);
    await executor.insert(notifications).values(
      chunk.map((userId) => ({
        userId,
        type: input.type,
        title: safeTitle,
        titleTe: safeTitleTe,
        body: safeBody,
        bodyTe: safeBodyTe,
        linkPath: safeLink,
        sourceType: safeSourceType,
        sourceId: safeSourceId,
      })),
    );
  }

  return uniqueIds.length;
}

export async function getUnreadNotificationCount(userId: number): Promise<number> {
  const [row] = await db
    .select({ total: count() })
    .from(notifications)
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.archivedAt),
        isNull(notifications.readAt),
      ),
    );
  return Number(row?.total ?? 0);
}

export async function listUserNotifications(
  userId: number,
  query: ListNotificationsQuery,
): Promise<{
  notifications: PublicNotification[];
  unreadCount: number;
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const conditions: SQL[] = [eq(notifications.userId, userId)];

  if (query.status === 'active') {
    conditions.push(isNull(notifications.archivedAt));
  } else if (query.status === 'archived') {
    conditions.push(isNotNull(notifications.archivedAt));
  }

  if (query.unreadOnly) {
    conditions.push(isNull(notifications.readAt));
  }

  if (query.type) {
    conditions.push(eq(notifications.type, query.type));
  }

  const whereClause = and(...conditions);
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows, unreadCount] = await Promise.all([
    db.select({ total: count() }).from(notifications).where(whereClause),
    db
      .select()
      .from(notifications)
      .where(whereClause)
      .orderBy(desc(notifications.createdAt), desc(notifications.id))
      .limit(query.pageSize)
      .offset(offset),
    getUnreadNotificationCount(userId),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    notifications: rows.map(toPublicNotification),
    unreadCount,
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages,
    },
  };
}

export async function markNotificationRead(
  userId: number,
  notificationId: number,
): Promise<PublicNotification> {
  const [existing] = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    .limit(1);

  if (!existing) {
    throw new AppError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
  }

  if (existing.readAt) {
    return toPublicNotification(existing);
  }

  const [updated] = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    .returning();

  return toPublicNotification(updated ?? existing);
}

export async function markAllNotificationsRead(userId: number): Promise<number> {
  const updated = await db
    .update(notifications)
    .set({ readAt: new Date() })
    .where(
      and(
        eq(notifications.userId, userId),
        isNull(notifications.archivedAt),
        isNull(notifications.readAt),
      ),
    )
    .returning({ id: notifications.id });

  return updated.length;
}

export async function setNotificationArchived(
  userId: number,
  notificationId: number,
  archived: boolean,
): Promise<PublicNotification> {
  const [existing] = await db
    .select()
    .from(notifications)
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    .limit(1);

  if (!existing) {
    throw new AppError('Notification not found.', 404, 'NOTIFICATION_NOT_FOUND');
  }

  const [updated] = await db
    .update(notifications)
    .set({ archivedAt: archived ? new Date() : null })
    .where(and(eq(notifications.id, notificationId), eq(notifications.userId, userId)))
    .returning();

  return toPublicNotification(updated ?? existing);
}
