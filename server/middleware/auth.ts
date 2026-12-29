import type { NextFunction, Request, Response } from 'express';
import {
  findActiveSessionByToken,
  type AuthenticatedContext,
  type UserRole,
} from '../services/session.service.ts';

export interface AuthenticatedRequest extends Request {
  auth?: AuthenticatedContext;
  rawSessionToken?: string;
}

function extractBearerToken(req: Request): string | null {
  const header = req.header('authorization');
  if (!header) return null;

  const [scheme, token, extra] = header.trim().split(/\s+/);
  if (!scheme || scheme.toLowerCase() !== 'bearer' || !token || extra) {
    return null;
  }

  return token;
}

export const requireAuth = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: {
        code: 'AUTHENTICATION_REQUIRED',
        message: 'A valid Bearer session token is required.',
      },
    });
    return;
  }

  try {
    const context = await findActiveSessionByToken(token);
    if (!context) {
      res.status(401).json({
        error: {
          code: 'INVALID_OR_EXPIRED_SESSION',
          message: 'Your session is invalid, expired, or has been revoked.',
        },
      });
      return;
    }

    req.auth = context;
    req.rawSessionToken = token;
    next();
  } catch (error) {
    next(error);
  }
};

export const requireRole = (...allowedRoles: UserRole[]) => {
  return (req: AuthenticatedRequest, res: Response, next: NextFunction): void => {
    if (!req.auth) {
      res.status(401).json({
        error: {
          code: 'AUTHENTICATION_REQUIRED',
          message: 'Authentication is required to access this resource.',
        },
      });
      return;
    }

    if (!allowedRoles.includes(req.auth.user.role)) {
      res.status(403).json({
        error: {
          code: 'INSUFFICIENT_ROLE',
          message: 'You do not have permission to access this resource.',
        },
      });
      return;
    }

    next();
  };
};
