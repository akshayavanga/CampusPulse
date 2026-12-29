export interface PgErrorLike {
  code?: unknown;
  constraint?: unknown;
  cause?: {
    code?: unknown;
    constraint?: unknown;
  };
}

export function extractPgErrorCode(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const err = error as PgErrorLike;
  if (typeof err.code === 'string') return err.code;
  if (err.cause && typeof err.cause.code === 'string') return err.cause.code;
  return null;
}

export function extractPgConstraintName(error: unknown): string | null {
  if (!error || typeof error !== 'object') return null;
  const err = error as PgErrorLike;
  if (typeof err.constraint === 'string') return err.constraint;
  if (err.cause && typeof err.cause.constraint === 'string') return err.cause.constraint;
  return null;
}

export function isPgUniqueViolation(error: unknown): boolean {
  return extractPgErrorCode(error) === '23505';
}

export function isPgCheckViolation(error: unknown): boolean {
  return extractPgErrorCode(error) === '23514';
}

export function isPgForeignKeyViolation(error: unknown): boolean {
  return extractPgErrorCode(error) === '23503';
}

export function isPgPermissionDenied(error: unknown): boolean {
  return extractPgErrorCode(error) === '42501';
}
