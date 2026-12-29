import {
  and,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { announcementReads, announcements, users } from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { escapeLikePattern } from '../validators/admin.validators.ts';
import type {
  CreateAnnouncementInput,
  ListAnnouncementsQuery,
  UpdateAnnouncementInput,
} from '../validators/announcement.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import {
  evaluateAnnouncementReadEligibility,
  getDefinedChangedFields,
  isAnnouncementVisibleToSubject,
} from './communicationRules.ts';
import { createNotificationsForAudience } from './notifications.service.ts';
import {
  canManageAnnouncementOrNotice,
  canPublishAnnouncement,
  normalizeDepartment,
  type PermissionSubject,
} from './permissions.ts';
import type { UserRole } from './userProjection.ts';

export { evaluateAnnouncementReadEligibility, isAnnouncementVisibleToSubject };

export interface PublicAnnouncement {
  id: number;
  authorId: number;
  author: { id: number; fullName: string; role: UserRole } | null;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  category: string;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  isPinned: boolean;
  publishedAt: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isRead: boolean;
  readAt: string | null;
  readCount: number | null;
  canManage: boolean;
}

export function buildVisibleAnnouncementsFilter(subject: PermissionSubject): SQL | undefined {
  if (subject.role === 'admin') return undefined;

  const deptNorm = normalizeDepartment(subject.department);
  const deptMatch = deptNorm
    ? sql`(${announcements.targetDepartment} IS NULL OR lower(regexp_replace(btrim(${announcements.targetDepartment}), '\s+', ' ', 'g')) = ${deptNorm})`
    : sql`${announcements.targetDepartment} IS NULL`;

  const yearMatch =
    subject.graduationYear !== null
      ? sql`(${announcements.targetGraduationYear} IS NULL OR ${announcements.targetGraduationYear} = ${subject.graduationYear})`
      : sql`${announcements.targetGraduationYear} IS NULL`;

  return sql`(${announcements.authorId} = ${subject.id} OR (${deptMatch} AND ${yearMatch}))`;
}

async function fetchAuthorSummaries(authorIds: number[]) {
  const uniqueIds = [...new Set(authorIds)];
  const map = new Map<number, { id: number; fullName: string; role: UserRole }>();
  if (uniqueIds.length === 0) return map;

  const rows = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      role: users.role,
    })
    .from(users)
    .where(inArray(users.id, uniqueIds));

  for (const row of rows) {
    map.set(row.id, row);
  }
  return map;
}

export async function hydrateAnnouncements(
  subject: PermissionSubject,
  rows: Array<typeof announcements.$inferSelect>,
): Promise<PublicAnnouncement[]> {
  if (rows.length === 0) return [];

  const announcementIds = rows.map((r) => r.id);
  const manageableIds = rows
    .filter((r) => canManageAnnouncementOrNotice(subject, r.authorId))
    .map((r) => r.id);

  const [authors, myReads, readCounts] = await Promise.all([
    fetchAuthorSummaries(rows.map((r) => r.authorId)),
    db
      .select()
      .from(announcementReads)
      .where(
        and(
          inArray(announcementReads.announcementId, announcementIds),
          eq(announcementReads.userId, subject.id),
        ),
      ),
    manageableIds.length > 0
      ? db
          .select({
            announcementId: announcementReads.announcementId,
            total: count(),
          })
          .from(announcementReads)
          .where(inArray(announcementReads.announcementId, manageableIds))
          .groupBy(announcementReads.announcementId)
      : Promise.resolve([]),
  ]);

  const myReadMap = new Map(myReads.map((r) => [r.announcementId, r]));
  const readCountMap = new Map(readCounts.map((c) => [c.announcementId, Number(c.total ?? 0)]));

  return rows.map((row) => {
    const canManage = canManageAnnouncementOrNotice(subject, row.authorId);
    const myRead = myReadMap.get(row.id);
    return {
      id: row.id,
      authorId: row.authorId,
      author: authors.get(row.authorId) ?? null,
      title: row.title,
      titleTe: row.titleTe ?? null,
      body: row.body,
      bodyTe: row.bodyTe ?? null,
      category: row.category,
      targetDepartment: row.targetDepartment ?? null,
      targetGraduationYear: row.targetGraduationYear ?? null,
      isPinned: row.isPinned,
      publishedAt: row.publishedAt.toISOString(),
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      isRead: Boolean(myRead),
      readAt: myRead ? myRead.readAt.toISOString() : null,
      readCount: canManage ? (readCountMap.get(row.id) ?? 0) : null,
      canManage,
    };
  });
}

export async function listAnnouncements(
  subject: PermissionSubject,
  query: ListAnnouncementsQuery,
): Promise<{
  announcements: PublicAnnouncement[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const now = new Date();
  const conditions: SQL[] = [];
  const visibility = buildVisibleAnnouncementsFilter(subject);
  if (visibility) conditions.push(visibility);

  // Prevent non-admins/non-authors from discovering future-scheduled announcements on any tab.
  if (subject.role !== 'admin') {
    conditions.push(or(eq(announcements.authorId, subject.id), lte(announcements.publishedAt, now))!);
  }

  if (query.status === 'active') {
    conditions.push(isNull(announcements.archivedAt));
  } else if (query.status === 'archived') {
    conditions.push(isNotNull(announcements.archivedAt));
  }

  if (query.category) {
    conditions.push(eq(announcements.category, query.category));
  }

  if (query.pinnedOnly) {
    conditions.push(eq(announcements.isPinned, true));
  }

  if (query.unreadOnly) {
    conditions.push(
      sql`NOT EXISTS (
        SELECT 1 FROM ${announcementReads}
        WHERE ${announcementReads.announcementId} = ${announcements.id}
          AND ${announcementReads.userId} = ${subject.id}
      )`,
    );
  }

  if (query.search) {
    const pattern = `%${escapeLikePattern(query.search)}%`;
    conditions.push(
      or(
        ilike(announcements.title, pattern),
        ilike(announcements.body, pattern),
        ilike(announcements.titleTe, pattern),
        ilike(announcements.bodyTe, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(announcements).where(whereClause),
    db
      .select()
      .from(announcements)
      .where(whereClause)
      .orderBy(desc(announcements.isPinned), desc(announcements.publishedAt), desc(announcements.id))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    announcements: await hydrateAnnouncements(subject, rows),
    pagination: { page: query.page, pageSize: query.pageSize, total, totalPages },
  };
}

export async function getAnnouncementById(
  subject: PermissionSubject,
  announcementId: number,
): Promise<PublicAnnouncement> {
  const [row] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1);

  if (!row || !isAnnouncementVisibleToSubject(subject, row, new Date())) {
    throw new AppError('Announcement not found.', 404, 'ANNOUNCEMENT_NOT_FOUND');
  }

  const [hydrated] = await hydrateAnnouncements(subject, [row]);
  return hydrated;
}

export async function createAnnouncement(
  actor: PermissionSubject,
  input: CreateAnnouncementInput,
  auditCtx: AuditRequestContext,
): Promise<{ announcement: PublicAnnouncement; notifiedCount: number }> {
  const policy = canPublishAnnouncement(actor, input.targetDepartment);
  if (!policy.allowed) {
    throw new AppError(policy.message, 403, policy.code);
  }

  const now = new Date();
  const publishedAt = input.publishedAt ?? now;
  const isScheduledForFuture = publishedAt.getTime() > now.getTime();

  const result = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(announcements)
      .values({
        authorId: actor.id,
        title: input.title,
        titleTe: input.titleTe ?? null,
        body: input.body,
        bodyTe: input.bodyTe ?? null,
        category: input.category,
        targetDepartment: policy.effectiveTargetDepartment,
        targetGraduationYear: input.targetGraduationYear ?? null,
        isPinned: input.isPinned,
        publishedAt,
      })
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'announcement.published',
      resourceType: 'announcement',
      resourceId: String(created.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        category: created.category,
        isPinned: created.isPinned,
        targetDepartment: created.targetDepartment,
        targetGraduationYear: created.targetGraduationYear,
        scheduledForFuture: isScheduledForFuture,
      },
    });

    // Do not leak future-scheduled announcement content via notifications before publishedAt.
    const notifiedCount = isScheduledForFuture
      ? 0
      : await createNotificationsForAudience(tx, {
          type: 'announcement',
          title: created.title,
          titleTe: created.titleTe,
          body: created.body,
          bodyTe: created.bodyTe,
          linkPath: `/announcements?id=${created.id}`,
          sourceType: 'announcement',
          sourceId: created.id,
          targetDepartment: created.targetDepartment,
          targetGraduationYear: created.targetGraduationYear,
          excludeUserId: actor.id,
        });

    return { created, notifiedCount };
  });

  const [announcement] = await hydrateAnnouncements(actor, [result.created]);
  return { announcement, notifiedCount: result.notifiedCount };
}

export async function updateAnnouncement(
  actor: PermissionSubject,
  announcementId: number,
  input: UpdateAnnouncementInput,
  auditCtx: AuditRequestContext,
): Promise<PublicAnnouncement> {
  const updatedRow = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(announcements)
      .where(eq(announcements.id, announcementId))
      .limit(1);

    if (!existing) {
      throw new AppError('Announcement not found.', 404, 'ANNOUNCEMENT_NOT_FOUND');
    }

    if (!canManageAnnouncementOrNotice(actor, existing.authorId)) {
      throw new AppError(
        'Only administrators or the announcement author may update this announcement.',
        403,
        'ANNOUNCEMENT_MANAGE_FORBIDDEN',
      );
    }

    if (existing.archivedAt) {
      throw new AppError(
        'Archived announcements cannot be edited.',
        409,
        'ANNOUNCEMENT_ARCHIVED',
      );
    }

    let effectiveDept = existing.targetDepartment;
    if (input.targetDepartment !== undefined) {
      const policy = canPublishAnnouncement(actor, input.targetDepartment);
      if (!policy.allowed) {
        throw new AppError(policy.message, 403, policy.code);
      }
      effectiveDept = policy.effectiveTargetDepartment;
    }

    const [updated] = await tx
      .update(announcements)
      .set({
        title: input.title ?? existing.title,
        titleTe: input.titleTe !== undefined ? input.titleTe : existing.titleTe,
        body: input.body ?? existing.body,
        bodyTe: input.bodyTe !== undefined ? input.bodyTe : existing.bodyTe,
        category: input.category ?? existing.category,
        targetDepartment: effectiveDept,
        targetGraduationYear:
          input.targetGraduationYear !== undefined
            ? input.targetGraduationYear
            : existing.targetGraduationYear,
        isPinned: input.isPinned ?? existing.isPinned,
        publishedAt: input.publishedAt ?? existing.publishedAt,
        updatedAt: new Date(),
      })
      .where(eq(announcements.id, announcementId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'announcement.updated',
      resourceType: 'announcement',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        changedFields: getDefinedChangedFields(input as Record<string, unknown>),
        category: updated.category,
        targetDepartment: updated.targetDepartment,
        targetGraduationYear: updated.targetGraduationYear,
      },
    });

    return updated;
  });

  const [hydrated] = await hydrateAnnouncements(actor, [updatedRow]);
  return hydrated;
}

export async function archiveAnnouncement(
  actor: PermissionSubject,
  announcementId: number,
  auditCtx: AuditRequestContext,
): Promise<PublicAnnouncement> {
  const archivedRow = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(announcements)
      .where(eq(announcements.id, announcementId))
      .limit(1);

    if (!existing) {
      throw new AppError('Announcement not found.', 404, 'ANNOUNCEMENT_NOT_FOUND');
    }

    if (!canManageAnnouncementOrNotice(actor, existing.authorId)) {
      throw new AppError(
        'Only administrators or the announcement author may archive this announcement.',
        403,
        'ANNOUNCEMENT_MANAGE_FORBIDDEN',
      );
    }

    if (existing.archivedAt) {
      return existing;
    }

    const now = new Date();
    const [updated] = await tx
      .update(announcements)
      .set({ archivedAt: now, isPinned: false, updatedAt: now })
      .where(eq(announcements.id, announcementId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'announcement.archived',
      resourceType: 'announcement',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        category: updated.category,
        targetDepartment: updated.targetDepartment,
      },
    });

    return updated;
  });

  const [hydrated] = await hydrateAnnouncements(actor, [archivedRow]);
  return hydrated;
}

export async function markAnnouncementRead(
  actor: PermissionSubject,
  announcementId: number,
): Promise<{ announcementId: number; readAt: string; alreadyRead: boolean }> {
  const now = new Date();
  const [row] = await db
    .select()
    .from(announcements)
    .where(eq(announcements.id, announcementId))
    .limit(1);

  if (!row) {
    throw new AppError('Announcement not found.', 404, 'ANNOUNCEMENT_NOT_FOUND');
  }

  const eligibility = evaluateAnnouncementReadEligibility(actor, row, now);
  if (!eligibility.allowed) {
    throw new AppError(eligibility.message, eligibility.statusCode, eligibility.code);
  }

  const inserted = await db
    .insert(announcementReads)
    .values({
      announcementId,
      userId: actor.id,
      readAt: now,
    })
    .onConflictDoNothing()
    .returning();

  if (inserted.length > 0) {
    return {
      announcementId,
      readAt: inserted[0].readAt.toISOString(),
      alreadyRead: false,
    };
  }

  const [existingRead] = await db
    .select()
    .from(announcementReads)
    .where(
      and(
        eq(announcementReads.announcementId, announcementId),
        eq(announcementReads.userId, actor.id),
      ),
    )
    .limit(1);

  return {
    announcementId,
    readAt: existingRead ? existingRead.readAt.toISOString() : now.toISOString(),
    alreadyRead: true,
  };
}
