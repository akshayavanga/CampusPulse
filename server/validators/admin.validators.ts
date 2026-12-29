import { z } from 'zod';
import { roleValues } from './auth.validators.ts';

export const auditActionValues = [
  'user.registered',
  'user.login_succeeded',
  'user.login_failed',
  'user.logout',
  'user.profile_updated',
  'user.password_changed',
  'user.session_revoked',
  'admin.bootstrap_completed',
  'admin.role_updated',
  'admin.user_deactivated',
  'admin.user_reactivated',
  'admin.sessions_revoked',
  'announcement.published',
  'announcement.updated',
  'announcement.archived',
  'notice.published',
  'notice.updated',
  'notice.archived',
  'notice.deleted',
  'alert.broadcasted',
  'alert.resolved',
  'event.created',
  'event.updated',
  'event.cancelled',
  'event.attendance_marked',
  'community.created',
  'community.updated',
  'team.created',
  'team.closed',
  'document.uploaded',
  'document.deleted',
] as const;

export function escapeLikePattern(raw: string): string {
  return raw.replace(/[\\%_]/g, '\\$&');
}

const booleanQuerySchema = z.enum(['true', 'false']).transform((val) => val === 'true');

const paginationPageSchema = z.coerce
  .number()
  .int('Page must be a whole number.')
  .min(1, 'Page must be at least 1.')
  .max(10000, 'Page is out of bounds.')
  .default(1);

function createPageSizeSchema(defaultSize: number) {
  return z.coerce
    .number()
    .int('Page size must be a whole number.')
    .min(1, 'Page size must be at least 1.')
    .max(100, 'Page size must be at most 100.')
    .default(defaultSize);
}

const dateOnlyPattern = /^\d{4}-\d{2}-\d{2}$/;

function parseDateBoundary(raw: string, boundary: 'start' | 'end'): Date | null {
  const trimmed = raw.trim();
  if (dateOnlyPattern.test(trimmed)) {
    const iso =
      boundary === 'start' ? `${trimmed}T00:00:00.000Z` : `${trimmed}T23:59:59.999Z`;
    const date = new Date(iso);
    return Number.isNaN(date.getTime()) ? null : date;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

const dateStartSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform((val, ctx) => {
    const parsed = parseDateBoundary(val, 'start');
    if (!parsed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid "from" date. Use ISO-8601 timestamp or YYYY-MM-DD.',
      });
      return z.NEVER;
    }
    return parsed;
  });

const dateEndSchema = z
  .string()
  .trim()
  .min(1)
  .max(64)
  .transform((val, ctx) => {
    const parsed = parseDateBoundary(val, 'end');
    if (!parsed) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: 'Invalid "to" date. Use ISO-8601 timestamp or YYYY-MM-DD.',
      });
      return z.NEVER;
    }
    return parsed;
  });

export const listAdminUsersQuerySchema = z
  .object({
    search: z
      .string()
      .trim()
      .max(120, 'Search query must be at most 120 characters.')
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
    role: z.enum(roleValues).optional(),
    isActive: booleanQuerySchema.optional(),
    page: paginationPageSchema,
    pageSize: createPageSizeSchema(20),
  })
  .strict();

export const updateUserStatusSchema = z
  .object({
    isActive: z.boolean(),
  })
  .strict();

export const listAuditLogsQuerySchema = z
  .object({
    action: z.enum(auditActionValues).optional(),
    actorUserId: z.coerce.number().int().positive('actorUserId must be a positive integer.').optional(),
    targetUserId: z.coerce.number().int().positive('targetUserId must be a positive integer.').optional(),
    from: dateStartSchema.optional(),
    to: dateEndSchema.optional(),
    page: paginationPageSchema,
    pageSize: createPageSizeSchema(25),
  })
  .strict()
  .refine(
    (query) => {
      if (query.from && query.to) {
        return query.from.getTime() <= query.to.getTime();
      }
      return true;
    },
    { message: '"from" date must be earlier than or equal to "to" date.', path: ['from'] },
  );

export type ListAdminUsersQuery = z.infer<typeof listAdminUsersQuerySchema>;
export type UpdateUserStatusInput = z.infer<typeof updateUserStatusSchema>;
export type ListAuditLogsQuery = z.infer<typeof listAuditLogsQuerySchema>;
