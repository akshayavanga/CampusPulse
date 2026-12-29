import { and, count, desc, eq, inArray, sql, type SQL } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { alertAcknowledgements, emergencyAlerts, users } from '../../src/db/schema.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type {
  AcknowledgeAlertInput,
  AlertComplianceQuery,
  CreateAlertInput,
  ListAlertsQuery,
  ResolveAlertInput,
} from '../validators/communication.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { calculateComplianceMetrics } from './communicationRules.ts';
import { createNotificationsForAudience } from './notifications.service.ts';
import {
  canAcknowledgeEmergencyAlert,
  canBroadcastEmergencyAlert,
  canResolveEmergencyAlert,
  canViewAlertAcknowledgementRoster,
  canViewEmergencyAlert,
  normalizeDepartment,
  type PermissionSubject,
} from './permissions.ts';
import type { UserRole } from './userProjection.ts';

export { calculateComplianceMetrics };

export type AlertSeverity = (typeof emergencyAlerts.$inferSelect)['severity'];
export type AlertStatus = (typeof emergencyAlerts.$inferSelect)['status'];
export type AlertAckStatus = (typeof alertAcknowledgements.$inferSelect)['status'];

export const ALERT_SEVERITY_ORDER_SQL = sql<number>`CASE ${emergencyAlerts.severity} WHEN 'critical' THEN 4 WHEN 'high' THEN 3 WHEN 'medium' THEN 2 WHEN 'low' THEN 1 ELSE 0 END`;

export interface PublicAlertSummary {
  id: number;
  createdById: number;
  author: { id: number; fullName: string; role: UserRole } | null;
  resolvedBy: { id: number; fullName: string; role: UserRole } | null;
  title: string;
  titleTe: string | null;
  message: string;
  messageTe: string | null;
  instructions: string | null;
  instructionsTe: string | null;
  severity: AlertSeverity;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
  status: AlertStatus;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
  myAcknowledgement: {
    status: AlertAckStatus;
    note: string | null;
    acknowledgedAt: string;
  } | null;
  canResolve: boolean;
  canViewCompliance: boolean;
  complianceSummary: {
    totalTargeted: number;
    acknowledgedTotal: number;
    safeCount: number;
    needHelpCount: number;
    acknowledgedCount: number;
    pendingCount: number;
    complianceRate: number;
  } | null;
}

export interface AlertComplianceRosterEntry {
  userId: number;
  fullName: string;
  role: UserRole;
  department: string | null;
  graduationYear: number | null;
  status: AlertAckStatus;
  note: string | null;
  acknowledgedAt: string;
}

function buildTargetUserConditions(alert: {
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
}): SQL[] {
  const conditions: SQL[] = [eq(users.isActive, true)];
  const deptNorm = normalizeDepartment(alert.targetDepartment);
  if (deptNorm !== null) {
    conditions.push(sql`lower(regexp_replace(btrim(${users.department}), '\s+', ' ', 'g')) = ${deptNorm}`);
  }
  if (alert.targetGraduationYear !== null) {
    conditions.push(eq(users.graduationYear, alert.targetGraduationYear));
  }
  if (alert.targetRole !== null) {
    conditions.push(eq(users.role, alert.targetRole));
  }
  return conditions;
}

async function computeComplianceSummary(alert: {
  id: number;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
}) {
  const targetConditions = buildTargetUserConditions(alert);
  const [targetedRows, breakdownRows] = await Promise.all([
    db
      .select({ total: count() })
      .from(users)
      .where(and(...targetConditions)),
    db
      .select({
        status: alertAcknowledgements.status,
        total: count(),
      })
      .from(alertAcknowledgements)
      .innerJoin(users, eq(alertAcknowledgements.userId, users.id))
      .where(and(eq(alertAcknowledgements.alertId, alert.id), ...targetConditions))
      .groupBy(alertAcknowledgements.status),
  ]);

  let safeCount = 0;
  let needHelpCount = 0;
  let acknowledgedCount = 0;
  for (const row of breakdownRows) {
    const n = Number(row.total ?? 0);
    if (row.status === 'safe') safeCount = n;
    else if (row.status === 'need_help') needHelpCount = n;
    else if (row.status === 'acknowledged') acknowledgedCount = n;
  }

  return calculateComplianceMetrics(Number(targetedRows[0]?.total ?? 0), {
    safeCount,
    needHelpCount,
    acknowledgedCount,
  });
}

async function fetchUserSummaries(ids: number[]) {
  const uniqueIds = [...new Set(ids)];
  const map = new Map<number, { id: number; fullName: string; role: UserRole }>();
  if (uniqueIds.length === 0) return map;

  // Explicit projection omits email, studentId, and passwordHash.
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

async function hydrateAlerts(
  subject: PermissionSubject,
  rows: Array<typeof emergencyAlerts.$inferSelect>,
  includeCompliance: boolean,
): Promise<PublicAlertSummary[]> {
  if (rows.length === 0) return [];

  const userIds: number[] = [];
  for (const row of rows) {
    userIds.push(row.createdById);
    if (row.resolvedById !== null) userIds.push(row.resolvedById);
  }

  const alertIds = rows.map((r) => r.id);
  const [summaries, myAcks] = await Promise.all([
    fetchUserSummaries(userIds),
    db
      .select()
      .from(alertAcknowledgements)
      .where(
        and(
          inArray(alertAcknowledgements.alertId, alertIds),
          eq(alertAcknowledgements.userId, subject.id),
        ),
      ),
  ]);

  const myAckMap = new Map(myAcks.map((ack) => [ack.alertId, ack]));

  const complianceEntries = await Promise.all(
    rows.map(async (row) => {
      if (!includeCompliance || !canViewAlertAcknowledgementRoster(subject, row)) {
        return null;
      }
      return computeComplianceSummary(row);
    }),
  );

  return rows.map((row, idx) => {
    const myAck = myAckMap.get(row.id);
    return {
      id: row.id,
      createdById: row.createdById,
      author: summaries.get(row.createdById) ?? null,
      resolvedBy: row.resolvedById !== null ? (summaries.get(row.resolvedById) ?? null) : null,
      title: row.title,
      titleTe: row.titleTe ?? null,
      message: row.message,
      messageTe: row.messageTe ?? null,
      instructions: row.instructions ?? null,
      instructionsTe: row.instructionsTe ?? null,
      severity: row.severity,
      targetDepartment: row.targetDepartment ?? null,
      targetGraduationYear: row.targetGraduationYear ?? null,
      targetRole: row.targetRole ?? null,
      status: row.status,
      resolvedAt: row.resolvedAt ? row.resolvedAt.toISOString() : null,
      resolutionNote: row.resolutionNote ?? null,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
      myAcknowledgement: myAck
        ? {
            status: myAck.status,
            note: myAck.note ?? null,
            acknowledgedAt: myAck.acknowledgedAt.toISOString(),
          }
        : null,
      canResolve: canResolveEmergencyAlert(subject, row),
      canViewCompliance: canViewAlertAcknowledgementRoster(subject, row),
      complianceSummary: complianceEntries[idx] ?? null,
    };
  });
}

function buildVisibleAlertsFilter(subject: PermissionSubject): SQL | undefined {
  if (subject.role === 'admin') return undefined;

  const deptNorm = normalizeDepartment(subject.department);
  const deptMatch = deptNorm
    ? sql`(${emergencyAlerts.targetDepartment} IS NULL OR lower(regexp_replace(btrim(${emergencyAlerts.targetDepartment}), '\s+', ' ', 'g')) = ${deptNorm})`
    : sql`${emergencyAlerts.targetDepartment} IS NULL`;

  const yearMatch =
    subject.graduationYear !== null
      ? sql`(${emergencyAlerts.targetGraduationYear} IS NULL OR ${emergencyAlerts.targetGraduationYear} = ${subject.graduationYear})`
      : sql`${emergencyAlerts.targetGraduationYear} IS NULL`;

  const roleMatch = sql`(${emergencyAlerts.targetRole} IS NULL OR ${emergencyAlerts.targetRole} = ${subject.role})`;

  return sql`(${emergencyAlerts.createdById} = ${subject.id} OR (${deptMatch} AND ${yearMatch} AND ${roleMatch}))`;
}

export async function listAlerts(
  subject: PermissionSubject,
  query: ListAlertsQuery,
): Promise<{
  alerts: PublicAlertSummary[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const conditions: SQL[] = [];
  const visibility = buildVisibleAlertsFilter(subject);
  if (visibility) conditions.push(visibility);

  if (query.status === 'active') {
    conditions.push(eq(emergencyAlerts.status, 'active'));
  } else if (query.status === 'resolved') {
    conditions.push(eq(emergencyAlerts.status, 'resolved'));
  }

  if (query.severity) {
    conditions.push(eq(emergencyAlerts.severity, query.severity));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(emergencyAlerts).where(whereClause),
    query.status === 'active'
      ? db
          .select()
          .from(emergencyAlerts)
          .where(whereClause)
          .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
          .limit(query.pageSize)
          .offset(offset)
      : db
          .select()
          .from(emergencyAlerts)
          .where(whereClause)
          .orderBy(desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
          .limit(query.pageSize)
          .offset(offset),
  ]);

  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    alerts: await hydrateAlerts(subject, rows, true),
    pagination: { page: query.page, pageSize: query.pageSize, total, totalPages },
  };
}

export async function getActiveAlertBanner(subject: PermissionSubject): Promise<{
  alerts: PublicAlertSummary[];
  totalActive: number;
}> {
  const conditions: SQL[] = [eq(emergencyAlerts.status, 'active')];
  const visibility = buildVisibleAlertsFilter(subject);
  if (visibility) conditions.push(visibility);
  const whereClause = and(...conditions);

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(emergencyAlerts).where(whereClause),
    db
      .select()
      .from(emergencyAlerts)
      .where(whereClause)
      .orderBy(desc(ALERT_SEVERITY_ORDER_SQL), desc(emergencyAlerts.createdAt), desc(emergencyAlerts.id))
      .limit(5),
  ]);

  return {
    alerts: await hydrateAlerts(subject, rows, false),
    totalActive: Number(countRows[0]?.total ?? 0),
  };
}

export async function getAlertById(
  subject: PermissionSubject,
  alertId: number,
): Promise<PublicAlertSummary> {
  const [row] = await db
    .select()
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.id, alertId))
    .limit(1);

  if (!row) {
    throw new AppError('Emergency alert not found.', 404, 'ALERT_NOT_FOUND');
  }

  if (!canViewEmergencyAlert(subject, row)) {
    throw new AppError('You do not have permission to view this alert.', 403, 'ALERT_ACCESS_DENIED');
  }

  const [hydrated] = await hydrateAlerts(subject, [row], true);
  return hydrated;
}

export async function createAlert(
  actor: PermissionSubject,
  input: CreateAlertInput,
  auditCtx: AuditRequestContext,
): Promise<{ alert: PublicAlertSummary; notifiedCount: number }> {
  const policy = canBroadcastEmergencyAlert(actor, input.targetDepartment);
  if (!policy.allowed) {
    throw new AppError(policy.message, 403, policy.code);
  }

  const result = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(emergencyAlerts)
      .values({
        createdById: actor.id,
        title: input.title,
        titleTe: input.titleTe,
        message: input.message,
        messageTe: input.messageTe,
        instructions: input.instructions,
        instructionsTe: input.instructionsTe,
        severity: input.severity,
        targetDepartment: policy.effectiveTargetDepartment,
        targetGraduationYear: input.targetGraduationYear,
        targetRole: input.targetRole,
        status: 'active',
      })
      .returning();

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'alert.broadcasted',
      resourceType: 'emergency_alert',
      resourceId: String(created.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        severity: created.severity,
        targetDepartment: created.targetDepartment,
        targetGraduationYear: created.targetGraduationYear,
        targetRole: created.targetRole,
      },
    });

    const notifiedCount = await createNotificationsForAudience(tx, {
      type: 'emergency_alert',
      title: created.title,
      titleTe: created.titleTe,
      body: created.message,
      bodyTe: created.messageTe,
      linkPath: '/alerts',
      sourceType: 'emergency_alert',
      sourceId: created.id,
      targetDepartment: created.targetDepartment,
      targetGraduationYear: created.targetGraduationYear,
      targetRole: created.targetRole,
      excludeUserId: actor.id,
    });

    return { created, notifiedCount };
  });

  const [alert] = await hydrateAlerts(actor, [result.created], true);
  return { alert, notifiedCount: result.notifiedCount };
}

export async function acknowledgeAlert(
  actor: PermissionSubject,
  alertId: number,
  input: AcknowledgeAlertInput,
): Promise<{
  alertId: number;
  acknowledgement: { status: AlertAckStatus; note: string | null; acknowledgedAt: string };
}> {
  const [alert] = await db
    .select()
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.id, alertId))
    .limit(1);

  if (!alert) {
    throw new AppError('Emergency alert not found.', 404, 'ALERT_NOT_FOUND');
  }

  if (!canAcknowledgeEmergencyAlert(actor, alert)) {
    throw new AppError(
      'You do not have permission to acknowledge this alert.',
      403,
      'ALERT_ACCESS_DENIED',
    );
  }

  if (alert.status === 'resolved') {
    throw new AppError(
      'This emergency alert has already been resolved.',
      409,
      'ALERT_ALREADY_RESOLVED',
    );
  }

  const now = new Date();
  const [ack] = await db
    .insert(alertAcknowledgements)
    .values({
      alertId: alert.id,
      userId: actor.id,
      status: input.status,
      note: input.note,
      acknowledgedAt: now,
    })
    .onConflictDoUpdate({
      target: [alertAcknowledgements.alertId, alertAcknowledgements.userId],
      set: {
        status: input.status,
        note: input.note,
        acknowledgedAt: now,
      },
    })
    .returning();

  return {
    alertId: alert.id,
    acknowledgement: {
      status: ack.status,
      note: ack.note ?? null,
      acknowledgedAt: ack.acknowledgedAt.toISOString(),
    },
  };
}

export async function resolveAlert(
  actor: PermissionSubject,
  alertId: number,
  input: ResolveAlertInput,
  auditCtx: AuditRequestContext,
): Promise<PublicAlertSummary> {
  const resolved = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(emergencyAlerts)
      .where(eq(emergencyAlerts.id, alertId))
      .limit(1);

    if (!existing) {
      throw new AppError('Emergency alert not found.', 404, 'ALERT_NOT_FOUND');
    }

    if (!canResolveEmergencyAlert(actor, existing)) {
      throw new AppError(
        'Only administrators or the alert author may resolve this alert.',
        403,
        'ALERT_RESOLVE_FORBIDDEN',
      );
    }

    if (existing.status === 'resolved') {
      throw new AppError(
        'This emergency alert has already been resolved.',
        409,
        'ALERT_ALREADY_RESOLVED',
      );
    }

    const [updated] = await tx
      .update(emergencyAlerts)
      .set({
        status: 'resolved',
        resolvedAt: new Date(),
        resolvedById: actor.id,
        resolutionNote: input.resolutionNote,
      })
      .where(and(eq(emergencyAlerts.id, alertId), eq(emergencyAlerts.status, 'active')))
      .returning();

    if (!updated) {
      throw new AppError(
        'This emergency alert has already been resolved.',
        409,
        'ALERT_ALREADY_RESOLVED',
      );
    }

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'alert.resolved',
      resourceType: 'emergency_alert',
      resourceId: String(updated.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: {
        severity: updated.severity,
        targetDepartment: updated.targetDepartment,
        hasResolutionNote: Boolean(input.resolutionNote),
      },
    });

    return updated;
  });

  const [hydrated] = await hydrateAlerts(actor, [resolved], true);
  return hydrated;
}

export async function getAlertCompliance(
  actor: PermissionSubject,
  alertId: number,
  query: AlertComplianceQuery,
): Promise<{
  alertId: number;
  summary: {
    totalTargeted: number;
    acknowledgedTotal: number;
    safeCount: number;
    needHelpCount: number;
    acknowledgedCount: number;
    pendingCount: number;
    complianceRate: number;
  };
  roster: AlertComplianceRosterEntry[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const [alert] = await db
    .select()
    .from(emergencyAlerts)
    .where(eq(emergencyAlerts.id, alertId))
    .limit(1);

  if (!alert) {
    throw new AppError('Emergency alert not found.', 404, 'ALERT_NOT_FOUND');
  }

  // Strict alert-roster privacy: only admin or the exact alert author may inspect compliance rosters.
  if (!canViewAlertAcknowledgementRoster(actor, alert)) {
    throw new AppError(
      'Only administrators or the alert author may view the acknowledgement roster.',
      403,
      'ALERT_ROSTER_FORBIDDEN',
    );
  }

  const offset = (query.page - 1) * query.pageSize;

  const [summary, totalRows, rosterRows] = await Promise.all([
    computeComplianceSummary(alert),
    db
      .select({ total: count() })
      .from(alertAcknowledgements)
      .where(eq(alertAcknowledgements.alertId, alert.id)),
    // Explicit safe projection omits email, studentId, and passwordHash.
    db
      .select({
        userId: alertAcknowledgements.userId,
        status: alertAcknowledgements.status,
        note: alertAcknowledgements.note,
        acknowledgedAt: alertAcknowledgements.acknowledgedAt,
        fullName: users.fullName,
        role: users.role,
        department: users.department,
        graduationYear: users.graduationYear,
      })
      .from(alertAcknowledgements)
      .innerJoin(users, eq(alertAcknowledgements.userId, users.id))
      .where(eq(alertAcknowledgements.alertId, alert.id))
      .orderBy(desc(alertAcknowledgements.acknowledgedAt), desc(alertAcknowledgements.id))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const total = Number(totalRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    alertId: alert.id,
    summary,
    roster: rosterRows.map((row) => ({
      userId: row.userId,
      fullName: row.fullName,
      role: row.role,
      department: row.department ?? null,
      graduationYear: row.graduationYear ?? null,
      status: row.status,
      note: row.note ?? null,
      acknowledgedAt: row.acknowledgedAt.toISOString(),
    })),
    pagination: { page: query.page, pageSize: query.pageSize, total, totalPages },
  };
}
