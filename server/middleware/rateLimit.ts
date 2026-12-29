import type { NextFunction, Request, Response } from 'express';

/**
 * In-memory sliding-window rate limiter.
 *
 * IMPORTANT: Suitable ONLY for the current single-instance development setup.
 * Counters live inside this Node.js process (reset on restart and not shared across
 * horizontally scaled instances). For multi-instance production deployments, replace
 * this store with Redis or a shared PostgreSQL-backed rate limiter.
 */

interface RateLimitOptions {
  windowMs: number;
  maxRequests: number;
  keyPrefix: string;
  keyResolver: (req: Request) => string;
  message?: string;
}

const buckets = new Map<string, number[]>();

export function resetRateLimiters(): void {
  buckets.clear();
}

function getClientIp(req: Request): string {
  return req.ip || req.socket.remoteAddress || 'unknown';
}

export function createRateLimiter(options: RateLimitOptions) {
  return (req: Request, res: Response, next: NextFunction): void => {
    const now = Date.now();
    const windowStart = now - options.windowMs;
    const key = `${options.keyPrefix}:${options.keyResolver(req)}`;

    const existing = buckets.get(key) ?? [];
    const recent = existing.filter((timestamp) => timestamp > windowStart);

    if (recent.length >= options.maxRequests) {
      const oldestInWindow = recent[0] ?? now;
      const retryAfterSeconds = Math.max(1, Math.ceil((oldestInWindow + options.windowMs - now) / 1000));
      res.setHeader('Retry-After', String(retryAfterSeconds));
      res.status(429).json({
        error: {
          code: 'RATE_LIMIT_EXCEEDED',
          message: options.message ?? 'Too many authentication attempts. Please try again later.',
          retryAfterSeconds,
        },
      });
      return;
    }

    recent.push(now);
    buckets.set(key, recent);

    // Opportunistic cleanup to keep memory bounded in long-running dev sessions.
    if (buckets.size > 5000) {
      for (const [bucketKey, timestamps] of buckets.entries()) {
        const active = timestamps.filter((t) => t > windowStart);
        if (active.length === 0) {
          buckets.delete(bucketKey);
        } else {
          buckets.set(bucketKey, active);
        }
      }
    }

    next();
  };
}

function emailOrIpKey(req: Request): string {
  const ip = getClientIp(req);
  const body = req.body as { email?: unknown } | undefined;
  const email =
    body && typeof body.email === 'string' ? body.email.trim().toLowerCase().slice(0, 254) : '';
  return email ? `${ip}:${email}` : ip;
}

export const registerRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'register',
  keyResolver: getClientIp,
});

export const loginRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 10,
  keyPrefix: 'login',
  keyResolver: emailOrIpKey,
});

export const bootstrapRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  keyPrefix: 'bootstrap',
  keyResolver: getClientIp,
});

function authenticatedUserOrIpKey(req: Request): string {
  const auth = (req as Request & { auth?: { user?: { id?: number } } }).auth;
  if (auth?.user?.id) {
    return `user:${auth.user.id}`;
  }
  return `ip:${getClientIp(req)}`;
}

export const profileUpdateRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: 'profile-update',
  keyResolver: authenticatedUserOrIpKey,
  message: 'Too many profile update requests. Please try again later.',
});

export const passwordChangeRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 5,
  keyPrefix: 'password-change',
  keyResolver: authenticatedUserOrIpKey,
  message: 'Too many password change attempts. Please try again later.',
});

export const sessionMutationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 30,
  keyPrefix: 'session-mutation',
  keyResolver: authenticatedUserOrIpKey,
  message: 'Too many session management requests. Please try again later.',
});

export const adminMutationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 60,
  keyPrefix: 'admin-mutation',
  keyResolver: authenticatedUserOrIpKey,
  message: 'Too many administrative requests. Please try again later.',
});

export const alertBroadcastRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 15,
  keyPrefix: 'alert-broadcast',
  keyResolver: authenticatedUserOrIpKey,
  message: 'Too many emergency alert broadcasts. Please wait before trying again.',
});

export const communicationMutationRateLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  maxRequests: 40,
  keyPrefix: 'communication-mutation',
  keyResolver: authenticatedUserOrIpKey,
  message: 'Too many communication requests. Please wait before trying again.',
});
