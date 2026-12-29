import type { users } from '../../src/db/schema.ts';

export type UserRole = (typeof users.$inferSelect)['role'];

export interface SafeUser {
  id: number;
  email: string;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

/**
 * Safe profile projection returned by /api/users/me endpoints.
 * Intentionally omits passwordHash, token hashes, and private studentId.
 */
export interface SafeProfile {
  id: number;
  email: string;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  bio: string;
  interests: string[];
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export type SelectedProfileRow = {
  id: number;
  email: string;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  bio: string;
  interests: string[];
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
};

export type SafeUserSourceRow = {
  id: number;
  email: string;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: Date | null;
  createdAt: Date;
};

export const toSafeUser = (row: SafeUserSourceRow): SafeUser => ({
  id: row.id,
  email: row.email,
  fullName: row.fullName,
  department: row.department,
  graduationYear: row.graduationYear,
  role: row.role,
  isActive: row.isActive,
  lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
});

export const toSafeProfile = (row: SelectedProfileRow): SafeProfile => ({
  id: row.id,
  email: row.email,
  fullName: row.fullName,
  department: row.department,
  graduationYear: row.graduationYear,
  bio: row.bio,
  interests: [...row.interests],
  role: row.role,
  isActive: row.isActive,
  lastLoginAt: row.lastLoginAt ? row.lastLoginAt.toISOString() : null,
  createdAt: row.createdAt.toISOString(),
  updatedAt: row.updatedAt.toISOString(),
});
