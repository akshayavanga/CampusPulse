import { and, count, desc, eq, gte, inArray, lte, type SQL } from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import { auditLogs, users } from '../../src/db/schema.ts';
import { extractPgErrorCode, isPgCheckViolation, isPgPermissionDenied } from '../db/errors.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { ListAuditLogsQuery } from '../validators/admin.validators.ts';
import { sanitizeAuditMetadata } from './auditSanitizer.ts';
import type { UserRole } from './userProjection.ts';

export { sanitizeAuditMetadata };

export type AuditAction = (typeof auditLogs.$inferInsert)['action'];

export type DbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface AuditRequestContext {
  requestId?: string | null;
  ipAddress?: string | null;
}

export interface AuditEntryInput {
  actorUserId: number | null;
  targetUserId?: number | null;
  action: AuditAction;
  resourceType: string;
  resourceId?: string | null;
  requestId?: string | null;
  ipAddress?: string | null;
  metadata?: Record<string, unknown>;
}


function normalizeBoundedText(
  value: string | null | undefined,
  maxLength: number,
): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, maxLength);
}

function normalizeResourceType(resourceType: string): string {
  const trimmed = resourceType.trim().slice(0, 60);
  if (trimmed.length < 2) {
    throw new AppError('Invalid audit resource type.', 500, 'AUDIT_WRITE_FAILED');
  }
  return trimmed;
}

/**
 * Append-only audit writer.
 *
 * Accepts either the primary Drizzle client or an active transaction executor so
 * audit events commit atomically with the corresponding application mutation.
 * Update and delete helpers are intentionally omitted to respect the database's
 * append-only triggers on public.audit_logs.
 */
export async function recordAuditEvent(
  executor: DbExecutor,
  entry: AuditEntryInput,
): Promise<{ id: number; createdAt: string }> {
  const safeMetadata = sanitizeAuditMetadata(entry.metadata);
  const resourceType = normalizeResourceType(entry.resourceType);
  const resourceId = normalizeBoundedText(entry.resourceId, 100);
  const requestId = normalizeBoundedText(entry.requestId, 64);
  const ipAddress = normalizeBoundedText(entry.ipAddress, 64);

  try {
    const [inserted] = await executor
      .insert(auditLogs)
      .values({
        actorUserId: entry.actorUserId,
        targetUserId: entry.targetUserId ?? null,
        action: entry.action,
        resourceType,
        resourceId,
        requestId,
        ipAddress,
        metadata: safeMetadata,
      })
      .returning({ id: auditLogs.id, createdAt: auditLogs.createdAt });

    return {
      id: inserted.id,
      createdAt: inserted.createdAt.toISOString(),
    };
  } catch (error) {
    const pgCode = extractPgErrorCode(error);
    console.error('Audit log insert failed:', {
      action: entry.action,
      resourceType,
      requestId,
      pgCode,
    });

    if (isPgCheckViolation(error)) {
      throw new AppError('Audit event failed validation constraints.', 500, 'AUDIT_WRITE_FAILED', {
        cause: error,
      });
    }
    if (isPgPermissionDenied(error)) {
      throw new AppError('Audit log write was denied by database policy.', 500, 'AUDIT_WRITE_FAILED', {
        cause: error,
      });
    }

    throw new AppError('Unable to record audit event.', 500, 'AUDIT_WRITE_FAILED', {
      cause: error,
    });
  }
}

export interface AuditActorSummary {
  id: number;
  fullName: string;
  role: UserRole;
}

export interface PublicAuditLogEntry {
  id: number;
  actorUserId: number | null;
  targetUserId: number | null;
  actor: AuditActorSummary | null;
  target: AuditActorSummary | null;
  action: AuditAction;
  resourceType: string;
  resourceId: string | null;
  requestId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

async function fetchUserSummaries(
  rows: Array<{ actorUserId: number | null; targetUserId: number | null }>,
): Promise<Map<number, AuditActorSummary>> {
  const uniqueIds = new Set<number>();
  for (const row of rows) {
    if (row.actorUserId !== null) uniqueIds.add(row.actorUserId);
    if (row.targetUserId !== null) uniqueIds.add(row.targetUserId);
  }

  const map = new Map<number, AuditActorSummary>();
  if (uniqueIds.size === 0) return map;

  // Explicit column selection omits email, studentId, and passwordHash.
  const summaries = await db
    .select({
      id: users.id,
      fullName: users.fullName,
      role: users.role,
    })
    .from(users)
    .where(inArray(users.id, [...uniqueIds]));

  for (const summary of summaries) {
    map.set(summary.id, summary);
  }
  return map;
}

function toPublicAuditLogEntry(
  row: typeof auditLogs.$inferSelect,
  summaries: Map<number, AuditActorSummary>,
): PublicAuditLogEntry {
  return {
    id: row.id,
    actorUserId: row.actorUserId,
    targetUserId: row.targetUserId,
    actor: row.actorUserId !== null ? (summaries.get(row.actorUserId) ?? null) : null,
    target: row.targetUserId !== null ? (summaries.get(row.targetUserId) ?? null) : null,
    action: row.action,
    resourceType: row.resourceType,
    resourceId: row.resourceId,
    requestId: row.requestId,
    ipAddress: row.ipAddress,
    // Re-sanitize on read as defense-in-depth against historical or unexpected metadata keys.
    metadata: sanitizeAuditMetadata(row.metadata),
    createdAt: row.createdAt.toISOString(),
  };
}

export async function listAuditLogs(query: ListAuditLogsQuery): Promise<{
  logs: PublicAuditLogEntry[];
  pagination: { page: number; pageSize: number; total: number; totalPages: number };
}> {
  const conditions: SQL[] = [];

  if (query.action) {
    conditions.push(eq(auditLogs.action, query.action));
  }
  if (query.actorUserId !== undefined) {
    conditions.push(eq(auditLogs.actorUserId, query.actorUserId));
  }
  if (query.targetUserId !== undefined) {
    conditions.push(eq(auditLogs.targetUserId, query.targetUserId));
  }
  if (query.from) {
    conditions.push(gte(auditLogs.createdAt, query.from));
  }
  if (query.to) {
    conditions.push(lte(auditLogs.createdAt, query.to));
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(auditLogs).where(whereClause),
    db
      .select()
      .from(auditLogs)
      .where(whereClause)
      // Stable deterministic ordering using timestamp + primary key tie-breaker.
      .orderBy(desc(auditLogs.createdAt), desc(auditLogs.id))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const summaries = await fetchUserSummaries(rows);
  const total = Number(countRows[0]?.total ?? 0);
  const totalPages = total === 0 ? 0 : Math.ceil(total / query.pageSize);

  return {
    logs: rows.map((row) => toPublicAuditLogEntry(row, summaries)),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages,
    },
  };
}

export async function getAuditLogById(auditLogId: number): Promise<PublicAuditLogEntry> {
  const [row] = await db
    .select()
    .from(auditLogs)
    .where(eq(auditLogs.id, auditLogId))
    .limit(1);

  if (!row) {
    throw new AppError('Audit log entry not found.', 404, 'AUDIT_LOG_NOT_FOUND');
  }

  const summaries = await fetchUserSummaries([row]);
  return toPublicAuditLogEntry(row, summaries);
}
