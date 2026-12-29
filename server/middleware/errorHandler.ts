import type { NextFunction, Request, Response } from 'express';
import { extractPgErrorCode } from '../db/errors.ts';
import type { RequestWithId } from './requestId.ts';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;

  constructor(message: string, statusCode = 500, code = 'INTERNAL_ERROR', options?: ErrorOptions) {
    super(message, options);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
  }
}

export const apiNotFoundHandler = (req: RequestWithId, res: Response): void => {
  res.status(404).json({
    error: {
      code: 'ROUTE_NOT_FOUND',
      message: `API endpoint not found: ${req.method} ${req.originalUrl}`,
      requestId: req.requestId ?? null,
    },
  });
};

const PHASE2B_TABLES = [
  'announcements',
  'announcement_reads',
  'notices',
  'notice_acknowledgements',
  'emergency_alerts',
  'alert_acknowledgements',
  'project_teams',
  'team_members',
  'team_applications',
  'documents',
  'document_blobs',
  'notifications',
] as const;

const PHASE2B_ADDED_COLUMNS = [
  'name_te',
  'description_te',
  'title_te',
  'is_active',
  'faculty_advisor_id',
  'target_department',
  'target_graduation_year',
  'target_role',
  'requires_acknowledgement',
  'attendance_marked_at',
  'attendance_marked_by_id',
  'registrations.updated_at',
] as const;

const PHASE2B_ENUMS = [
  'notice_priority',
  'alert_severity',
  'alert_status',
  'alert_ack_status',
  'team_status',
  'team_member_role',
  'team_application_status',
  'document_category',
  'notification_type',
] as const;

function extractErrorMessage(err: unknown): string {
  if (!err || typeof err !== 'object') return '';
  const direct = (err as { message?: unknown }).message;
  const cause = (err as { cause?: { message?: unknown } }).cause?.message;
  return [typeof direct === 'string' ? direct : '', typeof cause === 'string' ? cause : '']
    .join(' ')
    .toLowerCase();
}

/**
 * Identifies PostgreSQL errors specifically caused by unapplied migration 0003.
 * Unrelated typos or bugs in Phase 1/2A tables/columns/objects return false so they surface as 500.
 */
export function isPendingMigration0003Error(pgCode: string | null, err: unknown): boolean {
  if (!pgCode) return false;
  const msg = extractErrorMessage(err);

  if (pgCode === '42P01') {
    return PHASE2B_TABLES.some((tbl) => msg.includes(tbl));
  }
  if (pgCode === '42703') {
    return (
      PHASE2B_ADDED_COLUMNS.some((col) => msg.includes(col)) ||
      (msg.includes('registrations') && msg.includes('updated_at'))
    );
  }
  if (pgCode === '42704') {
    return PHASE2B_ENUMS.some((typeName) => msg.includes(typeName));
  }
  return false;
}

export const errorHandler = (
  err: unknown,
  req: RequestWithId,
  res: Response,
  _next: NextFunction,
): void => {
  if (err instanceof AppError) {
    if (err.statusCode >= 500) {
      console.error(`[API Error] ${req.requestId ?? 'no-id'}:`, err);
    }
    res.status(err.statusCode).json({
      error: {
        code: err.code,
        message: err.message,
        requestId: req.requestId ?? null,
      },
    });
    return;
  }

  const pgCode = extractPgErrorCode(err);
  if (isPendingMigration0003Error(pgCode, err)) {
    res.status(503).json({
      error: {
        code: 'SCHEMA_MIGRATION_PENDING',
        message: 'This feature requires migration 0003_dev_duel_modules.sql to be applied to the database.',
        requestId: req.requestId ?? null,
      },
    });
    return;
  }

  console.error(`[Unhandled API Error] ${req.requestId ?? 'no-id'}:`, err);
  res.status(500).json({
    error: {
      code: 'INTERNAL_ERROR',
      message: 'An unexpected server error occurred.',
      requestId: req.requestId ?? null,
    },
  });
};
