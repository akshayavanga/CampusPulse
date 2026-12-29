import { z } from 'zod';

function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

function deduplicateInterests(values: string[]): string[] {
  const seen = new Set<string>();
  const normalized: string[] = [];

  for (const raw of values) {
    const clean = collapseWhitespace(raw);
    if (!clean) continue;
    const key = clean.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    normalized.push(clean);
  }

  return normalized;
}

const editableFullNameSchema = z
  .string()
  .transform(collapseWhitespace)
  .pipe(
    z
      .string()
      .min(2, 'Full name must be at least 2 characters long.')
      .max(120, 'Full name must be at most 120 characters long.'),
  );

const editableDepartmentSchema = z
  .union([z.string(), z.null()])
  .transform((val) => {
    if (val === null) return null;
    const clean = collapseWhitespace(val);
    return clean.length > 0 ? clean : null;
  })
  .pipe(
    z
      .string()
      .max(100, 'Department name must be at most 100 characters long.')
      .nullable(),
  );

const editableGraduationYearSchema = z
  .union([
    z
      .number()
      .int('Graduation year must be a whole number.')
      .min(1950, 'Graduation year must be between 1950 and 2100.')
      .max(2100, 'Graduation year must be between 1950 and 2100.'),
    z.null(),
    z.literal(''),
  ])
  .transform((val) => (val === '' ? null : val));

const editableBioSchema = z
  .string()
  .transform((val) => val.trim())
  .pipe(z.string().max(500, 'Bio must be at most 500 characters long.'));

const editableInterestsSchema = z
  .array(
    z
      .string()
      .transform(collapseWhitespace)
      .pipe(
        z
          .string()
          .min(1, 'Each interest must contain at least 1 character.')
          .max(40, 'Each interest must be at most 40 characters long.'),
      ),
  )
  .max(15, 'You can list at most 15 interests.')
  .transform(deduplicateInterests);

/**
 * Strict allowlist of self-editable profile fields.
 * .strict() rejects attempts to modify role, email, isActive, studentId, passwordHash,
 * id, timestamps, or any other unrecognized field with HTTP 400 VALIDATION_ERROR.
 */
export const updateProfileSchema = z
  .object({
    fullName: editableFullNameSchema.optional(),
    department: editableDepartmentSchema.optional(),
    graduationYear: editableGraduationYearSchema.optional(),
    bio: editableBioSchema.optional(),
    interests: editableInterestsSchema.optional(),
  })
  .strict()
  .refine(
    (payload) =>
      payload.fullName !== undefined ||
      payload.department !== undefined ||
      payload.graduationYear !== undefined ||
      payload.bio !== undefined ||
      payload.interests !== undefined,
    { message: 'Provide at least one editable profile field to update.' },
  );

export type UpdateProfileInput = z.infer<typeof updateProfileSchema>;
