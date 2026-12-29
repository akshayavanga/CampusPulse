import { z } from 'zod';

const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .email('Please provide a valid email address.')
  .max(254, 'Email address is too long.');

export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters long.')
  .max(128, 'Password must be at most 128 characters long.')
  .regex(/[A-Za-z]/, 'Password must include at least one letter.')
  .regex(/[0-9!@#$%^&*()_+\-=[\]{};':"\\|,.<>/?]/, 'Password must include at least one number or symbol.');

const fullNameSchema = z
  .string()
  .trim()
  .min(2, 'Full name must be at least 2 characters long.')
  .max(120, 'Full name must be at most 120 characters long.');

const optionalDepartmentSchema = z
  .string()
  .trim()
  .max(100, 'Department name must be at most 100 characters long.')
  .optional()
  .nullable()
  .transform((val) => (val && val.length > 0 ? val : null));

const optionalGradYearSchema = z
  .union([z.coerce.number().int().min(1950).max(2100), z.null(), z.literal('')])
  .optional()
  .transform((val) => (val === '' || val === undefined ? null : val));

// .strict() blocks privilege-escalation payloads such as { role: "admin" } on registration.
export const registerSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    department: optionalDepartmentSchema,
    graduationYear: optionalGradYearSchema,
  })
  .strict();

export const loginSchema = z
  .object({
    email: emailSchema,
    password: z
      .string()
      .min(1, 'Password is required.')
      .max(128, 'Password must be at most 128 characters long.'),
  })
  .strict();

export const bootstrapAdminSchema = z
  .object({
    fullName: fullNameSchema,
    email: emailSchema,
    password: passwordSchema,
    department: optionalDepartmentSchema,
  })
  .strict();

export const roleValues = ['student', 'organizer', 'faculty', 'admin'] as const;

export const updateRoleSchema = z
  .object({
    role: z.enum(roleValues),
  })
  .strict();

export const idParamSchema = z
  .object({
    id: z.coerce.number().int().positive('Identifier must be a positive integer.'),
  })
  .strict();

export const changePasswordSchema = z
  .object({
    currentPassword: z
      .string()
      .min(1, 'Current password is required.')
      .max(128, 'Password must be at most 128 characters long.'),
    newPassword: passwordSchema,
    // Keep the current session active by default; callers opt in to revoking other sessions.
    revokeOtherSessions: z.boolean().optional().default(false),
  })
  .strict();

export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
