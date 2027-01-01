import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  activities,
  communities,
  memberships,
  registrations,
  users,
} from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { escapeLikePattern } from '../validators/admin.validators.ts';
import type {
  CreateEventInput,
  ListEventsQuery,
  UpdateEventInput,
} from '../validators/events.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { createNotificationsForUsers } from './notifications.service.ts';
import {
  canCreateEvent,
  canManageEventAndAttendance,
  isAdmin,
  matchesTargetScope,
  normalizeDepartment,
  type PermissionSubject,
} from './permissions.ts';

export type ActivityStatus = 'draft' | 'published' | 'cancelled' | 'completed';
export type RegistrationStatus = 'registered' | 'waitlisted' | 'cancelled' | 'attended';

/**
 * Neutralizes spreadsheet formula injection (CWE-1236) and formats RFC-4180 CSV cells.
 */
export function escapeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const neutralized = /^[=+\-@\t\r]/.test(raw) ? `'${raw}` : raw;
  if (/[",\r\n]/.test(neutralized)) {
    return `"${neutralized.replace(/"/g, '""')}"`;
  }
  return neutralized;
}

export interface PublicEvent {
  id: number;
  communityId: number;
  community: { id: number; name: string; nameTe: string | null; slug: string };
  createdById: number;
  title: string;
  titleTe: string | null;
  description: string;
  descriptionTe: string | null;
  location: string;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  status: ActivityStatus;
  registeredCount: number;
  waitlistedCount: number;
  attendedCount: number;
  myRegistrationStatus: RegistrationStatus | null;
  canManage: boolean;
  createdAt: string;
  updatedAt: string;
}

async function getMyMembershipRole(userId: number, communityId: number) {
  const [row] = await db
    .select({ role: memberships.role })
    .from(memberships)
    .where(and(eq(memberships.userId, userId), eq(memberships.communityId, communityId)))
    .limit(1);
  return row?.role ?? null;
}

export async function listEvents(subject: PermissionSubject, query: ListEventsQuery) {
  const now = new Date();
  const conditions: SQL[] = [];

  if (query.communityId) {
    conditions.push(eq(activities.communityId, query.communityId));
  }

  if (query.registeredOnly) {
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM ${registrations}
        WHERE ${registrations.activityId} = ${activities.id}
          AND ${registrations.userId} = ${subject.id}
          AND ${registrations.status} IN ('registered', 'waitlisted', 'attended')
      )`,
    );
  }

  // Find communities the user leads/moderates/advises for draft/managed visibility.
  const myMemberships = isAdmin(subject)
    ? []
    : await db
        .select({ communityId: memberships.communityId, role: memberships.role })
        .from(memberships)
        .where(
          and(
            eq(memberships.userId, subject.id),
            inArray(memberships.role, ['lead', 'moderator']),
          ),
        );
  const managedCommIds = myMemberships.map((m) => m.communityId);

  if (query.managedOnly && !isAdmin(subject)) {
    conditions.push(
      or(
        eq(activities.createdById, subject.id),
        managedCommIds.length > 0 ? inArray(activities.communityId, managedCommIds) : sql`false`,
        eq(communities.facultyAdvisorId, subject.id),
      )!,
    );
  }

  if (query.status === 'upcoming') {
    conditions.push(eq(activities.status, 'published'));
    conditions.push(gt(activities.endsAt, now));
  } else if (query.status === 'past') {
    conditions.push(or(eq(activities.status, 'completed'), lte(activities.endsAt, now))!);
  } else if (query.status === 'draft') {
    conditions.push(eq(activities.status, 'draft'));
    if (!isAdmin(subject)) {
      conditions.push(
        or(
          eq(activities.createdById, subject.id),
          managedCommIds.length > 0 ? inArray(activities.communityId, managedCommIds) : sql`false`,
          eq(communities.facultyAdvisorId, subject.id),
        )!,
      );
    }
  } else if (query.status === 'cancelled') {
    conditions.push(eq(activities.status, 'cancelled'));
  } else if (!isAdmin(subject) && !query.managedOnly) {
    // Non-admins viewing 'all' never see drafts created by other teams.
    conditions.push(
      or(
        sql`${activities.status} <> 'draft'`,
        eq(activities.createdById, subject.id),
        managedCommIds.length > 0 ? inArray(activities.communityId, managedCommIds) : sql`false`,
        eq(communities.facultyAdvisorId, subject.id),
      )!,
    );
  }

  if (!isAdmin(subject) && !query.managedOnly && !query.registeredOnly) {
    const deptNorm = normalizeDepartment(subject.department);
    const deptMatch = deptNorm
      ? sql`(${activities.targetDepartment} IS NULL OR lower(regexp_replace(btrim(${activities.targetDepartment}), '\s+', ' ', 'g')) = ${deptNorm})`
      : sql`${activities.targetDepartment} IS NULL`;
    const yearMatch =
      subject.graduationYear !== null
        ? sql`(${activities.targetGraduationYear} IS NULL OR ${activities.targetGraduationYear} = ${subject.graduationYear})`
        : sql`${activities.targetGraduationYear} IS NULL`;

    conditions.push(
      or(
        eq(activities.createdById, subject.id),
        managedCommIds.length > 0 ? inArray(activities.communityId, managedCommIds) : sql`false`,
        eq(communities.facultyAdvisorId, subject.id),
        and(deptMatch, yearMatch),
        sql`EXISTS (
          SELECT 1 FROM ${registrations}
          WHERE ${registrations.activityId} = ${activities.id}
            AND ${registrations.userId} = ${subject.id}
        )`,
      )!,
    );
  }

  if (query.search?.trim()) {
    const pattern = `%${escapeLikePattern(query.search.trim())}%`;
    conditions.push(
      or(
        ilike(activities.title, pattern),
        ilike(activities.description, pattern),
        ilike(activities.location, pattern),
        ilike(communities.name, pattern),
        ilike(activities.titleTe, pattern),
      )!,
    );
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db
      .select({ total: count() })
      .from(activities)
      .innerJoin(communities, eq(activities.communityId, communities.id))
      .where(whereClause),
    db
      .select({
        event: activities,
        commId: communities.id,
        commName: communities.name,
        commNameTe: communities.nameTe,
        commSlug: communities.slug,
        commCreatedById: communities.createdById,
        commAdvisorId: communities.facultyAdvisorId,
      })
      .from(activities)
      .innerJoin(communities, eq(activities.communityId, communities.id))
      .where(whereClause)
      .orderBy(
        query.status === 'past' ? desc(activities.startsAt) : asc(activities.startsAt),
        desc(activities.id),
      )
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const eventIds = rows.map((r) => r.event.id);
  const memberRoleMap = new Map(myMemberships.map((m) => [m.communityId, m.role]));

  const [aggRows, myRegs] = await Promise.all([
    eventIds.length > 0
      ? db
          .select({
            activityId: registrations.activityId,
            status: registrations.status,
            total: count(),
          })
          .from(registrations)
          .where(inArray(registrations.activityId, eventIds))
          .groupBy(registrations.activityId, registrations.status)
      : Promise.resolve([]),
    eventIds.length > 0
      ? db
          .select({ activityId: registrations.activityId, status: registrations.status })
          .from(registrations)
          .where(and(inArray(registrations.activityId, eventIds), eq(registrations.userId, subject.id)))
      : Promise.resolve([]),
  ]);

  const countsMap = new Map<number, { registered: number; waitlisted: number; attended: number }>();
  for (const row of aggRows) {
    const entry = countsMap.get(row.activityId) ?? { registered: 0, waitlisted: 0, attended: 0 };
    const n = Number(row.total ?? 0);
    if (row.status === 'registered') entry.registered = n;
    else if (row.status === 'waitlisted') entry.waitlisted = n;
    else if (row.status === 'attended') entry.attended = n;
    countsMap.set(row.activityId, entry);
  }
  const myRegMap = new Map(myRegs.map((r) => [r.activityId, r.status]));

  const total = Number(countRows[0]?.total ?? 0);
  return {
    events: rows.map((r) => {
      const c = countsMap.get(r.event.id) ?? { registered: 0, waitlisted: 0, attended: 0 };
      const canManage = canManageEventAndAttendance(subject, r.event.createdById, {
        createdById: r.commCreatedById,
        facultyAdvisorId: r.commAdvisorId,
        membershipRole: memberRoleMap.get(r.commId) ?? null,
      });
      return {
        id: r.event.id,
        communityId: r.event.communityId,
        community: {
          id: r.commId,
          name: r.commName,
          nameTe: r.commNameTe ?? null,
          slug: r.commSlug,
        },
        createdById: r.event.createdById,
        title: r.event.title,
        titleTe: r.event.titleTe ?? null,
        description: r.event.description,
        descriptionTe: r.event.descriptionTe ?? null,
        location: r.event.location,
        targetDepartment: r.event.targetDepartment ?? null,
        targetGraduationYear: r.event.targetGraduationYear ?? null,
        startsAt: r.event.startsAt.toISOString(),
        endsAt: r.event.endsAt.toISOString(),
        capacity: r.event.capacity,
        status: r.event.status,
        registeredCount: c.registered + c.attended,
        waitlistedCount: c.waitlisted,
        attendedCount: c.attended,
        myRegistrationStatus: myRegMap.get(r.event.id) ?? null,
        canManage,
        createdAt: r.event.createdAt.toISOString(),
        updatedAt: r.event.updatedAt.toISOString(),
      } satisfies PublicEvent;
    }),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
    },
  };
}

export async function createEvent(
  actor: PermissionSubject,
  input: CreateEventInput,
  auditCtx: AuditRequestContext,
): Promise<PublicEvent> {
  return await db.transaction(async (tx) => {
    const [comm] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, input.communityId))
      .limit(1);

    if (!comm || !comm.isActive) {
      throw new AppError('Selected club does not exist or is inactive.', 404, 'COMMUNITY_NOT_FOUND');
    }

    if (comm.approvalStatus !== 'approved') {
      throw new AppError(
        'Events can only be created under an approved club.',
        409,
        'COMMUNITY_NOT_APPROVED',
      );
    }

    const [myMembership] = await tx
      .select({ role: memberships.role })
      .from(memberships)
      .where(and(eq(memberships.communityId, comm.id), eq(memberships.userId, actor.id)))
      .limit(1);

    if (
      !canCreateEvent(actor, {
        createdById: comm.createdById,
        facultyAdvisorId: comm.facultyAdvisorId,
        membershipRole: myMembership?.role ?? null,
      })
    ) {
      throw new AppError(
        'Only club leads, moderators, faculty advisors, or admins can create events for this club.',
        403,
        'EVENT_CREATE_FORBIDDEN',
      );
    }

    const [created] = await tx
      .insert(activities)
      .values({
        communityId: comm.id,
        createdById: actor.id,
        title: input.title,
        titleTe: input.titleTe ?? null,
        description: input.description,
        descriptionTe: input.descriptionTe ?? null,
        location: input.location,
        targetDepartment: input.targetDepartment ?? null,
        targetGraduationYear: input.targetGraduationYear ?? null,
        startsAt: input.startsAt,
        endsAt: input.endsAt,
        capacity: input.capacity ?? null,
        status: input.status,
      })
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'event.created',
      resourceType: 'event',
      resourceId: String(created.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { communityId: comm.id, status: created.status, capacity: created.capacity },
    });

    if (created.status === 'published') {
      const memberRows = await tx
        .select({ userId: memberships.userId })
        .from(memberships)
        .where(eq(memberships.communityId, comm.id));

      await createNotificationsForUsers(
        tx,
        memberRows.map((m) => m.userId),
        {
          type: 'event',
          title: `New event: ${created.title}`,
          titleTe: created.titleTe ? `కొత్త ఈవెంట్: ${created.titleTe}` : null,
          body: `${comm.name} · ${created.location}`,
          linkPath: `/events?id=${created.id}`,
          sourceType: 'event',
          sourceId: created.id,
          excludeUserId: actor.id,
        },
      );
    }

    return {
      id: created.id,
      communityId: comm.id,
      community: { id: comm.id, name: comm.name, nameTe: comm.nameTe ?? null, slug: comm.slug },
      createdById: created.createdById,
      title: created.title,
      titleTe: created.titleTe ?? null,
      description: created.description,
      descriptionTe: created.descriptionTe ?? null,
      location: created.location,
      targetDepartment: created.targetDepartment ?? null,
      targetGraduationYear: created.targetGraduationYear ?? null,
      startsAt: created.startsAt.toISOString(),
      endsAt: created.endsAt.toISOString(),
      capacity: created.capacity,
      status: created.status,
      registeredCount: 0,
      waitlistedCount: 0,
      attendedCount: 0,
      myRegistrationStatus: null,
      canManage: true,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  });
}

export async function updateEvent(
  actor: PermissionSubject,
  eventId: number,
  input: UpdateEventInput,
  auditCtx: AuditRequestContext,
) {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(activities)
      .where(eq(activities.id, eventId))
      .for('update')
      .limit(1);
    if (!existing) throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');

    const [comm] = await tx
      .select()
      .from(communities)
      .where(eq(communities.id, existing.communityId))
      .limit(1);
    if (!comm) throw new AppError('Event community not found.', 404, 'COMMUNITY_NOT_FOUND');

    const myRole = await getMyMembershipRole(actor.id, comm.id);
    if (
      !canManageEventAndAttendance(actor, existing.createdById, {
        createdById: comm.createdById,
        facultyAdvisorId: comm.facultyAdvisorId,
        membershipRole: myRole,
      })
    ) {
      throw new AppError('You do not have permission to edit this event.', 403, 'EVENT_MANAGE_FORBIDDEN');
    }

    const nextStarts = input.startsAt ?? existing.startsAt;
    const nextEnds = input.endsAt ?? existing.endsAt;
    if (nextEnds.getTime() <= nextStarts.getTime()) {
      throw new AppError('End time must be after start time.', 400, 'INVALID_TIME_RANGE');
    }

    const [updated] = await tx
      .update(activities)
      .set({
        title: input.title ?? existing.title,
        titleTe: input.titleTe !== undefined ? input.titleTe : existing.titleTe,
        description: input.description ?? existing.description,
        descriptionTe: input.descriptionTe !== undefined ? input.descriptionTe : existing.descriptionTe,
        location: input.location ?? existing.location,
        targetDepartment:
          input.targetDepartment !== undefined ? input.targetDepartment : existing.targetDepartment,
        targetGraduationYear:
          input.targetGraduationYear !== undefined
            ? input.targetGraduationYear
            : existing.targetGraduationYear,
        startsAt: nextStarts,
        endsAt: nextEnds,
        capacity: input.capacity !== undefined ? input.capacity : existing.capacity,
        status: input.status ?? existing.status,
        updatedAt: new Date(),
      })
      .where(eq(activities.id, eventId))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: input.status === 'cancelled' ? 'event.cancelled' : 'event.updated',
      resourceType: 'event',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { status: updated.status },
    });

    if (existing.status !== 'cancelled' && updated.status === 'cancelled') {
      const regUsers = await tx
        .select({ userId: registrations.userId })
        .from(registrations)
        .where(
          and(
            eq(registrations.activityId, eventId),
            inArray(registrations.status, ['registered', 'waitlisted']),
          ),
        );
      await createNotificationsForUsers(
        tx,
        regUsers.map((r) => r.userId),
        {
          type: 'event',
          title: `Event cancelled: ${updated.title}`,
          body: `${comm.name} has cancelled this event.`,
          linkPath: `/events?id=${updated.id}`,
          sourceType: 'event',
          sourceId: updated.id,
          excludeUserId: actor.id,
        },
      );
    }

    return updated;
  });
}

export async function registerForEvent(
  actor: PermissionSubject,
  eventId: number,
): Promise<{ activityId: number; status: RegistrationStatus; registeredCount: number; waitlistedCount: number }> {
  return await db.transaction(async (tx) => {
    // Row lock serializes concurrent capacity checks so seats can never be overbooked.
    const [event] = await tx
      .select()
      .from(activities)
      .where(eq(activities.id, eventId))
      .for('update')
      .limit(1);

    if (!event || event.status !== 'published') {
      throw new AppError('This event is not open for registration.', 404, 'EVENT_NOT_OPEN');
    }

    if (event.endsAt.getTime() <= Date.now()) {
      throw new AppError('Registration is closed because this event has ended.', 409, 'EVENT_ENDED');
    }

    if (
      !matchesTargetScope(actor, {
        targetDepartment: event.targetDepartment,
        targetGraduationYear: event.targetGraduationYear,
      })
    ) {
      throw new AppError(
        'This event is restricted to a different department or graduation year.',
        403,
        'EVENT_SCOPE_FORBIDDEN',
      );
    }

    const [existing] = await tx
      .select()
      .from(registrations)
      .where(and(eq(registrations.activityId, eventId), eq(registrations.userId, actor.id)))
      .limit(1);

    if (existing && (existing.status === 'registered' || existing.status === 'attended' || existing.status === 'waitlisted')) {
      throw new AppError('You are already registered for this event.', 409, 'ALREADY_REGISTERED');
    }

    const [{ total: activeSeats }] = await tx
      .select({ total: count() })
      .from(registrations)
      .where(
        and(
          eq(registrations.activityId, eventId),
          inArray(registrations.status, ['registered', 'attended']),
        ),
      );

    const occupied = Number(activeSeats ?? 0);
    const assignedStatus: RegistrationStatus =
      event.capacity !== null && occupied >= event.capacity ? 'waitlisted' : 'registered';

    if (existing) {
      await tx
        .update(registrations)
        .set({
          status: assignedStatus,
          registeredAt: new Date(),
          attendanceMarkedAt: null,
          attendanceMarkedById: null,
          updatedAt: new Date(),
        })
        .where(eq(registrations.id, existing.id));
    } else {
      await tx.insert(registrations).values({
        activityId: eventId,
        userId: actor.id,
        status: assignedStatus,
      });
    }

    const agg = await tx
      .select({ status: registrations.status, total: count() })
      .from(registrations)
      .where(eq(registrations.activityId, eventId))
      .groupBy(registrations.status);

    let registeredCount = 0;
    let waitlistedCount = 0;
    for (const row of agg) {
      if (row.status === 'registered' || row.status === 'attended') registeredCount += Number(row.total);
      if (row.status === 'waitlisted') waitlistedCount += Number(row.total);
    }

    return { activityId: eventId, status: assignedStatus, registeredCount, waitlistedCount };
  });
}

export async function cancelEventRegistration(
  actor: PermissionSubject,
  eventId: number,
): Promise<{ activityId: number; status: 'cancelled'; promotedUserId: number | null }> {
  return await db.transaction(async (tx) => {
    const [event] = await tx
      .select()
      .from(activities)
      .where(eq(activities.id, eventId))
      .for('update')
      .limit(1);
    if (!event) throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');

    const [existing] = await tx
      .select()
      .from(registrations)
      .where(and(eq(registrations.activityId, eventId), eq(registrations.userId, actor.id)))
      .limit(1);

    if (!existing || existing.status === 'cancelled') {
      throw new AppError('No active registration found to cancel.', 404, 'REGISTRATION_NOT_FOUND');
    }

    if (existing.status === 'attended') {
      throw new AppError('Cannot cancel registration after attendance has been marked.', 409, 'ALREADY_ATTENDED');
    }

    const wasSeated = existing.status === 'registered';
    await tx
      .update(registrations)
      .set({ status: 'cancelled', updatedAt: new Date() })
      .where(eq(registrations.id, existing.id));

    let promotedUserId: number | null = null;
    if (wasSeated && event.status === 'published') {
      const [nextWaitlisted] = await tx
        .select()
        .from(registrations)
        .where(and(eq(registrations.activityId, eventId), eq(registrations.status, 'waitlisted')))
        .orderBy(asc(registrations.registeredAt), asc(registrations.id))
        .limit(1);

      if (nextWaitlisted) {
        await tx
          .update(registrations)
          .set({ status: 'registered', updatedAt: new Date() })
          .where(eq(registrations.id, nextWaitlisted.id));
        promotedUserId = nextWaitlisted.userId;

        await createNotificationsForUsers(tx, [promotedUserId], {
          type: 'event',
          title: `Seat confirmed: ${event.title}`,
          body: 'A seat opened up and you have been moved from the waitlist to Registered.',
          linkPath: `/events?id=${event.id}`,
          sourceType: 'event',
          sourceId: event.id,
        });
      }
    }

    return { activityId: eventId, status: 'cancelled', promotedUserId };
  });
}

async function assertCanManageEvent(actor: PermissionSubject, eventId: number) {
  const [event] = await db
    .select()
    .from(activities)
    .where(eq(activities.id, eventId))
    .limit(1);
  if (!event) throw new AppError('Event not found.', 404, 'EVENT_NOT_FOUND');

  const [comm] = await db
    .select()
    .from(communities)
    .where(eq(communities.id, event.communityId))
    .limit(1);
  if (!comm) throw new AppError('Event community not found.', 404, 'COMMUNITY_NOT_FOUND');

  const myRole = await getMyMembershipRole(actor.id, comm.id);
  if (
    !canManageEventAndAttendance(actor, event.createdById, {
      createdById: comm.createdById,
      facultyAdvisorId: comm.facultyAdvisorId,
      membershipRole: myRole,
    })
  ) {
    throw new AppError(
      'Only event organizers, club leads, advisors, or admins can view participants.',
      403,
      'EVENT_MANAGE_FORBIDDEN',
    );
  }
  return { event, comm };
}

export async function listEventRegistrations(actor: PermissionSubject, eventId: number) {
  const { event, comm } = await assertCanManageEvent(actor, eventId);

  const rows = await db
    .select({
      registrationId: registrations.id,
      userId: registrations.userId,
      status: registrations.status,
      registeredAt: registrations.registeredAt,
      attendanceMarkedAt: registrations.attendanceMarkedAt,
      fullName: users.fullName,
      email: users.email,
      department: users.department,
      graduationYear: users.graduationYear,
      studentId: users.studentId,
    })
    .from(registrations)
    .innerJoin(users, eq(registrations.userId, users.id))
    .where(eq(registrations.activityId, eventId))
    .orderBy(asc(registrations.registeredAt), asc(registrations.id));

  return {
    event: {
      id: event.id,
      title: event.title,
      communityName: comm.name,
      capacity: event.capacity,
      status: event.status,
    },
    registrations: rows.map((r) => ({
      registrationId: r.registrationId,
      userId: r.userId,
      fullName: r.fullName,
      email: r.email,
      studentId: r.studentId ?? null,
      department: r.department ?? null,
      graduationYear: r.graduationYear ?? null,
      status: r.status,
      registeredAt: r.registeredAt.toISOString(),
      attendanceMarkedAt: r.attendanceMarkedAt ? r.attendanceMarkedAt.toISOString() : null,
    })),
  };
}

export async function markEventAttendance(
  actor: PermissionSubject,
  eventId: number,
  targetUserId: number,
  status: 'attended' | 'registered',
  auditCtx: AuditRequestContext,
) {
  await assertCanManageEvent(actor, eventId);

  return await db.transaction(async (tx) => {
    const [reg] = await tx
      .select()
      .from(registrations)
      .where(and(eq(registrations.activityId, eventId), eq(registrations.userId, targetUserId)))
      .limit(1);

    if (!reg) {
      throw new AppError('Registration record not found.', 404, 'REGISTRATION_NOT_FOUND');
    }

    if (reg.status === 'cancelled' || reg.status === 'waitlisted') {
      throw new AppError(
        'Attendance can only be marked for registered participants.',
        409,
        'INVALID_REGISTRATION_STATE',
      );
    }

    const now = new Date();
    const [updated] = await tx
      .update(registrations)
      .set({
        status,
        attendanceMarkedAt: status === 'attended' ? now : null,
        attendanceMarkedById: status === 'attended' ? actor.id : null,
        updatedAt: now,
      })
      .where(eq(registrations.id, reg.id))
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      targetUserId,
      action: 'event.attendance_marked',
      resourceType: 'event',
      resourceId: String(eventId),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { registrationId: reg.id, status },
    });

    return {
      activityId: eventId,
      userId: targetUserId,
      status: updated.status,
      attendanceMarkedAt: updated.attendanceMarkedAt ? updated.attendanceMarkedAt.toISOString() : null,
    };
  });
}

export async function exportEventRegistrationsCsv(
  actor: PermissionSubject,
  eventId: number,
): Promise<{ filename: string; csv: string }> {
  const data = await listEventRegistrations(actor, eventId);
  const header = [
    'Full Name',
    'Email',
    'Student ID',
    'Department',
    'Graduation Year',
    'Status',
    'Registered At',
    'Attendance Marked At',
  ];

  const lines = [header.map(escapeCsvCell).join(',')];
  for (const r of data.registrations) {
    lines.push(
      [
        r.fullName,
        r.email,
        r.studentId ?? '',
        r.department ?? '',
        r.graduationYear ?? '',
        r.status,
        r.registeredAt,
        r.attendanceMarkedAt ?? '',
      ]
        .map(escapeCsvCell)
        .join(','),
    );
  }

  const safeSlug = data.event.title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || `event-${eventId}`;

  return {
    filename: `${safeSlug}-registrations.csv`,
    csv: lines.join('\r\n'),
  };
}
