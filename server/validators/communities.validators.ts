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

export const communityApprovalStatusSchema = z.enum(['pending', 'approved', 'rejected']);
export const membershipRoleSchema = z.enum(['member', 'moderator', 'lead']);

export const createCommunitySchema = z
  .object({
    name: z
      .string()
      .trim()
      .min(2, 'Club name must be at least 2 characters.')
      .max(120, 'Club name must be at most 120 characters.'),
    nameTe: optionalTrimmedText(160),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .regex(
        /^[a-z0-9]+(?:-[a-z0-9]+)*$/,
        'Slug may contain only lowercase letters, numbers, and hyphens.',
      )
      .min(2)
      .max(80)
      .optional(),
    description: z.string().trim().max(2000).optional().default(''),
    descriptionTe: optionalTrimmedText(2500),
    category: z
      .string()
      .trim()
      .min(2, 'Category must be at least 2 characters.')
      .max(60, 'Category must be at most 60 characters.'),
    isPublic: z.boolean().optional().default(true),
    facultyAdvisorId: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const updateCommunitySchema = z
  .object({
    name: z.string().trim().min(2).max(120).optional(),
    nameTe: optionalPatchTrimmedText(160),
    description: z.string().trim().max(2000).optional(),
    descriptionTe: optionalPatchTrimmedText(2500),
    category: z.string().trim().min(2).max(60).optional(),
    isPublic: z.boolean().optional(),
    isActive: z.boolean().optional(),
    facultyAdvisorId: z.number().int().positive().nullable().optional(),
  })
  .strict()
  .refine((val) => Object.values(val).some((v) => v !== undefined), {
    message: 'Provide at least one field to update.',
  });

export const reviewCommunitySchema = z
  .object({
    decision: z.enum(['approved', 'rejected']),
    reviewNote: optionalTrimmedText(500),
  })
  .strict();

export const listCommunitiesQuerySchema = z
  .object({
    search: z.string().trim().max(120).optional(),
    category: z.string().trim().max(60).optional(),
    approvalStatus: z.enum(['pending', 'approved', 'rejected', 'all']).optional(),
    mineOnly: z
      .union([z.literal('true'), z.literal('false')])
      .optional()
      .transform((v) => v === 'true'),
    page: z.coerce.number().int().min(1).max(500).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
  })
  .strict();

export const updateMemberRoleSchema = z
  .object({
    role: membershipRoleSchema,
  })
  .strict();

export const communityMemberParamSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    userId: z.coerce.number().int().positive(),
  })
  .strict();

export const createCommunityPostSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Post title must be at least 3 characters.')
      .max(160, 'Post title must be at most 160 characters.'),
    titleTe: optionalTrimmedText(220),
    body: z
      .string()
      .trim()
      .min(5, 'Post content must be at least 5 characters.')
      .max(5000, 'Post content must be at most 5000 characters.'),
    bodyTe: optionalTrimmedText(6000),
    isPinned: z.boolean().optional().default(false),
  })
  .strict();

export const communityPostParamSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    postId: z.coerce.number().int().positive(),
  })
  .strict();

export type CreateCommunityInput = z.infer<typeof createCommunitySchema>;
export type UpdateCommunityInput = z.infer<typeof updateCommunitySchema>;
export type ReviewCommunityInput = z.infer<typeof reviewCommunitySchema>;
export type ListCommunitiesQuery = z.infer<typeof listCommunitiesQuerySchema>;
export type CreateCommunityPostInput = z.infer<typeof createCommunityPostSchema>;
