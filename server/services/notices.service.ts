import { and, count, desc, eq, gt, ilike, inArray, isNotNull, isNull, lte, or, sql, type SQL } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { noticeAcknowledgements, notices, users } from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { escapeLikePattern } from '../validators/admin.validators.ts';
import type {
  CreateNoticeInput,
  ListNoticesQuery,
  UpdateNoticeInput,
} from '../validators/communication.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { createNotificationsForAudience } from './notifications.service.ts';
import {
  getDefinedChangedFields,
  isNoticeVisibleToSubject,
} from './communicationRules.ts';
import {
  canManageAnnouncementOrNotice,
  canPublishNotice,
  normalizeDepartment,
  type PermissionSubject,
} from './permissions.ts';
import type { UserRole } from './userProjection.ts';

export { getDefinedChangedFields, isNoticeVisibleToSubject };

export type NoticePriority = (typeof notices.$inferSelect)['priority'];

export interface PublicNotice {
  id: number;
  authorId: number;
  author: { id: number; fullName: string; role: UserRole } | null;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  priority: NoticePriority;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
  isPinned: boolean;
  requiresAcknowledgement: boolean;
  startsAt: string;
  expiresAt: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isExpired: boolean;
  isAcknowledged: boolean;
  acknowledgedAt: string | null;
  acknowledgementCount: number | null;
  canManage: boolean;
}

function buildVisibleNoticesFilter(subject: PermissionSubject): SQL | undefined {
  if (subject.role === 'admin') return undefined;

  const deptNorm = normalizeDepartment(subject.department);
  const deptMatch = deptNorm
    ? sql`(${notices.targetDepartment} IS NULL OR lower(regexp_replace(btrim(${notices.targetDepartment}), '\s+', ' ', 'g')) = ${deptNorm})`
    : sql`${notices.targetDepartment} IS NULL`;

  const yearMatch =
    subject.graduationYear !== null
      ? sql`(${notices.targetGraduationYear} IS NULL OR ${notices.targetGraduationYear} = ${subject.graduationYear})`
      : sql`${notices.targetGraduationYear} IS NULL`;

  const roleMatch = sql`(${notices.targetRole} IS NULL OR ${notices.targetRole} = ${subject.role})`;

  return sql`(${notices.authorId} = ${subject.id} OR (${deptMatch} AND ${yearMatch} AND ${roleMatch}))`;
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

async function hydrateNotices(
  subject: PermissionSubject,
  rows: Array<typeof notices.$inferSelect>,
): Promise<PublicNotice[]> {
  if (rows.length === 0) return [];

  const noticeIds = rows.map((r) => r.id);
  const manageableIds = rows
    .filter((r) => canManageAnnouncementOrNotice(subject, r.authorId))
    .map((r) => r.id);

  const [authors, myAcks, ackCounts] = await Promise.all([
    fetchAuthorSummaries(rows.map((r) => r.authorId)),
    db
      .select()
      .from(noticeAcknowledgements)
      .where(
        and(
          inArray(noticeAcknowledgements.noticeId, noticeIds),
          eq(noticeAcknowledgements.userId, subject.id),
        ),
      ),
    manageableIds.length > 0
      ? db
          .select({
            noticeId: noticeAcknowledgements.noticeId,
            total: count(),
          })
          .from(noticeAcknowledgements)
          .where(inArray(noticeAcknowledgements.noticeId, manageableIds))
          .groupBy(noticeAcknowledgements.noticeId)
      : Promise.resolve([]),
  ]);

  const myAckMap = new Map(myAcks.map((a) => [a.noticeId, a]));
  const ackCountMap = new Map(ackCounts.map((c) => [c.noticeId, Number(c.total ?? 0)]));
  const nowMs = Date.now();

  return rows.map((row) => {
    const canManage = canManageAnnouncementOrNotice(subject, row.authorId);
    const myAck = myAckMap.get(row.id);
    return {
      id: row.id,
      authorId: row.authorId,
      author: authors.get(row.authorId) ?? null,
      title: row.title,
      titleTe: row.titleTe ?? null,
      body: row.body,
      bodyTe: row.bodyTe ?? null,
      priority: row.priority,
      targetDepartment: row.targetDepartment ?? null,
      targetGraduationYear: row.targetGraduationYear ?? null,
      targetRole: row.targetRole ?? null,
      isPinned: row.isPinned,
      requiresAcknowledgement: row.requiresAcknowledgement,
      startsAt: row.startsAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      archivedAt: row.archivedAt ? row.archivedAt.toISOString() : null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      isExpired: row.expiresAt.getTime() <= nowMs,
      isAcknowledged: Boolean(myAck),
      acknowledgedAt: myAck ? myAck.acknowledgedAt.toISOString() : null,
      acknowledgementCount: canManage ? (ackCountMap.get(row.id) ?? 0) : null,
      canManage,
    };
  });
}

export async function listNotices(
  subject: PermissionSubject,
  query: ListNoticesQuery,
): Promise<{
  notices: PublicNotice[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const now = new Date();
  const conditions: SQL[] = [];
  const visibility = buildVisibleNoticesFilter(subject);
  if (visibility) conditions.push(visibility);

  // Ordinary targeted users must never view future-scheduled notices in any status tab.
  if (subject.role !== 'admin') {
    conditions.push(
      or(eq(notices.authorId, subject.id), lte(notices.startsAt, now)) as SQL,
    );
  }

  if (query.status === 'active') {
    conditions.push(isNull(notices.archivedAt));
    conditions.push(gt(notices.expiresAt, now));
  } else if (query.status === 'expired') {
    conditions.push(isNull(notices.archivedAt));
    conditions.push(lte(notices.expiresAt, now));
  } else if (query.status === 'archived') {
    conditions.push(isNotNull(notices.archivedAt));
  }

  if (query.priority) {
    conditions.push(eq(notices.priority, query.priority));
  }

  if (query.pinnedOnly) {
    conditions.push(eq(notices.isPinned, true));
  }

  if (query.search) {
    const pattern = `%${escapeLikePattern(query.search)}%`;
    conditions.push(
      or(
        ilike(notices.title, pattern),
        ilike(notices.body, pattern),
        ilike(notices.titleTe, pattern),
        ilike(notices.bodyTe, pattern),
      ) as SQL,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(notices).where(whereClause),
    db
      .select()
      .from(notices)
      .where(whereClause)
      .orderBy(desc(notices.isPinned), desc(notices.createdAt), desc(notices.id))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    notices: await hydrateNotices(subject, rows),
    pagination: { page: query.page, pageSize: query.pageSize, total, totalPages },
  };
}

export async function getNoticeById(
  subject: PermissionSubject,
  noticeId: number,
): Promise<PublicNotice> {
  const [row] = await db
    .select()
    .from(notices)
    .where(eq(notices.id, noticeId))
    .limit(1);

  if (!row) {
    throw new AppError('Notice not found.', 404, 'NOTICE_NOT_FOUND');
  }

  if (!isNoticeVisibleToSubject(subject, row, new Date())) {
    throw new AppError('You do not have permission to view this notice.', 403, 'NOTICE_ACCESS_DENIED');
  }

  const [hydrated] = await hydrateNotices(subject, [row]);
  return hydrated;
}

export async function createNotice(
  actor: PermissionSubject,
  input: CreateNoticeInput,
  auditCtx: AuditRequestContext,
): Promise<{ notice: PublicNotice; notifiedCount: number }> {
  const policy = canPublishNotice(actor, input.targetDepartment);
  if (!policy.allowed) {
    throw new AppError(policy.message, 403, policy.code);
  }

  const startsAt = input.startsAt ?? new Date();
  if (input.expiresAt.getTime() <= startsAt.getTime()) {
    throw new AppError('Expiry date/time must be after the start date/time.', 400, 'INVALID_EXPIRY');
  }

  const result = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(notices)
      .values({
        authorId: actor.id,
        title: input.title,
        titleTe: input.titleTe,
        body: input.body,
        bodyTe: input.bodyTe,
        priority: input.priority,
        targetDepartment: policy.effectiveTargetDepartment,
        targetGraduationYear: input.targetGraduationYear,
        targetRole: input.targetRole,
        isPinned: input.isPinned,
        requiresAcknowledgement: input.requiresAcknowledgement,
        startsAt,
        expiresAt: input.expiresAt,
      })
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'notice.published',
      resourceType: 'notice',
      resourceId: String(created.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        priority: created.priority,
        isPinned: created.isPinned,
        requiresAcknowledgement: created.requiresAcknowledgement,
        targetDepartment: created.targetDepartment,
        targetGraduationYear: created.targetGraduationYear,
        targetRole: created.targetRole,
      },
    });

    const notifiedCount = await createNotificationsForAudience(tx, {
      type: 'notice',
      title: created.title,
      titleTe: created.titleTe,
      body: created.body,
      bodyTe: created.bodyTe,
      linkPath: '/notices',
      sourceType: 'notice',
      sourceId: created.id,
      targetDepartment: created.targetDepartment,
      targetGraduationYear: created.targetGraduationYear,
      targetRole: created.targetRole,
      excludeUserId: actor.id,
    });

    return { created, notifiedCount };
  });

  const [notice] = await hydrateNotices(actor, [result.created]);
  return { notice, notifiedCount: result.notifiedCount };
}

export async function updateNotice(
  actor: PermissionSubject,
  noticeId: number,
  input: UpdateNoticeInput,
  auditCtx: AuditRequestContext,
): Promise<PublicNotice> {
  const updatedRow = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(notices)
      .where(eq(notices.id, noticeId))
      .limit(1);

    if (!existing) {
      throw new AppError('Notice not found.', 404, 'NOTICE_NOT_FOUND');
    }

    if (!canManageAnnouncementOrNotice(actor, existing.authorId)) {
      throw new AppError(
        'Only administrators or the notice author may update this notice.',
        403,
        'NOTICE_MANAGE_FORBIDDEN',
      );
    }

    if (existing.archivedAt) {
      throw new AppError(
        'Archived notices cannot be edited.',
        409,
        'NOTICE_ARCHIVED',
      );
    }

    let effectiveDept = existing.targetDepartment;
    if (input.targetDepartment !== undefined) {
      const policy = canPublishNotice(actor, input.targetDepartment);
      if (!policy.allowed) {
        throw new AppError(policy.message, 403, policy.code);
      }
      effectiveDept = policy.effectiveTargetDepartment;
    }

    const nextStartsAt = input.startsAt ?? existing.startsAt;
    const nextExpiresAt = input.expiresAt ?? existing.expiresAt;
    if (nextExpiresAt.getTime() <= nextStartsAt.getTime()) {
      throw new AppError('Expiry date/time must be after the start date/time.', 400, 'INVALID_EXPIRY');
    }

    const [updated] = await tx
      .update(notices)
      .set({
        title: input.title ?? existing.title,
        titleTe: input.titleTe !== undefined ? input.titleTe : existing.titleTe,
        body: input.body ?? existing.body,
        bodyTe: input.bodyTe !== undefined ? input.bodyTe : existing.bodyTe,
        priority: input.priority ?? existing.priority,
        targetDepartment: effectiveDept,
        targetGraduationYear:
          input.targetGraduationYear !== undefined
            ? input.targetGraduationYear
            : existing.targetGraduationYear,
        targetRole: input.targetRole !== undefined ? input.targetRole : existing.targetRole,
        isPinned: input.isPinned ?? existing.isPinned,
        requiresAcknowledgement:
          input.requiresAcknowledgement ?? existing.requiresAcknowledgement,
        startsAt: nextStartsAt,
        expiresAt: nextExpiresAt,
      })
      .where(eq(notices.id, noticeId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'notice.updated',
      resourceType: 'notice',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        changedFields: getDefinedChangedFields(input as Record<string, unknown>),
        priority: updated.priority,
        targetDepartment: updated.targetDepartment,
      },
    });

    return updated;
  });

  const [hydrated] = await hydrateNotices(actor, [updatedRow]);
  return hydrated;
}

export async function archiveNotice(
  actor: PermissionSubject,
  noticeId: number,
  auditCtx: AuditRequestContext,
): Promise<PublicNotice> {
  const archivedRow = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(notices)
      .where(eq(notices.id, noticeId))
      .limit(1);

    if (!existing) {
      throw new AppError('Notice not found.', 404, 'NOTICE_NOT_FOUND');
    }

    if (!canManageAnnouncementOrNotice(actor, existing.authorId)) {
      throw new AppError(
        'Only administrators or the notice author may archive this notice.',
        403,
        'NOTICE_MANAGE_FORBIDDEN',
      );
    }

    if (existing.archivedAt) {
      return existing;
    }

    const [updated] = await tx
      .update(notices)
      .set({ archivedAt: new Date(), isPinned: false })
      .where(eq(notices.id, noticeId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'notice.archived',
      resourceType: 'notice',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        priority: updated.priority,
        targetDepartment: updated.targetDepartment,
      },
    });

    return updated;
  });

  const [hydrated] = await hydrateNotices(actor, [archivedRow]);
  return hydrated;
}

export async function deleteNotice(
  actor: PermissionSubject,
  noticeId: number,
  auditCtx: AuditRequestContext,
): Promise<{ deletedId: number }> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(notices)
      .where(eq(notices.id, noticeId))
      .limit(1);

    if (!existing) {
      throw new AppError('Notice not found.', 404, 'NOTICE_NOT_FOUND');
    }

    if (!canManageAnnouncementOrNotice(actor, existing.authorId)) {
      throw new AppError(
        'Only administrators or the notice author may delete this notice.',
        403,
        'NOTICE_MANAGE_FORBIDDEN',
      );
    }

    await tx.delete(notices).where(eq(notices.id, noticeId));

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'notice.deleted',
      resourceType: 'notice',
      resourceId: String(existing.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        priority: existing.priority,
        targetDepartment: existing.targetDepartment,
      },
    });

    return { deletedId: existing.id };
  });
}

export async function acknowledgeNotice(
  actor: PermissionSubject,
  noticeId: number,
): Promise<{ noticeId: number; acknowledgedAt: string }> {
  const [notice] = await db
    .select()
    .from(notices)
    .where(eq(notices.id, noticeId))
    .limit(1);

  if (!notice) {
    throw new AppError('Notice not found.', 404, 'NOTICE_NOT_FOUND');
  }

  const now = new Date();
  if (!isNoticeVisibleToSubject(actor, notice, now)) {
    throw new AppError(
      'You do not have permission to acknowledge this notice.',
      403,
      'NOTICE_ACCESS_DENIED',
    );
  }

  if (notice.archivedAt) {
    throw new AppError('Archived notices cannot be acknowledged.', 409, 'NOTICE_ARCHIVED');
  }

  if (notice.startsAt.getTime() > now.getTime()) {
    throw new AppError('Scheduled notices cannot be acknowledged before they start.', 409, 'NOTICE_NOT_STARTED');
  }

  if (!notice.requiresAcknowledgement) {
    throw new AppError(
      'This notice does not require acknowledgement.',
      400,
      'ACKNOWLEDGEMENT_NOT_REQUIRED',
    );
  }

  if (notice.expiresAt.getTime() <= now.getTime()) {
    throw new AppError('Expired notices cannot be acknowledged.', 409, 'NOTICE_EXPIRED');
  }
  await db
    .insert(noticeAcknowledgements)
    .values({
      noticeId: notice.id,
      userId: actor.id,
      acknowledgedAt: now,
    })
    .onConflictDoNothing();

  const [saved] = await db
    .select()
    .from(noticeAcknowledgements)
    .where(
      and(
        eq(noticeAcknowledgements.noticeId, notice.id),
        eq(noticeAcknowledgements.userId, actor.id),
      ),
    )
    .limit(1);

  return {
    noticeId: notice.id,
    acknowledgedAt: (saved?.acknowledgedAt ?? now).toISOString(),
  };
}
