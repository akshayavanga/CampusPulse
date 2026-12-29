import type { NextFunction, Request, Response } from 'express';
import { db } from '../../src/db/index.ts';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { RequestWithId } from '../middleware/requestId.ts';
import { recordAuditEvent } from '../services/audit.service.ts';
import {
  bootstrapFirstAdmin,
  getBootstrapStatus,
  loginUser,
  registerStudent,
} from '../services/auth.service.ts';
import { changeOwnPassword } from '../services/profile.service.ts';
import {
  listActiveSessionsForUser,
  revokeAllUserSessions,
  revokeSessionByToken,
  revokeUserSessionById,
} from '../services/session.service.ts';
import type { ChangePasswordInput } from '../validators/auth.validators.ts';

function getAuditContext(req: RequestWithId) {
  return {
    requestId: req.requestId ?? null,
    ipAddress: req.ip || req.socket.remoteAddress || null,
  };
}

export const handleRegister = async (
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await registerStudent(
      req.body,
      req.header('user-agent'),
      getAuditContext(req),
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleLogin = async (
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const result = await loginUser(req.body, req.header('user-agent'), getAuditContext(req));
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleLogout = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (req.rawSessionToken) {
      const rawToken = req.rawSessionToken;
      const actor = req.auth;
      const auditContext = getAuditContext(req);
      await db.transaction(async (tx) => {
        const revoked = await revokeSessionByToken(rawToken, tx);
        if (revoked && actor) {
          await recordAuditEvent(tx, {
            actorUserId: actor.user.id,
            targetUserId: actor.user.id,
            action: 'user.logout',
            resourceType: 'session',
            resourceId: String(actor.sessionId),
            requestId: auditContext.requestId,
            ipAddress: auditContext.ipAddress,
            metadata: { sessionId: actor.sessionId },
          });
        }
      });
    }
    res.status(200).json({ message: 'Signed out successfully.' });
  } catch (error) {
    next(error);
  }
};

export const handleGetMe = (req: AuthenticatedRequest, res: Response): void => {
  if (!req.auth) {
    res.status(401).json({
      error: {
        code: 'AUTHENTICATION_REQUIRED',
        message: 'Authentication is required.',
      },
    });
    return;
  }

  res.status(200).json({
    user: req.auth.user,
    session: {
      id: req.auth.sessionId,
      expiresAt: req.auth.expiresAt,
    },
  });
};

export const handleListSessions = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }
    const activeSessions = await listActiveSessionsForUser(
      req.auth.user.id,
      req.auth.sessionId,
    );
    res.status(200).json({ sessions: activeSessions });
  } catch (error) {
    next(error);
  }
};

export const handleRevokeSession = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }

    const sessionId = Number(req.params['id']);
    if (sessionId === req.auth.sessionId) {
      throw new AppError(
        'Cannot revoke your current session here. Use sign out instead.',
        409,
        'CANNOT_REVOKE_CURRENT_SESSION',
      );
    }

    const actor = req.auth;
    const auditContext = getAuditContext(req);
    const revoked = await db.transaction(async (tx) => {
      const didRevoke = await revokeUserSessionById(actor.user.id, sessionId, tx);
      if (!didRevoke) {
        return false;
      }

      await recordAuditEvent(tx, {
        actorUserId: actor.user.id,
        targetUserId: actor.user.id,
        action: 'user.session_revoked',
        resourceType: 'session',
        resourceId: String(sessionId),
        requestId: auditContext.requestId,
        ipAddress: auditContext.ipAddress,
        metadata: {
          sessionId,
          scope: 'single_session',
        },
      });
      return true;
    });

    if (!revoked) {
      throw new AppError('Active session not found.', 404, 'SESSION_NOT_FOUND');
    }

    res.status(200).json({ message: 'Session revoked successfully.', sessionId });
  } catch (error) {
    next(error);
  }
};

export const handleRevokeOtherSessions = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }

    const actor = req.auth;
    const auditContext = getAuditContext(req);
    const revokedCount = await db.transaction(async (tx) => {
      const count = await revokeAllUserSessions(
        actor.user.id,
        { exceptSessionId: actor.sessionId },
        tx,
      );

      if (count > 0) {
        await recordAuditEvent(tx, {
          actorUserId: actor.user.id,
          targetUserId: actor.user.id,
          action: 'user.session_revoked',
          resourceType: 'session',
          resourceId: null,
          requestId: auditContext.requestId,
          ipAddress: auditContext.ipAddress,
          metadata: {
            scope: 'other_sessions',
            revokedCount: count,
            currentSessionPreserved: true,
          },
        });
      }

      return count;
    });

    res.status(200).json({
      message:
        revokedCount > 0
          ? 'Other active sessions revoked successfully.'
          : 'No other active sessions to revoke.',
      revokedCount,
      currentSessionPreserved: true,
    });
  } catch (error) {
    next(error);
  }
};

export const handleChangePassword = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }

    const payload = req.body as ChangePasswordInput;
    const result = await changeOwnPassword(req.auth.user.id, req.auth.sessionId, payload, {
      requestId: req.requestId ?? null,
      ipAddress: req.ip || req.socket.remoteAddress || null,
    });
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleBootstrapStatus = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const status = await getBootstrapStatus();
    res.status(200).json(status);
  } catch (error) {
    next(error);
  }
};

export const handleBootstrapAdmin = async (
  req: RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const bootstrapKey = req.header('x-admin-bootstrap-key')?.trim() ?? '';
    const result = await bootstrapFirstAdmin(
      req.body,
      bootstrapKey,
      req.header('user-agent'),
      getAuditContext(req),
    );
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
};
