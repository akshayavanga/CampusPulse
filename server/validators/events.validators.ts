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

const isoDateSchema = z
  .string()
  .trim()
  .refine((val) => !Number.isNaN(Date.parse(val)), { message: 'Invalid date/time.' })
  .transform((val) => new Date(val));

export const activityStatusSchema = z.enum(['draft', 'published', 'cancelled', 'completed']);

export const createEventSchema = z
  .object({
    communityId: z.number().int().positive('Select a valid community/club.'),
    title: z
      .string()
      .trim()
      .min(2, 'Title must be at least 2 characters.')
      .max(160, 'Title must be at most 160 characters.'),
    titleTe: optionalTrimmedText(200),
    description: z.string().trim().max(5000).optional().default(''),
    descriptionTe: optionalTrimmedText(6000),
    location: z
      .string()
      .trim()
      .min(2, 'Location must be at least 2 characters.')
      .max(160, 'Location must be at most 160 characters.'),
    targetDepartment: optionalTrimmedText(100),
    targetGraduationYear: z
      .union([z.number().int().min(1950).max(2100), z.null()])
      .optional()
      .transform((v) => (v === undefined ? null : v)),
    startsAt: isoDateSchema,
    endsAt: isoDateSchema,
    capacity: z
      .union([z.number().int().min(1).max(50000), z.null()])
      .optional()
      .transform((v) => (v === undefined ? null : v)),
    status: z.enum(['draft', 'published']).optional().default('published'),
  })
  .strict()
  .refine((val) => val.endsAt.getTime() > val.startsAt.getTime(), {
    message: 'End time must be after start time.',
    path: ['endsAt'],
  });

export const updateEventSchema = z
  .object({
    title: z.string().trim().min(2).max(160).optional(),
    titleTe: optionalPatchTrimmedText(200),
    description: z.string().trim().max(5000).optional(),
    descriptionTe: optionalPatchTrimmedText(6000),
    location: z.string().trim().min(2).max(160).optional(),
    targetDepartment: optionalPatchTrimmedText(100),
    targetGraduationYear: z.union([z.number().int().min(1950).max(2100), z.null()]).optional(),
    startsAt: isoDateSchema.optional(),
    endsAt: isoDateSchema.optional(),
    capacity: z.union([z.number().int().min(1).max(50000), z.null()]).optional(),
    status: activityStatusSchema.optional(),
  })
  .strict()
  .refine((val) => Object.values(val).some((v) => v !== undefined), {
    message: 'Provide at least one field to update.',
  });

export const listEventsQuerySchema = z
  .object({
    communityId: z.coerce.number().int().positive().optional(),
    status: z.enum(['upcoming', 'past', 'draft', 'cancelled', 'all']).optional().default('upcoming'),
    search: z.string().trim().max(120).optional(),
    registeredOnly: z
      .union([z.literal('true'), z.literal('false')])
      .optional()
      .transform((v) => v === 'true'),
    managedOnly: z
      .union([z.literal('true'), z.literal('false')])
      .optional()
      .transform((v) => v === 'true'),
    page: z.coerce.number().int().min(1).max(500).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
  })
  .strict();

export const markAttendanceSchema = z
  .object({
    status: z.enum(['attended', 'registered']),
  })
  .strict();

export const eventParticipantParamSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    userId: z.coerce.number().int().positive(),
  })
  .strict();

export type CreateEventInput = z.infer<typeof createEventSchema>;
export type UpdateEventInput = z.infer<typeof updateEventSchema>;
export type ListEventsQuery = z.infer<typeof listEventsQuerySchema>;
export type MarkAttendanceInput = z.infer<typeof markAttendanceSchema>;
