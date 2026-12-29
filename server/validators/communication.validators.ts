import { z } from 'zod';

const optionalTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .optional()
    .nullable()
    .transform((val) => {
      if (val === undefined || val === null) return null;
      return val.length > 0 ? val : null;
    });

const optionalPatchTrimmedText = (maxLen: number) =>
  z
    .string()
    .trim()
    .max(maxLen)
    .nullable()
    .optional()
    .transform((val) => {
      if (val === undefined) return undefined;
      if (val === null) return null;
      return val.length > 0 ? val : null;
    });

const optionalDepartmentSchema = z
  .string()
  .trim()
  .max(100)
  .optional()
  .nullable()
  .transform((val) => {
    if (val === undefined || val === null) return null;
    return val.length > 0 ? val : null;
  });

const optionalGraduationYearSchema = z
  .union([
    z
      .number()
      .int('Graduation year must be a whole number.')
      .min(1950, 'Graduation year must be 1950 or later.')
      .max(2100, 'Graduation year must be 2100 or earlier.'),
    z.null(),
  ])
  .optional()
  .transform((val) => (val === undefined ? null : val));

export const userRoleSchema = z.enum(['student', 'organizer', 'faculty', 'admin']);

export const alertSeveritySchema = z.enum(['low', 'medium', 'high', 'critical']);
export const alertStatusSchema = z.enum(['active', 'resolved']);
export const alertAckStatusSchema = z.enum(['acknowledged', 'safe', 'need_help']);

export const noticePrioritySchema = z.enum(['low', 'normal', 'high', 'urgent']);
export const notificationTypeSchema = z.enum([
  'emergency_alert',
  'notice',
  'announcement',
  'event',
  'team',
  'document',
  'system',
]);

export const createAlertSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(160, 'Title must be at most 160 characters.'),
    titleTe: optionalTrimmedText(220),
    message: z
      .string()
      .trim()
      .min(5, 'Message must be at least 5 characters.')
      .max(3000, 'Message must be at most 3000 characters.'),
    messageTe: optionalTrimmedText(4000),
    instructions: optionalTrimmedText(2000),
    instructionsTe: optionalTrimmedText(2500),
    severity: alertSeveritySchema.default('medium'),
    targetDepartment: optionalDepartmentSchema,
    targetGraduationYear: optionalGraduationYearSchema,
    targetRole: userRoleSchema.nullable().optional().transform((v) => v ?? null),
  })
  .strict();

export const acknowledgeAlertSchema = z
  .object({
    status: alertAckStatusSchema.default('acknowledged'),
    note: optionalTrimmedText(500),
  })
  .strict();

export const resolveAlertSchema = z
  .object({
    resolutionNote: optionalTrimmedText(1000),
  })
  .strict();

export const listAlertsQuerySchema = z.object({
  status: z.enum(['active', 'resolved', 'all']).default('active'),
  severity: alertSeveritySchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const alertComplianceQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(50),
});

const isoDateSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Must be a valid ISO date/time string.',
  })
  .transform((val) => new Date(val));

export const createNoticeSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(160, 'Title must be at most 160 characters.'),
    titleTe: optionalTrimmedText(220),
    body: z
      .string()
      .trim()
      .min(5, 'Body must be at least 5 characters.')
      .max(5000, 'Body must be at most 5000 characters.'),
    bodyTe: optionalTrimmedText(6000),
    priority: noticePrioritySchema.default('normal'),
    targetDepartment: optionalDepartmentSchema,
    targetGraduationYear: optionalGraduationYearSchema,
    targetRole: userRoleSchema.nullable().optional().transform((v) => v ?? null),
    isPinned: z.boolean().default(false),
    requiresAcknowledgement: z.boolean().default(false),
    startsAt: isoDateSchema.optional(),
    expiresAt: isoDateSchema,
  })
  .strict()
  .superRefine((data, ctx) => {
    if (!(data.expiresAt instanceof Date) || Number.isNaN(data.expiresAt.getTime())) {
      return;
    }
    const start =
      data.startsAt instanceof Date && !Number.isNaN(data.startsAt.getTime())
        ? data.startsAt
        : new Date();
    if (data.expiresAt.getTime() <= start.getTime()) {
      ctx.addIssue({
        code: 'custom',
        path: ['expiresAt'],
        message: 'Expiry date/time must be after the start date/time.',
      });
    }
  });

export const updateNoticeSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Title must be at least 3 characters.')
      .max(160, 'Title must be at most 160 characters.')
      .optional(),
    titleTe: optionalPatchTrimmedText(220),
    body: z
      .string()
      .trim()
      .min(5, 'Body must be at least 5 characters.')
      .max(5000, 'Body must be at most 5000 characters.')
      .optional(),
    bodyTe: optionalPatchTrimmedText(6000),
    priority: noticePrioritySchema.optional(),
    targetDepartment: z
      .string()
      .trim()
      .max(100)
      .nullable()
      .optional()
      .transform((val) => {
        if (val === undefined) return undefined;
        if (val === null) return null;
        return val.length > 0 ? val : null;
      }),
    targetGraduationYear: z
      .union([z.number().int().min(1950).max(2100), z.null()])
      .optional(),
    targetRole: userRoleSchema.nullable().optional(),
    isPinned: z.boolean().optional(),
    requiresAcknowledgement: z.boolean().optional(),
    startsAt: isoDateSchema.optional(),
    expiresAt: isoDateSchema.optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((val) => val !== undefined), {
    message: 'Provide at least one field to update.',
  });

export const listNoticesQuerySchema = z.object({
  status: z.enum(['active', 'expired', 'archived', 'all']).default('active'),
  priority: noticePrioritySchema.optional(),
  pinnedOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
  search: z
    .string()
    .trim()
    .max(120)
    .optional()
    .transform((val) => (val && val.length > 0 ? val : undefined)),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const listNotificationsQuerySchema = z.object({
  status: z.enum(['active', 'archived', 'all']).default('active'),
  unreadOnly: z
    .enum(['true', 'false'])
    .optional()
    .transform((val) => val === 'true'),
  type: notificationTypeSchema.optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(50).default(20),
});

export const archiveNotificationSchema = z
  .object({
    archived: z.boolean().default(true),
  })
  .strict();

export function sanitizeNotificationLinkPath(raw: string | null | undefined): string | null {
  if (!raw || typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  if (!trimmed.startsWith('/')) return null;
  if (trimmed.startsWith('//') || trimmed.startsWith('/\\')) return null;
  if (/[\r\n]/.test(trimmed)) return null;
  if (trimmed.length > 255) return null;
  return trimmed;
}

export type CreateAlertInput = z.infer<typeof createAlertSchema>;
export type AcknowledgeAlertInput = z.infer<typeof acknowledgeAlertSchema>;
export type ResolveAlertInput = z.infer<typeof resolveAlertSchema>;
export type ListAlertsQuery = z.infer<typeof listAlertsQuerySchema>;
export type AlertComplianceQuery = z.infer<typeof alertComplianceQuerySchema>;

export type CreateNoticeInput = z.infer<typeof createNoticeSchema>;
export type UpdateNoticeInput = z.infer<typeof updateNoticeSchema>;
export type ListNoticesQuery = z.infer<typeof listNoticesQuerySchema>;

export type ListNotificationsQuery = z.infer<typeof listNotificationsQuerySchema>;
export type ArchiveNotificationInput = z.infer<typeof archiveNotificationSchema>;
