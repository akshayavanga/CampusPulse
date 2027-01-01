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

const skillsArraySchema = z
  .array(z.string().trim().min(1).max(40))
  .max(15, 'At most 15 skills allowed.')
  .optional()
  .default([])
  .transform((arr) => {
    const seen = new Set<string>();
    const out: string[] = [];
    for (const item of arr) {
      const cleaned = item.trim();
      const key = cleaned.toLowerCase();
      if (cleaned && !seen.has(key)) {
        seen.add(key);
        out.push(cleaned);
      }
    }
    return out;
  });

export const createTeamSchema = z
  .object({
    title: z
      .string()
      .trim()
      .min(3, 'Team title must be at least 3 characters.')
      .max(140, 'Team title must be at most 140 characters.'),
    description: z
      .string()
      .trim()
      .min(10, 'Description must be at least 10 characters.')
      .max(3000, 'Description must be at most 3000 characters.'),
    requiredSkills: skillsArraySchema,
    department: optionalTrimmedText(100),
    graduationYear: z
      .union([z.number().int().min(1950).max(2100), z.null()])
      .optional()
      .transform((v) => (v === undefined ? null : v)),
    maxMembers: z.number().int().min(2).max(12).optional().default(4),
  })
  .strict();

export const updateTeamSchema = z
  .object({
    title: z.string().trim().min(3).max(140).optional(),
    description: z.string().trim().min(10).max(3000).optional(),
    requiredSkills: skillsArraySchema.optional(),
    department: z.string().trim().max(100).nullable().optional(),
    graduationYear: z.union([z.number().int().min(1950).max(2100), z.null()]).optional(),
    maxMembers: z.number().int().min(2).max(12).optional(),
    status: z.enum(['recruiting', 'full', 'closed']).optional(),
  })
  .strict()
  .refine((val) => Object.values(val).some((v) => v !== undefined), {
    message: 'Provide at least one field to update.',
  });

export const listTeamsQuerySchema = z
  .object({
    status: z.enum(['recruiting', 'full', 'closed', 'all']).optional().default('recruiting'),
    skill: z.string().trim().max(40).optional(),
    department: z.string().trim().max(100).optional(),
    search: z.string().trim().max(120).optional(),
    scope: z.enum(['discover', 'mine', 'applications']).optional().default('discover'),
    page: z.coerce.number().int().min(1).max(500).optional().default(1),
    pageSize: z.coerce.number().int().min(1).max(50).optional().default(20),
  })
  .strict();

export const applyToTeamSchema = z
  .object({
    message: z
      .string()
      .trim()
      .min(5, 'Application pitch must be at least 5 characters.')
      .max(1500, 'Application pitch must be at most 1500 characters.'),
    skills: skillsArraySchema,
  })
  .strict();

export const reviewApplicationSchema = z
  .object({
    decision: z.enum(['accepted', 'rejected']),
  })
  .strict();

export const teamApplicationParamSchema = z
  .object({
    id: z.coerce.number().int().positive(),
    applicationId: z.coerce.number().int().positive(),
  })
  .strict();

export type CreateTeamInput = z.infer<typeof createTeamSchema>;
export type UpdateTeamInput = z.infer<typeof updateTeamSchema>;
export type ListTeamsQuery = z.infer<typeof listTeamsQuerySchema>;
export type ApplyToTeamInput = z.infer<typeof applyToTeamSchema>;
export type ReviewApplicationInput = z.infer<typeof reviewApplicationSchema>;
