import {
  and,
  asc,
  count,
  desc,
  eq,
  gt,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  activities,
  alertAcknowledgements,
  announcementReads,
  announcements,
  auditLogs,
  communities,
  emergencyAlerts,
  memberships,
  noticeAcknowledgements,
  notices,
  notifications,
  registrations,
  users,
} from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { FacultyDashboardQuery } from '../validators/announcement.validators.ts';
import { sanitizeNotificationLinkPath } from '../validators/communication.validators.ts';
import { ALERT_SEVERITY_ORDER_SQL, calculateComplianceMetrics } from './alerts.service.ts';
import {
  buildVisibleAnnouncementsFilter,
  hydrateAnnouncements,
  type PublicAnnouncement,
} from './announcements.service.ts';
import { sanitizeAuditMetadata } from './auditSanitizer.ts';
import { computeCapacityUtilizationPercent } from './communicationRules.ts';
import { getUnreadNotificationCount } from './notifications.service.ts';
import {
  normalizeDepartment,
  resolveFacultyDashboardDepartment,
  type PermissionSubject,
} from './permissions.ts';
import type { UserRole } from './userProjection.ts';

function buildTargetMatchConditions(
  deptCol: SQL | typeof notices.targetDepartment | typeof emergencyAlerts.targetDepartment | typeof announcements.targetDepartment | typeof activities.targetDepartment,
  yearCol: typeof notices.targetGraduationYear | typeof emergencyAlerts.targetGraduationYear | typeof announcements.targetGraduationYear | typeof activities.targetGraduationYear,
  subject: PermissionSubject,
  roleCol?: typeof notices.targetRole | typeof emergencyAlerts.targetRole,
): SQL[] {
  const deptNorm = normalizeDepartment(subject.department);
  const deptMatch = deptNorm
    ? sql`(${deptCol} IS NULL OR lower(regexp_replace(btrim(${deptCol}), '\s+', ' ', 'g')) = ${deptNorm})`
    : sql`${deptCol} IS NULL`;

  const yearMatch =
    subject.graduationYear !== null
      ? sql`(${yearCol} IS NULL OR ${yearCol} = ${subject.graduationYear})`
      : sql`${yearCol} IS NULL`;

  const clauses: SQL[] = [deptMatch, yearMatch];
  if (roleCol) {
    clauses.push(sql`(${roleCol} IS NULL OR ${roleCol} = ${subject.role})`);
  }
  return clauses;
}

function buildDepartmentScopeCondition(
  deptCol:
    | typeof announcements.targetDepartment
    | typeof notices.targetDepartment
    | typeof emergencyAlerts.targetDepartment
    | typeof activities.targetDepartment,
  effectiveDepartment: string | null,
  includeOwnAuthorCol?: typeof announcements.authorId | typeof notices.authorId | typeof emergencyAlerts.createdById,
  subjectId?: number,
): SQL {
  const deptNorm = normalizeDepartment(effectiveDepartment);
  const deptClause = deptNorm
    ? sql`(${deptCol} IS NULL OR lower(regexp_replace(btrim(${deptCol}), '\s+', ' ', 'g')) = ${deptNorm})`
    : sql`${deptCol} IS NULL`;

  if (includeOwnAuthorCol && subjectId !== undefined) {
    return or(eq(includeOwnAuthorCol, subjectId), deptClause)!;
  }
  return deptClause;
}

async function countUnreadVisibleAnnouncements(subject: PermissionSubject, now: Date): Promise<number> {
  const conditions: SQL[] = [isNull(announcements.archivedAt)];
  const vis = buildVisibleAnnouncementsFilter(subject);
  if (vis) conditions.push(vis);
  if (subject.role !== 'admin') {
    conditions.push(or(eq(announcements.authorId, subject.id), lte(announcements.publishedAt, now))!);
  }
  conditions.push(
    sql`NOT EXISTS (
      SELECT 1 FROM ${announcementReads}
      WHERE ${announcementReads.announcementId} = ${announcements.id}
        AND ${announcementReads.userId} = ${subject.id}
    )`,
  );

  const [row] = await db
    .select({ total: count() })
    .from(announcements)
    .where(and(...conditions));
  return Number(row?.total ?? 0);
}

async function fetchPendingNoticeAcks(subject: PermissionSubject, now: Date, limit = 5) {
  const conditions: SQL[] = [
    isNull(notices.archivedAt),
    lte(notices.startsAt, now),
    gt(notices.expiresAt, now),
    eq(notices.requiresAcknowledgement, true),
    sql`NOT EXISTS (
      SELECT 1 FROM ${noticeAcknowledgements}
      WHERE ${noticeAcknowledgements.noticeId} = ${notices.id}
        AND ${noticeAcknowledgements.userId} = ${subject.id}
    )`,
  ];

  if (subject.role !== 'admin') {
    conditions.push(
      ...buildTargetMatchConditions(
        notices.targetDepartment,
        notices.targetGraduationYear,
        subject,
        notices.targetRole,
      ),
    );
  }

  const whereClause = and(...conditions);
  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(notices).where(whereClause),
    db
      .select({
        id: notices.id,
        title: notices.title,
        titleTe: notices.titleTe,
        priority: notices.priority,
        targetDepartment: notices.targetDepartment,
        expiresAt: notices.expiresAt,
      })
      .from(notices)
      .where(whereClause)
      .orderBy(desc(notices.isPinned), asc(notices.expiresAt), desc(notices.id))
      .limit(limit),
  ]);

  return {
    total: Number(countRows[0]?.total ?? 0),
    items: rows.map((r) => ({
      id: r.id,
      title: r.title,
      titleTe: r.titleTe ?? null,
      priority: r.priority,
      targetDepartment: r.targetDepartment ?? null,
      expiresAt: r.expiresAt.toISOString(),
    })),
  };
}

async function fetchPendingAlertAcks(subject: PermissionSubject, limit = 5) {
  const conditions: SQL[] = [
    eq(emergencyAlerts.status, 'active'),
    sql`NOT EXISTS (
      SELECT 1 FROM ${alertAcknowledgements}
      WHERE ${alertAcknowledgements.alertId} = ${emergencyAlerts.id}
        AND ${alertAcknowledgements.userId} = ${subject.id}
    )`,
  ];

  if (subject.role !== 'admin') {
    conditions.push(
      ...buildTargetMatchConditions(
        emergencyAlerts.targetDepartment,
        emergencyAlerts.targetGraduationYear,
        subject,
        emergencyAlerts.targetRole,
      ),
    );
  }

  const whereClause = and(...conditions);
  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(emergencyAlerts).where(whereClause),
    db
      .select({
        id: emergencyAlerts.id,
        title: emergencyAlerts.title,
        titleTe: emergencyAlerts.titleTe,
        severity: emergencyAlerts.severity,
        targetDepartment: emergencyAlerts.targetDepartment,
        createdAt: emergencyAlerts.createdAt,
      })
      .from(emergencyAlerts)
      .where(whereClause)
      .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
      .limit(limit),
  ]);

  return {
    total: Number(countRows[0]?.total ?? 0),
    items: rows.map((r) => ({
      id: r.id,
      title: r.title,
      titleTe: r.titleTe ?? null,
      severity: r.severity,
      targetDepartment: r.targetDepartment ?? null,
      createdAt: r.createdAt.toISOString(),
    })),
  };
}

async function fetchRecentNotifications(userId: number, limit = 5) {
  const rows = await db
    .select({
      id: notifications.id,
      type: notifications.type,
      title: notifications.title,
      titleTe: notifications.titleTe,
      body: notifications.body,
      bodyTe: notifications.bodyTe,
      linkPath: notifications.linkPath,
      sourceType: notifications.sourceType,
      sourceId: notifications.sourceId,
      readAt: notifications.readAt,
      createdAt: notifications.createdAt,
    })
    .from(notifications)
    .where(and(eq(notifications.userId, userId), isNull(notifications.archivedAt)))
    .orderBy(desc(notifications.createdAt), desc(notifications.id))
    .limit(limit);

  return rows.map((r) => ({
    id: r.id,
    type: r.type,
    title: r.title,
    titleTe: r.titleTe ?? null,
    body: r.body,
    bodyTe: r.bodyTe ?? null,
    linkPath: sanitizeNotificationLinkPath(r.linkPath),
    sourceType: r.sourceType ?? null,
    sourceId: r.sourceId ?? null,
    readAt: r.readAt ? r.readAt.toISOString() : null,
    createdAt: r.createdAt.toISOString(),
  }));
}

async function computeTargetedUserCount(target: {
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
}): Promise<{ total: number; conditions: SQL[] }> {
  const conditions: SQL[] = [eq(users.isActive, true)];
  const deptNorm = normalizeDepartment(target.targetDepartment);
  if (deptNorm !== null) {
    conditions.push(sql`lower(regexp_replace(btrim(${users.department}), '\s+', ' ', 'g')) = ${deptNorm}`);
  }
  if (target.targetGraduationYear !== null) {
    conditions.push(eq(users.graduationYear, target.targetGraduationYear));
  }
  if (target.targetRole !== null) {
    conditions.push(eq(users.role, target.targetRole));
  }
  const [row] = await db
    .select({ total: count() })
    .from(users)
    .where(and(...conditions));
  return { total: Number(row?.total ?? 0), conditions };
}

async function computeAlertCompliance(alert: {
  id: number;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
}) {
  const { total, conditions } = await computeTargetedUserCount(alert);
  const grouped = await db
    .select({
      status: alertAcknowledgements.status,
      total: count(),
    })
    .from(alertAcknowledgements)
    .innerJoin(users, eq(alertAcknowledgements.userId, users.id))
    .where(and(eq(alertAcknowledgements.alertId, alert.id), ...conditions))
    .groupBy(alertAcknowledgements.status);

  let safeCount = 0;
  let needHelpCount = 0;
  let acknowledgedCount = 0;
  for (const row of grouped) {
    const c = Number(row.total ?? 0);
    if (row.status === 'safe') safeCount = c;
    else if (row.status === 'need_help') needHelpCount = c;
    else if (row.status === 'acknowledged') acknowledgedCount = c;
  }

  return calculateComplianceMetrics(total, {
    safeCount,
    needHelpCount,
    acknowledgedCount,
  });
}

async function fetchRecentVisibleAnnouncements(
  subject: PermissionSubject,
  now: Date,
  limit = 5,
): Promise<PublicAnnouncement[]> {
  const conditions: SQL[] = [isNull(announcements.archivedAt)];
  const vis = buildVisibleAnnouncementsFilter(subject);
  if (vis) conditions.push(vis);
  if (subject.role !== 'admin') {
    conditions.push(or(eq(announcements.authorId, subject.id), lte(announcements.publishedAt, now))!);
  }

  const rows = await db
    .select()
    .from(announcements)
    .where(and(...conditions))
    .orderBy(desc(announcements.isPinned), desc(announcements.publishedAt), desc(announcements.id))
    .limit(limit);

  return hydrateAnnouncements(subject, rows);
}

// ---------------------------------------------------------------------------
// 1. Student Dashboard (student, organizer legacy home, admin)
// ---------------------------------------------------------------------------

export async function getStudentDashboard(subject: PermissionSubject) {
  const now = new Date();

  const noticeConditions: SQL[] = [
    isNull(notices.archivedAt),
    lte(notices.startsAt, now),
    gt(notices.expiresAt, now),
  ];
  if (subject.role !== 'admin') {
    noticeConditions.push(
      or(
        eq(notices.authorId, subject.id),
        and(
          ...buildTargetMatchConditions(
            notices.targetDepartment,
            notices.targetGraduationYear,
            subject,
            notices.targetRole,
          ),
        ),
      )!,
    );
  }

  const alertConditions: SQL[] = [eq(emergencyAlerts.status, 'active')];
  if (subject.role !== 'admin') {
    alertConditions.push(
      or(
        eq(emergencyAlerts.createdById, subject.id),
        and(
          ...buildTargetMatchConditions(
            emergencyAlerts.targetDepartment,
            emergencyAlerts.targetGraduationYear,
            subject,
            emergencyAlerts.targetRole,
          ),
        ),
      )!,
    );
  }

  const eventConditions: SQL[] = [eq(activities.status, 'published'), gt(activities.endsAt, now)];
  if (subject.role !== 'admin') {
    eventConditions.push(
      or(
        and(
          ...buildTargetMatchConditions(
            activities.targetDepartment,
            activities.targetGraduationYear,
            subject,
          ),
        ),
        sql`EXISTS (
          SELECT 1 FROM ${registrations}
          WHERE ${registrations.activityId} = ${activities.id}
            AND ${registrations.userId} = ${subject.id}
            AND ${registrations.status} IN ('registered', 'waitlisted', 'attended')
        )`,
      )!,
    );
  }

  const [
    recentAnnouncements,
    unreadAnnouncementsCount,
    noticeRows,
    activeAlertsCountRows,
    alertRows,
    pendingNoticeAcks,
    pendingAlertAcks,
    upcomingEventsCountRows,
    upcomingEventRows,
    unreadNotificationsCount,
    recentNotifications,
  ] = await Promise.all([
    fetchRecentVisibleAnnouncements(subject, now, 5),
    countUnreadVisibleAnnouncements(subject, now),
    db
      .select({
        id: notices.id,
        title: notices.title,
        titleTe: notices.titleTe,
        priority: notices.priority,
        isPinned: notices.isPinned,
        requiresAcknowledgement: notices.requiresAcknowledgement,
        targetDepartment: notices.targetDepartment,
        startsAt: notices.startsAt,
        expiresAt: notices.expiresAt,
      })
      .from(notices)
      .where(and(...noticeConditions))
      .orderBy(desc(notices.isPinned), desc(notices.startsAt), desc(notices.id))
      .limit(5),
    db.select({ total: count() }).from(emergencyAlerts).where(and(...alertConditions)),
    db
      .select({
        id: emergencyAlerts.id,
        title: emergencyAlerts.title,
        titleTe: emergencyAlerts.titleTe,
        message: emergencyAlerts.message,
        messageTe: emergencyAlerts.messageTe,
        severity: emergencyAlerts.severity,
        targetDepartment: emergencyAlerts.targetDepartment,
        createdAt: emergencyAlerts.createdAt,
      })
      .from(emergencyAlerts)
      .where(and(...alertConditions))
      .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
      .limit(5),
    fetchPendingNoticeAcks(subject, now, 5),
    fetchPendingAlertAcks(subject, 5),
    db.select({ total: count() }).from(activities).where(and(...eventConditions)),
    db
      .select({
        id: activities.id,
        title: activities.title,
        titleTe: activities.titleTe,
        location: activities.location,
        startsAt: activities.startsAt,
        endsAt: activities.endsAt,
        capacity: activities.capacity,
        communityId: communities.id,
        communityName: communities.name,
        communityNameTe: communities.nameTe,
        communitySlug: communities.slug,
      })
      .from(activities)
      .innerJoin(communities, eq(activities.communityId, communities.id))
      .where(and(...eventConditions))
      .orderBy(asc(activities.startsAt), asc(activities.id))
      .limit(5),
    getUnreadNotificationCount(subject.id),
    fetchRecentNotifications(subject.id, 5),
  ]);

  const noticeIds = noticeRows.map((n) => n.id);
  const eventIds = upcomingEventRows.map((e) => e.id);

  const [myNoticeAcks, myRegistrations, eventRegCounts] = await Promise.all([
    noticeIds.length > 0
      ? db
          .select({ noticeId: noticeAcknowledgements.noticeId, acknowledgedAt: noticeAcknowledgements.acknowledgedAt })
          .from(noticeAcknowledgements)
          .where(
            and(
              inArray(noticeAcknowledgements.noticeId, noticeIds),
              eq(noticeAcknowledgements.userId, subject.id),
            ),
          )
      : Promise.resolve([]),
    eventIds.length > 0
      ? db
          .select({ activityId: registrations.activityId, status: registrations.status })
          .from(registrations)
          .where(
            and(
              inArray(registrations.activityId, eventIds),
              eq(registrations.userId, subject.id),
            ),
          )
      : Promise.resolve([]),
    eventIds.length > 0
      ? db
          .select({ activityId: registrations.activityId, total: count() })
          .from(registrations)
          .where(
            and(
              inArray(registrations.activityId, eventIds),
              inArray(registrations.status, ['registered', 'attended']),
            ),
          )
          .groupBy(registrations.activityId)
      : Promise.resolve([]),
  ]);

  const ackMap = new Map(myNoticeAcks.map((a) => [a.noticeId, a.acknowledgedAt.toISOString()]));
  const myRegMap = new Map(myRegistrations.map((r) => [r.activityId, r.status]));
  const regCountMap = new Map(eventRegCounts.map((c) => [c.activityId, Number(c.total ?? 0)]));

  return {
    dashboard: 'student' as const,
    role: subject.role,
    profile: {
      id: subject.id,
      department: subject.department,
      graduationYear: subject.graduationYear,
    },
    unreadAnnouncementsCount,
    unreadNotificationsCount,
    activeAlertsCount: Number(activeAlertsCountRows[0]?.total ?? 0),
    upcomingEventsCount: Number(upcomingEventsCountRows[0]?.total ?? 0),
    announcements: recentAnnouncements,
    notices: noticeRows.map((n) => ({
      id: n.id,
      title: n.title,
      titleTe: n.titleTe ?? null,
      priority: n.priority,
      isPinned: n.isPinned,
      requiresAcknowledgement: n.requiresAcknowledgement,
      targetDepartment: n.targetDepartment ?? null,
      startsAt: n.startsAt.toISOString(),
      expiresAt: n.expiresAt.toISOString(),
      isAcknowledged: ackMap.has(n.id),
      acknowledgedAt: ackMap.get(n.id) ?? null,
    })),
    activeAlerts: alertRows.map((a) => ({
      id: a.id,
      title: a.title,
      titleTe: a.titleTe ?? null,
      message: a.message,
      messageTe: a.messageTe ?? null,
      severity: a.severity,
      targetDepartment: a.targetDepartment ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
    upcomingEvents: upcomingEventRows.map((e) => ({
      id: e.id,
      title: e.title,
      titleTe: e.titleTe ?? null,
      location: e.location,
      startsAt: e.startsAt.toISOString(),
      endsAt: e.endsAt.toISOString(),
      capacity: e.capacity,
      registeredCount: regCountMap.get(e.id) ?? 0,
      registrationStatus: myRegMap.get(e.id) ?? null,
      community: {
        id: e.communityId,
        slug: e.communitySlug,
        name: e.communityName,
        nameTe: e.communityNameTe ?? null,
      },
    })),
    pendingAcknowledgements: {
      noticesCount: pendingNoticeAcks.total,
      alertsCount: pendingAlertAcks.total,
      totalCount: pendingNoticeAcks.total + pendingAlertAcks.total,
      notices: pendingNoticeAcks.items,
      alerts: pendingAlertAcks.items,
    },
    recentNotifications,
    moduleAvailability: {
      announcements: 'available',
      notices: 'available',
      alerts: 'available',
      notifications: 'available',
      events: 'read_summary_only',
    },
  };
}

// ---------------------------------------------------------------------------
// 2. Organizer Dashboard (organizer, admin)
// ---------------------------------------------------------------------------

export async function getOrganizerDashboard(subject: PermissionSubject) {
  const now = new Date();
  const isAdminUser = subject.role === 'admin';

  // Identify communities managed by this organizer (creator, advisor, lead, or moderator); admins see all active.
  const membershipRows = isAdminUser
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

  const memberRoleMap = new Map(membershipRows.map((m) => [m.communityId, m.role]));
  const ledCommunityIds = membershipRows.map((m) => m.communityId);

  const communityCondition = isAdminUser
    ? eq(communities.isActive, true)
    : and(
        eq(communities.isActive, true),
        or(
          eq(communities.createdById, subject.id),
          eq(communities.facultyAdvisorId, subject.id),
          ledCommunityIds.length > 0 ? inArray(communities.id, ledCommunityIds) : sql`false`,
        )!,
      );

  const managedCommunities = await db
    .select({
      id: communities.id,
      slug: communities.slug,
      name: communities.name,
      nameTe: communities.nameTe,
      category: communities.category,
      isPublic: communities.isPublic,
      createdById: communities.createdById,
      facultyAdvisorId: communities.facultyAdvisorId,
    })
    .from(communities)
    .where(communityCondition)
    .orderBy(desc(communities.updatedAt), asc(communities.name));

  const managedCommunityIds = managedCommunities.map((c) => c.id);

  const managedEventCondition: SQL | undefined = isAdminUser
    ? undefined
    : or(
        eq(activities.createdById, subject.id),
        managedCommunityIds.length > 0
          ? inArray(activities.communityId, managedCommunityIds)
          : sql`false`,
      );

  const [
    memberCounts,
    eventRows,
    recentAnnouncements,
    unreadAnnouncementsCount,
    pendingNoticeAcks,
    pendingAlertAcks,
    unreadNotificationsCount,
  ] = await Promise.all([
    managedCommunityIds.length > 0
      ? db
          .select({ communityId: memberships.communityId, total: count() })
          .from(memberships)
          .where(inArray(memberships.communityId, managedCommunityIds))
          .groupBy(memberships.communityId)
      : Promise.resolve([]),
    db
      .select({
        id: activities.id,
        communityId: activities.communityId,
        title: activities.title,
        titleTe: activities.titleTe,
        location: activities.location,
        status: activities.status,
        startsAt: activities.startsAt,
        endsAt: activities.endsAt,
        capacity: activities.capacity,
      })
      .from(activities)
      .where(managedEventCondition)
      .orderBy(asc(activities.startsAt), desc(activities.id)),
    fetchRecentVisibleAnnouncements(subject, now, 5),
    countUnreadVisibleAnnouncements(subject, now),
    fetchPendingNoticeAcks(subject, now, 5),
    fetchPendingAlertAcks(subject, 5),
    getUnreadNotificationCount(subject.id),
  ]);

  const memberCountMap = new Map(memberCounts.map((m) => [m.communityId, Number(m.total ?? 0)]));
  const communityLookup = new Map(managedCommunities.map((c) => [c.id, c]));

  const eventIds = eventRows.map((e) => e.id);
  const regAggRows =
    eventIds.length > 0
      ? await db
          .select({
            activityId: registrations.activityId,
            status: registrations.status,
            total: count(),
          })
          .from(registrations)
          .where(inArray(registrations.activityId, eventIds))
          .groupBy(registrations.activityId, registrations.status)
      : [];

  const regByEvent = new Map<number, { registered: number; waitlisted: number; attended: number }>();
  let totalRegistered = 0;
  let totalWaitlisted = 0;
  let totalAttended = 0;

  for (const row of regAggRows) {
    const c = Number(row.total ?? 0);
    const entry = regByEvent.get(row.activityId) ?? { registered: 0, waitlisted: 0, attended: 0 };
    if (row.status === 'registered') {
      entry.registered = c;
      totalRegistered += c;
    } else if (row.status === 'waitlisted') {
      entry.waitlisted = c;
      totalWaitlisted += c;
    } else if (row.status === 'attended') {
      entry.attended = c;
      totalAttended += c;
    }
    regByEvent.set(row.activityId, entry);
  }

  let draftEvents = 0;
  let publishedEvents = 0;
  let upcomingEvents = 0;
  let cancelledEvents = 0;
  let completedEvents = 0;
  let totalCapacity = 0;
  let hasUnlimitedCapacityEvent = false;
  let upcomingEventsNeedingAttendanceCount = 0;

  for (const ev of eventRows) {
    if (ev.status === 'draft') draftEvents += 1;
    else if (ev.status === 'published') {
      publishedEvents += 1;
      if (ev.endsAt.getTime() > now.getTime()) upcomingEvents += 1;
      const counts = regByEvent.get(ev.id);
      if (ev.startsAt.getTime() <= now.getTime() && (counts?.registered ?? 0) > 0) {
        upcomingEventsNeedingAttendanceCount += 1;
      }
    } else if (ev.status === 'cancelled') cancelledEvents += 1;
    else if (ev.status === 'completed') completedEvents += 1;

    if (ev.status === 'published') {
      if (ev.capacity === null) hasUnlimitedCapacityEvent = true;
      else totalCapacity += ev.capacity;
    }
  }

  const publishedRegisteredTotal = eventRows
    .filter((ev) => ev.status === 'published')
    .reduce((sum, ev) => {
      const counts = regByEvent.get(ev.id);
      return sum + (counts?.registered ?? 0) + (counts?.attended ?? 0);
    }, 0);

  const upcomingManagedEvents = eventRows
    .filter((ev) => ev.status === 'draft' || (ev.status === 'published' && ev.endsAt.getTime() > now.getTime()))
    .slice(0, 6)
    .map((ev) => {
      const comm = communityLookup.get(ev.communityId);
      const counts = regByEvent.get(ev.id) ?? { registered: 0, waitlisted: 0, attended: 0 };
      return {
        id: ev.id,
        title: ev.title,
        titleTe: ev.titleTe ?? null,
        location: ev.location,
        status: ev.status,
        startsAt: ev.startsAt.toISOString(),
        endsAt: ev.endsAt.toISOString(),
        capacity: ev.capacity,
        registeredCount: counts.registered + counts.attended,
        waitlistedCount: counts.waitlisted,
        attendedCount: counts.attended,
        community: comm
          ? { id: comm.id, slug: comm.slug, name: comm.name, nameTe: comm.nameTe ?? null }
          : null,
      };
    });

  return {
    dashboard: 'organizer' as const,
    role: subject.role,
    profile: {
      id: subject.id,
      department: subject.department,
      graduationYear: subject.graduationYear,
    },
    managedCommunitiesSummary: {
      totalManaged: managedCommunities.length,
      totalMembers: [...memberCountMap.values()].reduce((acc, n) => acc + n, 0),
      communities: managedCommunities.slice(0, 6).map((c) => ({
        id: c.id,
        slug: c.slug,
        name: c.name,
        nameTe: c.nameTe ?? null,
        category: c.category,
        isPublic: c.isPublic,
        memberCount: memberCountMap.get(c.id) ?? 0,
        managementRole: isAdminUser
          ? 'admin'
          : c.facultyAdvisorId === subject.id
            ? 'advisor'
            : c.createdById === subject.id
              ? 'creator'
              : (memberRoleMap.get(c.id) ?? 'member'),
      })),
    },
    eventsSummary: {
      totalEvents: eventRows.length,
      draftEvents,
      publishedEvents,
      upcomingEvents,
      cancelledEvents,
      completedEvents,
    },
    registrationsSummary: {
      totalRegistered,
      totalWaitlisted,
      totalAttended,
      totalCapacity: hasUnlimitedCapacityEvent ? null : totalCapacity,
      capacityUtilizationPercent: computeCapacityUtilizationPercent(
        publishedRegisteredTotal,
        totalCapacity,
        hasUnlimitedCapacityEvent,
      ),
    },
    managedEvents: upcomingManagedEvents,
    pendingActions: {
      draftEventsCount: draftEvents,
      upcomingEventsNeedingAttendanceCount,
      pendingNoticesToAcknowledgeCount: pendingNoticeAcks.total,
      pendingAlertsToAcknowledgeCount: pendingAlertAcks.total,
      unreadAnnouncementsCount,
      teamApplicationsPending: null,
    },
    announcements: recentAnnouncements,
    activeAlertsCount: pendingAlertAcks.total,
    unreadNotificationsCount,
    moduleAvailability: {
      announcements: 'available',
      notices: 'available',
      alerts: 'available',
      notifications: 'available',
      communitiesAndEvents: 'read_summary_only',
      projectTeams: 'pending_phase_2b_5',
    },
  };
}

// ---------------------------------------------------------------------------
// 3. Faculty Dashboard (faculty locked to own dept, admin optional ?department=)
// ---------------------------------------------------------------------------

export async function getFacultyDashboard(
  subject: PermissionSubject,
  query: FacultyDashboardQuery,
) {
  const scope = resolveFacultyDashboardDepartment(subject, query.department);
  if (!scope.allowed) {
    throw new AppError(scope.message, 403, scope.code);
  }

  const now = new Date();
  const effDept = scope.effectiveDepartment;
  const isAdminUser = subject.role === 'admin';

  const announcementScope = buildDepartmentScopeCondition(
    announcements.targetDepartment,
    effDept,
    isAdminUser ? undefined : announcements.authorId,
    subject.id,
  );
  const announcementConditions: SQL[] = [isNull(announcements.archivedAt), announcementScope];
  if (!isAdminUser) {
    announcementConditions.push(
      or(eq(announcements.authorId, subject.id), lte(announcements.publishedAt, now))!,
    );
  }

  const noticeScope = buildDepartmentScopeCondition(
    notices.targetDepartment,
    effDept,
    isAdminUser ? undefined : notices.authorId,
    subject.id,
  );
  const noticeConditions: SQL[] = [
    isNull(notices.archivedAt),
    lte(notices.startsAt, now),
    gt(notices.expiresAt, now),
    noticeScope,
  ];

  const alertScope = buildDepartmentScopeCondition(
    emergencyAlerts.targetDepartment,
    effDept,
    isAdminUser ? undefined : emergencyAlerts.createdById,
    subject.id,
  );
  const alertConditions: SQL[] = [eq(emergencyAlerts.status, 'active'), alertScope];

  const activityConditions: SQL[] = [
    eq(activities.status, 'published'),
    gt(activities.endsAt, now),
    buildDepartmentScopeCondition(activities.targetDepartment, effDept),
  ];

  const authoredNoticesCondition = isAdminUser
    ? and(
        isNull(notices.archivedAt),
        gt(notices.expiresAt, now),
        eq(notices.requiresAcknowledgement, true),
        ...(effDept ? [buildDepartmentScopeCondition(notices.targetDepartment, effDept)] : []),
      )
    : and(
        eq(notices.authorId, subject.id),
        isNull(notices.archivedAt),
        gt(notices.expiresAt, now),
        eq(notices.requiresAcknowledgement, true),
      );

  const authoredAlertsCondition = isAdminUser
    ? and(
        eq(emergencyAlerts.status, 'active'),
        ...(effDept ? [buildDepartmentScopeCondition(emergencyAlerts.targetDepartment, effDept)] : []),
      )
    : and(eq(emergencyAlerts.createdById, subject.id), eq(emergencyAlerts.status, 'active'));

  const [
    announcementRows,
    announcementTotalRows,
    authoredAnnouncementsRows,
    noticeRows,
    activeNoticesTotalRows,
    authoredNoticesCountRows,
    alertRows,
    activeAlertsTotalRows,
    authoredAlertsCountRows,
    upcomingActivitiesTotalRows,
    upcomingActivityRows,
    ackNoticeRows,
    ackAlertRows,
    unreadNotificationsCount,
  ] = await Promise.all([
    db
      .select()
      .from(announcements)
      .where(and(...announcementConditions))
      .orderBy(desc(announcements.isPinned), desc(announcements.publishedAt), desc(announcements.id))
      .limit(5),
    db.select({ total: count() }).from(announcements).where(and(...announcementConditions)),
    db
      .select({ total: count() })
      .from(announcements)
      .where(and(eq(announcements.authorId, subject.id), isNull(announcements.archivedAt))),
    db
      .select({
        id: notices.id,
        title: notices.title,
        titleTe: notices.titleTe,
        priority: notices.priority,
        isPinned: notices.isPinned,
        requiresAcknowledgement: notices.requiresAcknowledgement,
        targetDepartment: notices.targetDepartment,
        targetRole: notices.targetRole,
        startsAt: notices.startsAt,
        expiresAt: notices.expiresAt,
      })
      .from(notices)
      .where(and(...noticeConditions))
      .orderBy(desc(notices.isPinned), desc(notices.startsAt), desc(notices.id))
      .limit(5),
    db.select({ total: count() }).from(notices).where(and(...noticeConditions)),
    db
      .select({ total: count() })
      .from(notices)
      .where(and(eq(notices.authorId, subject.id), isNull(notices.archivedAt))),
    db
      .select({
        id: emergencyAlerts.id,
        title: emergencyAlerts.title,
        titleTe: emergencyAlerts.titleTe,
        severity: emergencyAlerts.severity,
        targetDepartment: emergencyAlerts.targetDepartment,
        targetRole: emergencyAlerts.targetRole,
        createdAt: emergencyAlerts.createdAt,
      })
      .from(emergencyAlerts)
      .where(and(...alertConditions))
      .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
      .limit(5),
    db.select({ total: count() }).from(emergencyAlerts).where(and(...alertConditions)),
    db
      .select({ total: count() })
      .from(emergencyAlerts)
      .where(and(eq(emergencyAlerts.createdById, subject.id), eq(emergencyAlerts.status, 'active'))),
    db.select({ total: count() }).from(activities).where(and(...activityConditions)),
    db
      .select({
        id: activities.id,
        title: activities.title,
        titleTe: activities.titleTe,
        location: activities.location,
        startsAt: activities.startsAt,
        endsAt: activities.endsAt,
        capacity: activities.capacity,
        targetDepartment: activities.targetDepartment,
        communityId: communities.id,
        communityName: communities.name,
        communityNameTe: communities.nameTe,
      })
      .from(activities)
      .innerJoin(communities, eq(activities.communityId, communities.id))
      .where(and(...activityConditions))
      .orderBy(asc(activities.startsAt), asc(activities.id))
      .limit(5),
    db
      .select({
        id: notices.id,
        title: notices.title,
        titleTe: notices.titleTe,
        priority: notices.priority,
        targetDepartment: notices.targetDepartment,
        targetGraduationYear: notices.targetGraduationYear,
        targetRole: notices.targetRole,
        expiresAt: notices.expiresAt,
      })
      .from(notices)
      .where(authoredNoticesCondition)
      .orderBy(asc(notices.expiresAt), desc(notices.id))
      .limit(5),
    db
      .select({
        id: emergencyAlerts.id,
        title: emergencyAlerts.title,
        titleTe: emergencyAlerts.titleTe,
        severity: emergencyAlerts.severity,
        targetDepartment: emergencyAlerts.targetDepartment,
        targetGraduationYear: emergencyAlerts.targetGraduationYear,
        targetRole: emergencyAlerts.targetRole,
        createdAt: emergencyAlerts.createdAt,
      })
      .from(emergencyAlerts)
      .where(authoredAlertsCondition)
      .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
      .limit(5),
    getUnreadNotificationCount(subject.id),
  ]);

  const eventIds = upcomingActivityRows.map((a) => a.id);
  const [hydratedAnnouncements, eventRegCounts, noticeAckSummaries, alertAckSummaries] =
    await Promise.all([
      hydrateAnnouncements(subject, announcementRows),
      eventIds.length > 0
        ? db
            .select({ activityId: registrations.activityId, total: count() })
            .from(registrations)
            .where(
              and(
                inArray(registrations.activityId, eventIds),
                inArray(registrations.status, ['registered', 'attended']),
              ),
            )
            .groupBy(registrations.activityId)
        : Promise.resolve([]),
      Promise.all(
        ackNoticeRows.map(async (n) => {
          const { total: totalEligible, conditions } = await computeTargetedUserCount({
            targetDepartment: n.targetDepartment,
            targetGraduationYear: n.targetGraduationYear,
            targetRole: n.targetRole,
          });
          const [ackRow] = await db
            .select({ total: count() })
            .from(noticeAcknowledgements)
            .innerJoin(users, eq(noticeAcknowledgements.userId, users.id))
            .where(and(eq(noticeAcknowledgements.noticeId, n.id), ...conditions));
          const rawAck = Number(ackRow?.total ?? 0);
          const acknowledgedCount = Math.min(rawAck, totalEligible);
          const complianceRate =
            totalEligible === 0
              ? 100
              : Math.min(100, Math.round((acknowledgedCount / totalEligible) * 100));
          return {
            id: n.id,
            title: n.title,
            titleTe: n.titleTe ?? null,
            priority: n.priority,
            expiresAt: n.expiresAt.toISOString(),
            acknowledgedCount,
            totalEligible,
            pendingCount: Math.max(0, totalEligible - acknowledgedCount),
            complianceRate,
          };
        }),
      ),
      Promise.all(
        ackAlertRows.map(async (a) => {
          const compliance = await computeAlertCompliance(a);
          return {
            id: a.id,
            title: a.title,
            titleTe: a.titleTe ?? null,
            severity: a.severity,
            createdAt: a.createdAt.toISOString(),
            ...compliance,
          };
        }),
      ),
    ]);

  const regCountMap = new Map(eventRegCounts.map((c) => [c.activityId, Number(c.total ?? 0)]));

  return {
    dashboard: 'faculty' as const,
    role: subject.role,
    department: effDept,
    departmentAssigned: scope.departmentAssigned,
    summary: {
      totalDepartmentAnnouncements: Number(announcementTotalRows[0]?.total ?? 0),
      authoredAnnouncementsCount: Number(authoredAnnouncementsRows[0]?.total ?? 0),
      activeDepartmentNoticesCount: Number(activeNoticesTotalRows[0]?.total ?? 0),
      authoredNoticesCount: Number(authoredNoticesCountRows[0]?.total ?? 0),
      activeDepartmentAlertsCount: Number(activeAlertsTotalRows[0]?.total ?? 0),
      authoredAlertsCount: Number(authoredAlertsCountRows[0]?.total ?? 0),
      upcomingActivitiesCount: Number(upcomingActivitiesTotalRows[0]?.total ?? 0),
    },
    announcements: hydratedAnnouncements,
    notices: noticeRows.map((n) => ({
      id: n.id,
      title: n.title,
      titleTe: n.titleTe ?? null,
      priority: n.priority,
      isPinned: n.isPinned,
      requiresAcknowledgement: n.requiresAcknowledgement,
      targetDepartment: n.targetDepartment ?? null,
      targetRole: n.targetRole ?? null,
      startsAt: n.startsAt.toISOString(),
      expiresAt: n.expiresAt.toISOString(),
    })),
    activeAlerts: alertRows.map((a) => ({
      id: a.id,
      title: a.title,
      titleTe: a.titleTe ?? null,
      severity: a.severity,
      targetDepartment: a.targetDepartment ?? null,
      targetRole: a.targetRole ?? null,
      createdAt: a.createdAt.toISOString(),
    })),
    upcomingActivities: upcomingActivityRows.map((ev) => ({
      id: ev.id,
      title: ev.title,
      titleTe: ev.titleTe ?? null,
      location: ev.location,
      startsAt: ev.startsAt.toISOString(),
      endsAt: ev.endsAt.toISOString(),
      capacity: ev.capacity,
      targetDepartment: ev.targetDepartment ?? null,
      registeredCount: regCountMap.get(ev.id) ?? 0,
      community: {
        id: ev.communityId,
        name: ev.communityName,
        nameTe: ev.communityNameTe ?? null,
      },
    })),
    acknowledgementSummaries: {
      notices: noticeAckSummaries,
      alerts: alertAckSummaries,
    },
    unreadNotificationsCount,
    moduleAvailability: {
      announcements: 'available',
      notices: 'available',
      alerts: 'available',
      notifications: 'available',
      activities: 'read_summary_only',
    },
  };
}

// ---------------------------------------------------------------------------
// 4. Admin Dashboard (admin only)
// ---------------------------------------------------------------------------

export async function getAdminDashboard(subject: PermissionSubject) {
  const now = new Date();

  const [
    userCountsByRoleActive,
    announcementTotalRows,
    announcementActiveRows,
    announcementArchivedRows,
    announcementPinnedRows,
    noticeTotalRows,
    noticeActiveRows,
    noticeExpiredRows,
    noticeArchivedRows,
    noticeReqAckRows,
    alertActiveCountRows,
    alertResolvedCountRows,
    alertCriticalRows,
    alertHighRows,
    activeAlertRows,
    commTotalRows,
    commActiveRows,
    commPublicRows,
    eventCountsByStatus,
    upcomingEventCountRows,
    regCountsByStatus,
    recentAuditRows,
    unreadNotificationsCount,
  ] = await Promise.all([
    db
      .select({
        role: users.role,
        isActive: users.isActive,
        total: count(),
      })
      .from(users)
      .groupBy(users.role, users.isActive),
    db.select({ total: count() }).from(announcements),
    db.select({ total: count() }).from(announcements).where(isNull(announcements.archivedAt)),
    db.select({ total: count() }).from(announcements).where(isNotNull(announcements.archivedAt)),
    db
      .select({ total: count() })
      .from(announcements)
      .where(and(isNull(announcements.archivedAt), eq(announcements.isPinned, true))),
    db.select({ total: count() }).from(notices),
    db
      .select({ total: count() })
      .from(notices)
      .where(and(isNull(notices.archivedAt), gt(notices.expiresAt, now))),
    db
      .select({ total: count() })
      .from(notices)
      .where(and(isNull(notices.archivedAt), lte(notices.expiresAt, now))),
    db.select({ total: count() }).from(notices).where(isNotNull(notices.archivedAt)),
    db
      .select({ total: count() })
      .from(notices)
      .where(
        and(
          isNull(notices.archivedAt),
          gt(notices.expiresAt, now),
          eq(notices.requiresAcknowledgement, true),
        ),
      ),
    db.select({ total: count() }).from(emergencyAlerts).where(eq(emergencyAlerts.status, 'active')),
    db
      .select({ total: count() })
      .from(emergencyAlerts)
      .where(eq(emergencyAlerts.status, 'resolved')),
    db
      .select({ total: count() })
      .from(emergencyAlerts)
      .where(and(eq(emergencyAlerts.status, 'active'), eq(emergencyAlerts.severity, 'critical'))),
    db
      .select({ total: count() })
      .from(emergencyAlerts)
      .where(and(eq(emergencyAlerts.status, 'active'), eq(emergencyAlerts.severity, 'high'))),
    db
      .select({
        id: emergencyAlerts.id,
        title: emergencyAlerts.title,
        titleTe: emergencyAlerts.titleTe,
        severity: emergencyAlerts.severity,
        targetDepartment: emergencyAlerts.targetDepartment,
        targetGraduationYear: emergencyAlerts.targetGraduationYear,
        targetRole: emergencyAlerts.targetRole,
        createdAt: emergencyAlerts.createdAt,
      })
      .from(emergencyAlerts)
      .where(eq(emergencyAlerts.status, 'active'))
      .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
      .limit(5),
    db.select({ total: count() }).from(communities),
    db.select({ total: count() }).from(communities).where(eq(communities.isActive, true)),
    db
      .select({ total: count() })
      .from(communities)
      .where(and(eq(communities.isActive, true), eq(communities.isPublic, true))),
    db.select({ status: activities.status, total: count() }).from(activities).groupBy(activities.status),
    db
      .select({ total: count() })
      .from(activities)
      .where(and(eq(activities.status, 'published'), gt(activities.endsAt, now))),
    db
      .select({ status: registrations.status, total: count() })
      .from(registrations)
      .groupBy(registrations.status),
    db
      .select({
        id: auditLogs.id,
        action: auditLogs.action,
        resourceType: auditLogs.resourceType,
        resourceId: auditLogs.resourceId,
        actorUserId: auditLogs.actorUserId,
        targetUserId: auditLogs.targetUserId,
        metadata: auditLogs.metadata,
        createdAt: auditLogs.createdAt,
      })
      .from(auditLogs)
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(10),
    getUnreadNotificationCount(subject.id),
  ]);

  const byRole: Record<UserRole, number> = {
    student: 0,
    organizer: 0,
    faculty: 0,
    admin: 0,
  };
  let activeUsers = 0;
  let inactiveUsers = 0;
  for (const row of userCountsByRoleActive) {
    const c = Number(row.total ?? 0);
    byRole[row.role] = (byRole[row.role] ?? 0) + c;
    if (row.isActive) activeUsers += c;
    else inactiveUsers += c;
  }

  let draftEvents = 0;
  let publishedEvents = 0;
  let cancelledEvents = 0;
  let completedEvents = 0;
  for (const row of eventCountsByStatus) {
    const c = Number(row.total ?? 0);
    if (row.status === 'draft') draftEvents = c;
    else if (row.status === 'published') publishedEvents = c;
    else if (row.status === 'cancelled') cancelledEvents = c;
    else if (row.status === 'completed') completedEvents = c;
  }

  let totalRegistrations = 0;
  let totalAttended = 0;
  for (const row of regCountsByStatus) {
    const c = Number(row.total ?? 0);
    if (row.status === 'registered' || row.status === 'attended') totalRegistrations += c;
    if (row.status === 'attended') totalAttended += c;
  }

  const actorIds = [...new Set(recentAuditRows.map((r) => r.actorUserId).filter((id): id is number => id !== null))];
  const [actorRows, alertCompliances] = await Promise.all([
    actorIds.length > 0
      ? db
          .select({ id: users.id, fullName: users.fullName, role: users.role })
          .from(users)
          .where(inArray(users.id, actorIds))
      : Promise.resolve([]),
    Promise.all(
      activeAlertRows.map(async (a) => ({
        id: a.id,
        title: a.title,
        titleTe: a.titleTe ?? null,
        severity: a.severity,
        targetDepartment: a.targetDepartment ?? null,
        createdAt: a.createdAt.toISOString(),
        complianceSummary: await computeAlertCompliance(a),
      })),
    ),
  ]);

  const actorMap = new Map(actorRows.map((a) => [a.id, a]));
  const totalCommunities = Number(commTotalRows[0]?.total ?? 0);
  const activeCommunities = Number(commActiveRows[0]?.total ?? 0);

  return {
    dashboard: 'admin' as const,
    role: subject.role,
    usersSummary: {
      total: activeUsers + inactiveUsers,
      active: activeUsers,
      inactive: inactiveUsers,
      byRole,
    },
    announcementsSummary: {
      total: Number(announcementTotalRows[0]?.total ?? 0),
      active: Number(announcementActiveRows[0]?.total ?? 0),
      archived: Number(announcementArchivedRows[0]?.total ?? 0),
      pinned: Number(announcementPinnedRows[0]?.total ?? 0),
    },
    noticesSummary: {
      total: Number(noticeTotalRows[0]?.total ?? 0),
      active: Number(noticeActiveRows[0]?.total ?? 0),
      expired: Number(noticeExpiredRows[0]?.total ?? 0),
      archived: Number(noticeArchivedRows[0]?.total ?? 0),
      requiresAcknowledgementActive: Number(noticeReqAckRows[0]?.total ?? 0),
    },
    alertsSummary: {
      activeCount: Number(alertActiveCountRows[0]?.total ?? 0),
      resolvedCount: Number(alertResolvedCountRows[0]?.total ?? 0),
      criticalActiveCount: Number(alertCriticalRows[0]?.total ?? 0),
      highActiveCount: Number(alertHighRows[0]?.total ?? 0),
      activeAlerts: alertCompliances,
    },
    communitiesSummary: {
      total: totalCommunities,
      active: activeCommunities,
      inactive: Math.max(0, totalCommunities - activeCommunities),
      publicCount: Number(commPublicRows[0]?.total ?? 0),
    },
    eventsSummary: {
      total: draftEvents + publishedEvents + cancelledEvents + completedEvents,
      draft: draftEvents,
      published: publishedEvents,
      upcoming: Number(upcomingEventCountRows[0]?.total ?? 0),
      cancelled: cancelledEvents,
      completed: completedEvents,
      totalRegistrations,
      totalAttended,
    },
    recentAdministrativeActivity: recentAuditRows.map((row) => ({
      id: row.id,
      action: row.action,
      resourceType: row.resourceType,
      resourceId: row.resourceId ?? null,
      targetUserId: row.targetUserId ?? null,
      actor: row.actorUserId ? (actorMap.get(row.actorUserId) ?? null) : null,
      metadata: sanitizeAuditMetadata(row.metadata),
      createdAt: row.createdAt.toISOString(),
    })),
    unreadNotificationsCount,
    unimplementedModules: ['projectTeams', 'documents'] as const,
  };
}
