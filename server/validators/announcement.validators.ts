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

const isoDateSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), {
    message: 'Must be a valid ISO date/time string.',
  })
  .transform((val) => new Date(val));

const categorySchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(2, 'Category must be at least 2 characters.')
  .max(40, 'Category must be at most 40 characters.');

/**
 * Matches the existing public.announcements schema in migration 0003_dev_duel_modules.sql.
 * Strict mode rejects unsupported fields (such as targetRole, expiresAt, or authorId)
 * rather than silently ignoring them.
 */
export const createAnnouncementSchema = z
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
    category: categorySchema.default('general'),
    targetDepartment: optionalDepartmentSchema,
    targetGraduationYear: optionalGraduationYearSchema,
    isPinned: z.boolean().default(false),
    publishedAt: isoDateSchema.optional(),
  })
  .strict();

export const updateAnnouncementSchema = z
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
    category: categorySchema.optional(),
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
    isPinned: z.boolean().optional(),
    publishedAt: isoDateSchema.optional(),
  })
  .strict()
  .refine((data) => Object.values(data).some((val) => val !== undefined), {
    message: 'Provide at least one field to update.',
  });

export const listAnnouncementsQuerySchema = z
  .object({
    status: z.enum(['active', 'archived', 'all']).default('active'),
    category: z
      .string()
      .trim()
      .toLowerCase()
      .min(2)
      .max(40)
      .optional(),
    pinnedOnly: z
      .enum(['true', 'false'])
      .optional()
      .transform((val) => val === 'true'),
    unreadOnly: z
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
  })
  .strict();

export const facultyDashboardQuerySchema = z
  .object({
    department: z
      .string()
      .trim()
      .max(100)
      .optional()
      .transform((val) => (val && val.length > 0 ? val : undefined)),
  })
  .strict();

export type CreateAnnouncementInput = z.infer<typeof createAnnouncementSchema>;
export type UpdateAnnouncementInput = z.infer<typeof updateAnnouncementSchema>;
export type ListAnnouncementsQuery = z.infer<typeof listAnnouncementsQuerySchema>;
export type FacultyDashboardQuery = z.infer<typeof facultyDashboardQuerySchema>;
