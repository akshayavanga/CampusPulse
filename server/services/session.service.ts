import crypto from 'node:crypto';
import { and, desc, eq, gt, isNull, ne } from 'drizzle-orm';
import { env } from '../config/env.ts';
import { db } from '../../src/db/index.ts';
import { sessions, users } from '../../src/db/schema.ts';
import { toSafeUser, type SafeUser, type UserRole } from './userProjection.ts';

export { toSafeUser, type SafeUser, type UserRole };

type SessionDbExecutor = typeof db | Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface PublicSession {
  id: number;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface AuthenticatedContext {
  sessionId: number;
  expiresAt: string;
  user: SafeUser;
}


export function generateSessionToken(): string {
  // 256-bit cryptographically secure opaque token.
  return crypto.randomBytes(32).toString('base64url');
}

export function hashSessionToken(rawToken: string): string {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function sanitizeUserAgent(userAgent?: string | null): string | null {
  if (!userAgent) return null;
  const trimmed = userAgent.trim();
  if (!trimmed) return null;
  return trimmed.slice(0, 255);
}

export async function createSession(
  userId: number,
  userAgent?: string | null,
  executor: SessionDbExecutor = db,
): Promise<{ sessionId: number; token: string; expiresAt: string }> {
  const token = generateSessionToken();
  const tokenHash = hashSessionToken(token);
  const now = new Date();
  const expiresAt = new Date(now.getTime() + env.auth.sessionTtlMs);

  const [created] = await executor
    .insert(sessions)
    .values({
      userId,
      tokenHash,
      userAgent: sanitizeUserAgent(userAgent),
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
    })
    .returning({ id: sessions.id, expiresAt: sessions.expiresAt });

  return {
    sessionId: created.id,
    token,
    expiresAt: created.expiresAt.toISOString(),
  };
}

export async function findActiveSessionByToken(
  rawToken: string,
): Promise<AuthenticatedContext | null> {
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const rows = await db
    .select({
      sessionId: sessions.id,
      expiresAt: sessions.expiresAt,
      user: users,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, tokenHash),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
        eq(users.isActive, true),
      ),
    )
    .limit(1);

  const match = rows[0];
  if (!match) {
    return null;
  }

  // Best-effort last_seen update; failure should not reject a valid session.
  db.update(sessions)
    .set({ lastSeenAt: now })
    .where(eq(sessions.id, match.sessionId))
    .catch((err) => console.error('Failed to update session last_seen_at:', err));

  return {
    sessionId: match.sessionId,
    expiresAt: match.expiresAt.toISOString(),
    user: toSafeUser(match.user),
  };
}

export async function revokeSessionByToken(
  rawToken: string,
  executor: SessionDbExecutor = db,
): Promise<boolean> {
  const tokenHash = hashSessionToken(rawToken);
  const now = new Date();

  const updated = await executor
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(eq(sessions.tokenHash, tokenHash), isNull(sessions.revokedAt)))
    .returning({ id: sessions.id });

  return updated.length > 0;
}

export async function listActiveSessionsForUser(
  userId: number,
  currentSessionId: number,
): Promise<PublicSession[]> {
  const now = new Date();

  const rows = await db
    .select({
      id: sessions.id,
      userAgent: sessions.userAgent,
      createdAt: sessions.createdAt,
      lastSeenAt: sessions.lastSeenAt,
      expiresAt: sessions.expiresAt,
    })
    .from(sessions)
    .where(
      and(
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .orderBy(desc(sessions.lastSeenAt));

  return rows.map((row) => ({
    id: row.id,
    userAgent: row.userAgent,
    createdAt: row.createdAt.toISOString(),
    lastSeenAt: row.lastSeenAt.toISOString(),
    expiresAt: row.expiresAt.toISOString(),
    isCurrent: row.id === currentSessionId,
  }));
}

export async function revokeUserSessionById(
  userId: number,
  sessionId: number,
  executor: SessionDbExecutor = db,
): Promise<boolean> {
  const now = new Date();

  const updated = await executor
    .update(sessions)
    .set({ revokedAt: now })
    .where(
      and(
        eq(sessions.id, sessionId),
        eq(sessions.userId, userId),
        isNull(sessions.revokedAt),
        gt(sessions.expiresAt, now),
      ),
    )
    .returning({ id: sessions.id });

  return updated.length > 0;
}

export async function revokeAllUserSessions(
  userId: number,
  options: { exceptSessionId?: number } = {},
  executor: SessionDbExecutor = db,
): Promise<number> {
  const now = new Date();
  const conditions = [
    eq(sessions.userId, userId),
    isNull(sessions.revokedAt),
    gt(sessions.expiresAt, now),
  ];

  if (options.exceptSessionId !== undefined) {
    conditions.push(ne(sessions.id, options.exceptSessionId));
  }

  const updated = await executor
    .update(sessions)
    .set({ revokedAt: now })
    .where(and(...conditions))
    .returning({ id: sessions.id });

  return updated.length;
}
