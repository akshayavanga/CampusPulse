import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  isNull,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  activities,
  communities,
  communityPosts,
  memberships,
  users,
} from '../../src/db/schema.ts';
import { isPgUniqueViolation } from '../db/errors.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { escapeLikePattern } from '../validators/admin.validators.ts';
import type {
  CreateCommunityInput,
  CreateCommunityPostInput,
  ListCommunitiesQuery,
  ReviewCommunityInput,
  UpdateCommunityInput,
} from '../validators/communities.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { createNotificationsForUsers } from './notifications.service.ts';
import {
  canManageCommunity,
  isAdmin,
  isFaculty,
  type PermissionSubject,
} from './permissions.ts';
import type { UserRole } from './userProjection.ts';

export type CommunityApprovalStatus = 'pending' | 'approved' | 'rejected';
export type MembershipRole = 'member' | 'moderator' | 'lead';

export interface PublicCommunity {
  id: number;
  slug: string;
  name: string;
  nameTe: string | null;
  description: string;
  descriptionTe: string | null;
  category: string;
  isPublic: boolean;
  isActive: boolean;
  approvalStatus: CommunityApprovalStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdById: number;
  facultyAdvisorId: number | null;
  memberCount: number;
  myRole: MembershipRole | null;
  isMember: boolean;
  canManage: boolean;
  canReview: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PublicCommunityPost {
  id: number;
  communityId: number;
  authorId: number;
  author: { id: number; fullName: string; role: UserRole } | null;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  canManage: boolean;
}

function slugifyName(name: string): string {
  const base = name
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base.length >= 2 ? base : `club-${Date.now().toString(36)}`;
}

async function getMemberCountMap(communityIds: number[]): Promise<Map<number, number>> {
  const map = new Map<number, number>();
  if (communityIds.length === 0) return map;
  const rows = await db
    .select({ communityId: memberships.communityId, total: count() })
    .from(memberships)
    .where(inArray(memberships.communityId, communityIds))
    .groupBy(memberships.communityId);
  for (const row of rows) {
    map.set(row.communityId, Number(row.total ?? 0));
  }
  return map;
}

async function getMyRoleMap(userId: number, communityIds: number[]): Promise<Map<number, MembershipRole>> {
  const map = new Map<number, MembershipRole>();
  if (communityIds.length === 0) return map;
  const rows = await db
    .select({ communityId: memberships.communityId, role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), inArray(memberships.communityId, communityIds)));
  for (const row of rows) {
    map.set(row.communityId, row.role);
  }
  return map;
}

function toPublicCommunity(
  subject: PermissionSubject,
  row: typeof communities.$inferSelect,
  memberCount: number,
  myRole: MembershipRole | null,
): PublicCommunity {
  const canManage = canManageCommunity(subject, {
    createdById: row.createdById,
    facultyAdvisorId: row.facultyAdvisorId,
    membershipRole: myRole,
  });
  const canReview = isAdmin(subject) || isFaculty(subject);

  return {
    id: row.id,
    slug: row.slug,
    name: row.name,
    nameTe: row.nameTe ?? null,
    description: row.description,
    descriptionTe: row.descriptionTe ?? null,
    category: row.category,
    isPublic: row.isPublic,
    isActive: row.isActive,
    approvalStatus: row.approvalStatus,
    reviewNote: row.reviewNote ?? null,
    reviewedAt: row.reviewedAt ? row.reviewedAt.toISOString() : null,
    createdById: row.createdById,
    facultyAdvisorId: row.facultyAdvisorId,
    memberCount,
    myRole,
    isMember: myRole !== null,
    canManage,
    canReview,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

export async function listCommunities(
  subject: PermissionSubject,
  query: ListCommunitiesQuery,
) {
  const canReviewAll = isAdmin(subject) || isFaculty(subject);
  const conditions: SQL[] = [];

  if (query.mineOnly) {
    conditions.push(
      or(
        eq(communities.createdById, subject.id),
        eq(communities.facultyAdvisorId, subject.id),
        sql`EXISTS (
          SELECT 1 FROM ${memberships}
          WHERE ${memberships.communityId} = ${communities.id}
            AND ${memberships.userId} = ${subject.id}
        )`,
      )!,
    );
  } else if (canReviewAll) {
    if (query.approvalStatus && query.approvalStatus !== 'all') {
      conditions.push(eq(communities.approvalStatus, query.approvalStatus));
    }
    if (!isAdmin(subject)) {
      conditions.push(eq(communities.isActive, true));
    }
  } else {
    // Students & organizers see approved active public clubs plus clubs they created or belong to.
    if (query.approvalStatus === 'pending' || query.approvalStatus === 'rejected') {
      conditions.push(
        and(
          eq(communities.approvalStatus, query.approvalStatus),
          eq(communities.createdById, subject.id),
        )!,
      );
    } else {
      conditions.push(
        or(
          and(
            eq(communities.approvalStatus, 'approved'),
            eq(communities.isActive, true),
            eq(communities.isPublic, true),
          ),
          eq(communities.createdById, subject.id),
          sql`EXISTS (
            SELECT 1 FROM ${memberships}
            WHERE ${memberships.communityId} = ${communities.id}
              AND ${memberships.userId} = ${subject.id}
          )`,
        )!,
      );
    }
  }

  if (query.category?.trim()) {
    conditions.push(ilike(communities.category, escapeLikePattern(query.category.trim())));
  }

  if (query.search?.trim()) {
    const pattern = `%${escapeLikePattern(query.search.trim())}%`;
    conditions.push(
      or(
        ilike(communities.name, pattern),
        ilike(communities.description, pattern),
        ilike(communities.category, pattern),
        ilike(communities.nameTe, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(communities).where(whereClause),
    db
      .select()
      .from(communities)
      .where(whereClause)
      .orderBy(desc(communities.createdAt), asc(communities.name))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const ids = rows.map((r) => r.id);
  const [memberCounts, myRoles] = await Promise.all([
    getMemberCountMap(ids),
    getMyRoleMap(subject.id, ids),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  return {
    communities: rows.map((r) =>
      toPublicCommunity(subject, r, memberCounts.get(r.id) ?? 0, myRoles.get(r.id) ?? null),
    ),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
    },
  };
}

export async function getCommunityById(subject: PermissionSubject, communityId: number) {
  const [row] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, communityId))
    .limit(1);

  if (!row) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  const [memberCounts, myRoles] = await Promise.all([
    getMemberCountMap([row.id]),
    getMyRoleMap(subject.id, [row.id]),
  ]);
  const myRole = myRoles.get(row.id) ?? null;
  const canSeeUnapproved =
    isAdmin(subject) ||
    isFaculty(subject) ||
    row.createdById === subject.id ||
    myRole !== null;

  if (row.approvalStatus !== 'approved' && !canSeeUnapproved) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  if ((!row.isPublic || !row.isActive) && !isAdmin(subject) && row.createdById !== subject.id && myRole === null && row.facultyAdvisorId !== subject.id) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  const recentEvents = await db
    .select({
      id: activities.id,
      title: activities.title,
      titleTe: activities.titleTe,
      location: activities.location,
      startsAt: activities.startsAt,
      endsAt: activities.endsAt,
      status: activities.status,
      capacity: activities.capacity,
    })
    .from(activities)
    .where(and(eq(activities.communityId, row.id), eq(activities.status, 'published')))
    .orderBy(asc(activities.startsAt))
    .limit(5);

  return {
    community: toPublicCommunity(subject, row, memberCounts.get(row.id) ?? 0, myRole),
    events: recentEvents.map((e) => ({
      id: e.id,
      title: e.title,
      titleTe: e.titleTe ?? null,
      location: e.location,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      status: e.status,
      capacity: e.capacity,
    })),
  };
}

export async function createCommunity(
  actor: PermissionSubject,
  input: CreateCommunityInput,
  auditCtx: AuditRequestContext,
): Promise<PublicCommunity> {
  // Admin and Faculty created clubs are approved immediately; Student/Organizer proposals await review.
  const isAutoApproved = isAdmin(actor) || isFaculty(actor);
  const approvalStatus: CommunityApprovalStatus = isAutoApproved ? 'approved' : 'pending';
  const baseSlug = input.slug || slugifyName(input.name);
  const advisorId = input.facultyAdvisorId ?? (isFaculty(actor) ? actor.id : null);

  if (advisorId !== null) {
    const [advisor] = await db
      .select({ id: users.id, role: users.role, isActive: users.isActive })
      .from(users)
      .where(eq(users.id, advisorId))
      .limit(1);
    if (!advisor || !advisor.isActive || (advisor.role !== 'faculty' && advisor.role !== 'admin')) {
      throw new AppError(
        'Faculty advisor must be an active faculty or administrator account.',
        400,
        'INVALID_ADVISOR',
      );
    }
  }

  try {
    const created = await db.transaction(async (tx) => {
      const [row] = await tx
        .insert(communities)
        .values({
          slug: baseSlug,
          name: input.name,
          nameTe: input.nameTe ?? null,
          description: input.description,
          descriptionTe: input.descriptionTe ?? null,
          category: input.category,
          isPublic: input.isPublic,
          isActive: true,
          approvalStatus,
          reviewedById: isAutoApproved ? actor.id : null,
          reviewedAt: isAutoApproved ? new Date() : null,
          createdById: actor.id,
          facultyAdvisorId: advisorId,
        })
        .returning();

      // Creator automatically becomes club lead.
      await tx.insert(memberships).values({
        userId: actor.id,
        communityId: row.id,
        role: 'lead',
      });

      await recordAuditEvent(tx, {
        actorUserId: actor.id,
        action: 'community.created',
        resourceType: 'community',
        resourceId: String(row.id),
        requestId: auditCtx.requestId,
        ipAddress: auditCtx.ipAddress,
        metadata: {
          slug: row.slug,
          category: row.category,
          approvalStatus,
        },
      });

      if (!isAutoApproved) {
        const reviewers = await tx
          .select({ id: users.id })
          .from(users)
          .where(and(eq(users.isActive, true), inArray(users.role, ['admin', 'faculty'])));
        await createNotificationsForUsers(
          tx,
          reviewers.map((r) => r.id),
          {
            type: 'system',
            title: `New club pending approval: ${row.name}`,
            titleTe: row.nameTe ? `ఆమోదం కోసం కొత్త క్లబ్: ${row.nameTe}` : null,
            body: `Submitted in category "${row.category}". Review it from the Communities page.`,
            linkPath: '/communities?tab=pending',
            sourceType: 'community',
            sourceId: row.id,
            excludeUserId: actor.id,
          },
        );
      }

      return row;
    });

    return toPublicCommunity(actor, created, 1, 'lead');
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isPgUniqueViolation(error)) {
      throw new AppError(
        'A club with this slug already exists. Choose a different name or custom slug.',
        409,
        'COMMUNITY_SLUG_TAKEN',
      );
    }
    throw error;
  }
}

export async function updateCommunity(
  actor: PermissionSubject,
  communityId: number,
  input: UpdateCommunityInput,
  auditCtx: AuditRequestContext,
): Promise<PublicCommunity> {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);

    if (!existing) {
      throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
    }

    const [myMembership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    const canManage = canManageCommunity(actor, {
      createdById: existing.createdById,
      facultyAdvisorId: existing.facultyAdvisorId,
      membershipRole: myMembership?.role ?? null,
    });

    if (!canManage) {
      throw new AppError('You do not have permission to edit this club.', 403, 'COMMUNITY_MANAGE_FORBIDDEN');
    }

    const [updated] = await tx
      .update(communities)
      .set({
        name: input.name ?? existing.name,
        nameTe: input.nameTe !== undefined ? input.nameTe : existing.nameTe,
        description: input.description ?? existing.description,
        descriptionTe: input.descriptionTe !== undefined ? input.descriptionTe : existing.descriptionTe,
        category: input.category ?? existing.category,
        isPublic: input.isPublic ?? existing.isPublic,
        isActive: input.isActive !== undefined && isAdmin(actor) ? input.isActive : existing.isActive,
        facultyAdvisorId:
          input.facultyAdvisorId !== undefined && (isAdmin(actor) || isFaculty(actor))
            ? input.facultyAdvisorId
            : existing.facultyAdvisorId,
        updatedAt: new Date(),
      })
      .where(eq(communities.id, communityId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'community.updated',
      resourceType: 'community',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { category: updated.category },
    });

    const [{ total }] = await tx
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.communityId, communityId));

    return toPublicCommunity(actor, updated, Number(total ?? 0), myMembership?.role ?? null);
  });
}

export async function reviewCommunity(
  actor: PermissionSubject,
  communityId: number,
  input: ReviewCommunityInput,
  auditCtx: AuditRequestContext,
): Promise<PublicCommunity> {
  if (!isAdmin(actor) && !isFaculty(actor)) {
    throw new AppError('Only administrators and faculty may review club proposals.', 403, 'INSUFFICIENT_ROLE');
  }

  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .for('update')
      .limit(1);

    if (!existing) {
      throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
    }

    const now = new Date();
    const [updated] = await tx
      .update(communities)
      .set({
        approvalStatus: input.decision,
        reviewedById: actor.id,
        reviewedAt: now,
        reviewNote: input.reviewNote ?? null,
        updatedAt: now,
      })
      .where(eq(communities.id, communityId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      targetUserId: existing.createdById,
      action: input.decision === 'approved' ? 'community.approved' : 'community.rejected',
      resourceType: 'community',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        decision: input.decision,
        reviewNote: input.reviewNote ?? null,
      },
    });

    await createNotificationsForUsers(tx, [existing.createdById], {
      type: 'system',
      title:
        input.decision === 'approved'
          ? `Club approved: ${updated.name}`
          : `Club proposal rejected: ${updated.name}`,
      body:
        input.reviewNote?.trim() ||
        (input.decision === 'approved'
          ? 'Your club is now live and open for students to join.'
          : 'Your club proposal was not approved.'),
      linkPath: `/communities?id=${updated.id}`,
      sourceType: 'community',
      sourceId: updated.id,
      excludeUserId: actor.id,
    });

    const [{ total }] = await tx
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.communityId, communityId));
    const [myMembership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    return toPublicCommunity(actor, updated, Number(total ?? 0), myMembership?.role ?? null);
  });
}

export async function joinCommunity(
  actor: PermissionSubject,
  communityId: number,
): Promise<{ communityId: number; role: MembershipRole; memberCount: number }> {
  return await db.transaction(async (tx) => {
    const [comm] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);

    if (!comm || !comm.isActive || comm.approvalStatus !== 'approved') {
      throw new AppError('This club is not open for joining.', 404, 'COMMUNITY_NOT_AVAILABLE');
    }

    if (!comm.isPublic && !isAdmin(actor) && !isFaculty(actor)) {
      throw new AppError('This club is private and requires a club lead to add you.', 403, 'COMMUNITY_PRIVATE');
    }

    const [existing] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    let role: MembershipRole = existing?.role ?? 'member';
    if (!existing) {
      await tx.insert(memberships).values({
        userId: actor.id,
        communityId,
        role: 'member',
      });
      role = 'member';
    }

    const [{ total }] = await tx
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.communityId, communityId));

    return { communityId, role, memberCount: Number(total ?? 0) };
  });
}

export async function leaveCommunity(
  actor: PermissionSubject,
  communityId: number,
): Promise<{ communityId: number; left: boolean; memberCount: number }> {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    if (!existing) {
      throw new AppError('You are not a member of this club.', 404, 'MEMBERSHIP_NOT_FOUND');
    }

    if (existing.role === 'lead') {
      const [{ total: leadCount }] = await tx
        .select({ total: count() })
        .from(memberships)
        .where(and(eq(memberships.communityId, communityId), eq(memberships.role, 'lead')));
      if (Number(leadCount) <= 1) {
        throw new AppError(
          'Promote another member to Lead before leaving this club.',
          409,
          'LAST_LEAD_PROTECTION',
        );
      }
    }

    await tx
      .delete(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)));

    const [{ total }] = await tx
      .select({ total: count() })
      .from(memberships)
      .where(eq(memberships.communityId, communityId));

    return { communityId, left: true, memberCount: Number(total ?? 0) };
  });
}

export async function listCommunityMembers(actor: PermissionSubject, communityId: number) {
  const [comm] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, communityId))
    .limit(1);
  if (!comm) {
    throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');
  }

  const [myMembership] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
    .limit(1);

  const canManage = canManageCommunity(actor, {
    createdById: comm.createdById,
    facultyAdvisorId: comm.facultyAdvisorId,
    membershipRole: myMembership?.role ?? null,
  });

  if (!comm.isPublic && !myMembership && !canManage) {
    throw new AppError('You do not have access to this club member list.', 403, 'FORBIDDEN');
  }

  const rows = await db
    .select({
      userId: memberships.userId,
      role: memberships.role,
      joinedAt: memberships.joinedAt,
      fullName: users.fullName,
      department: users.department,
      graduationYear: users.graduationYear,
      userRole: users.role,
    })
    .from(memberships)
    .innerJoin(users, eq(memberships.userId, users.id))
    .where(eq(memberships.communityId, communityId))
    .orderBy(asc(memberships.role), asc(users.fullName));

  return {
    canManage,
    members: rows.map((r) => ({
      userId: r.userId,
      fullName: r.fullName,
      department: r.department ?? null,
      graduationYear: r.graduationYear ?? null,
      accountRole: r.userRole,
      clubRole: r.role,
      joinedAt: r.joinedAt.toISOString(),
    })),
  };
}

export async function updateMemberRole(
  actor: PermissionSubject,
  communityId: number,
  targetUserId: number,
  nextRole: MembershipRole,
  auditCtx: AuditRequestContext,
) {
  return await db.transaction(async (tx) => {
    const [comm] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');

    const [myMembership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    if (
      !canManageCommunity(actor, {
        createdById: comm.createdById,
        facultyAdvisorId: comm.facultyAdvisorId,
        membershipRole: myMembership?.role ?? null,
      })
    ) {
      throw new AppError('You do not have permission to manage club members.', 403, 'FORBIDDEN');
    }

    const [target] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, targetUserId)))
      .limit(1);
    if (!target) throw new AppError('Club member not found.', 404, 'MEMBERSHIP_NOT_FOUND');

    if (target.role === 'lead' && nextRole !== 'lead') {
      const [{ total: leadCount }] = await tx
        .select({ total: count() })
        .from(memberships)
        .where(and(eq(memberships.communityId, communityId), eq(memberships.role, 'lead')));
      if (Number(leadCount) <= 1) {
        throw new AppError('A club must keep at least one Lead.', 409, 'LAST_LEAD_PROTECTION');
      }
    }

    const [updated] = await tx
      .update(memberships)
      .set({ role: nextRole })
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, targetUserId)))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      targetUserId,
      action: 'community.updated',
      resourceType: 'membership',
      resourceId: `${communityId}:${targetUserId}`,
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { communityId, previousRole: target.role, newRole: nextRole },
    });

    return { communityId, userId: targetUserId, clubRole: updated.role };
  });
}

export async function removeCommunityMember(
  actor: PermissionSubject,
  communityId: number,
  targetUserId: number,
  auditCtx: AuditRequestContext,
) {
  return await db.transaction(async (tx) => {
    const [comm] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');

    const [myMembership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    if (
      !canManageCommunity(actor, {
        createdById: comm.createdById,
        facultyAdvisorId: comm.facultyAdvisorId,
        membershipRole: myMembership?.role ?? null,
      })
    ) {
      throw new AppError('You do not have permission to remove club members.', 403, 'FORBIDDEN');
    }

    const [target] = await tx
      .select()
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, targetUserId)))
      .limit(1);
    if (!target) throw new AppError('Club member not found.', 404, 'MEMBERSHIP_NOT_FOUND');

    if (target.role === 'lead') {
      const [{ total: leadCount }] = await tx
        .select({ total: count() })
        .from(memberships)
        .where(and(eq(memberships.communityId, communityId), eq(memberships.role, 'lead')));
      if (Number(leadCount) <= 1) {
        throw new AppError('Cannot remove the last club Lead.', 409, 'LAST_LEAD_PROTECTION');
      }
    }

    await tx
      .delete(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, targetUserId)));

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      targetUserId,
      action: 'community.updated',
      resourceType: 'membership',
      resourceId: `${communityId}:${targetUserId}`,
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { communityId, removedRole: target.role },
    });

    return { communityId, userId: targetUserId, removed: true };
  });
}

// ---------------------------------------------------------------------------
// Community Posts (Club Feed replacing club WhatsApp groups)
// ---------------------------------------------------------------------------

export async function listCommunityPosts(
  actor: PermissionSubject,
  communityId: number,
): Promise<{ posts: PublicCommunityPost[]; canPost: boolean }> {
  const [comm] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, communityId))
    .limit(1);
  if (!comm) throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');

  const [myMembership] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
    .limit(1);

  const canManage = canManageCommunity(actor, {
    createdById: comm.createdById,
    facultyAdvisorId: comm.facultyAdvisorId,
    membershipRole: myMembership?.role ?? null,
  });

  if (!comm.isPublic && !myMembership && !canManage && !isAdmin(actor)) {
    throw new AppError('Join this club to view its posts.', 403, 'FORBIDDEN');
  }

  const canPost =
    canManage || myMembership?.role === 'moderator' || (comm.facultyAdvisorId === actor.id && isFaculty(actor));

  const rows = await db
    .select()
    .from(communityPosts)
    .where(and(eq(communityPosts.communityId, communityId), isNull(communityPosts.archivedAt)))
    .orderBy(desc(communityPosts.isPinned), desc(communityPosts.createdAt), desc(communityPosts.id))
    .limit(50);

  const authorIds = [...new Set(rows.map((r) => r.authorId))];
  const authorRows =
    authorIds.length > 0
      ? await db
          .select({ id: users.id, fullName: users.fullName, role: users.role })
          .from(users)
          .where(inArray(users.id, authorIds))
      : [];
  const authorMap = new Map(authorRows.map((u) => [u.id, u]));

  return {
    canPost,
    posts: rows.map((row) => ({
      id: row.id,
      communityId: row.communityId,
      authorId: row.authorId,
      author: authorMap.get(row.authorId) ?? null,
      title: row.title,
      titleTe: row.titleTe ?? null,
      body: row.body,
      bodyTe: row.bodyTe ?? null,
      isPinned: row.isPinned,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      canManage: canManage || row.authorId === actor.id,
    })),
  };
}

export async function createCommunityPost(
  actor: PermissionSubject,
  communityId: number,
  input: CreateCommunityPostInput,
): Promise<PublicCommunityPost> {
  return await db.transaction(async (tx) => {
    const [comm] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, communityId))
      .limit(1);
    if (!comm) throw new AppError('Community not found.', 404, 'COMMUNITY_NOT_FOUND');

    const [myMembership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
      .limit(1);

    const canManage = canManageCommunity(actor, {
      createdById: comm.createdById,
      facultyAdvisorId: comm.facultyAdvisorId,
      membershipRole: myMembership?.role ?? null,
    });

    if (!canManage && myMembership?.role !== 'moderator') {
      throw new AppError(
        'Only club leads, moderators, faculty advisors, or admins can publish club posts.',
        403,
        'POST_FORBIDDEN',
      );
    }

    const [created] = await tx
      .insert(communityPosts)
      .values({
        communityId,
        authorId: actor.id,
        title: input.title,
        titleTe: input.titleTe ?? null,
        body: input.body,
        bodyTe: input.bodyTe ?? null,
        isPinned: input.isPinned,
      })
      .returning();

    const members = await tx
      .select({ userId: memberships.userId })
      .from(memberships)
      .where(eq(memberships.communityId, communityId));

    await createNotificationsForUsers(
      tx,
      members.map((m) => m.userId),
      {
        type: 'announcement',
        title: `[${comm.name}] ${created.title}`,
        titleTe: created.titleTe ? `[${comm.nameTe ?? comm.name}] ${created.titleTe}` : null,
        body: created.body,
        bodyTe: created.bodyTe,
        linkPath: `/communities?id=${communityId}`,
        sourceType: 'community_post',
        sourceId: created.id,
        excludeUserId: actor.id,
      },
    );

    const [author] = await tx
      .select({ id: users.id, fullName: users.fullName, role: users.role })
      .from(users)
      .where(eq(users.id, actor.id))
      .limit(1);

    return {
      id: created.id,
      communityId: created.communityId,
      authorId: created.authorId,
      author: author ?? null,
      title: created.title,
      titleTe: created.titleTe ?? null,
      body: created.body,
      bodyTe: created.bodyTe ?? null,
      isPinned: created.isPinned,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
      canManage: true,
    };
  });
}

export async function archiveCommunityPost(
  actor: PermissionSubject,
  communityId: number,
  postId: number,
) {
  const [post] = await db
    .select()
    .from(communityPosts)
    .where(and(eq(communityPosts.id, postId), eq(communityPosts.communityId, communityId)))
    .limit(1);
  if (!post) throw new AppError('Post not found.', 404, 'POST_NOT_FOUND');

  const [comm] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, communityId))
    .limit(1);
  const [myMembership] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.communityId, communityId), eq(memberships.userId, actor.id)))
    .limit(1);

  const canManage =
    post.authorId === actor.id ||
    (comm
      ? canManageCommunity(actor, {
          createdById: comm.createdById,
          facultyAdvisorId: comm.facultyAdvisorId,
          membershipRole: myMembership?.role ?? null,
        })
      : isAdmin(actor));

  if (!canManage) {
    throw new AppError('You do not have permission to remove this post.', 403, 'FORBIDDEN');
  }

  await db
    .update(communityPosts)
    .set({ archivedAt: new Date(), isPinned: false })
    .where(eq(communityPosts.id, postId));

  return { archivedId: postId };
}
