import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { RequestWithId } from '../middleware/requestId.ts';
import type { ValidatedRequestData } from '../middleware/validateRequest.ts';
import {
  getUserDetailForAdmin,
  listUsersForAdminPaginated,
  revokeUserSessionsByAdmin,
  updateUserActiveStatusByAdmin,
} from '../services/admin.service.ts';
import { getAuditLogById, listAuditLogs } from '../services/audit.service.ts';
import { updateUserRoleByAdmin } from '../services/auth.service.ts';
import type { UserRole } from '../services/userProjection.ts';
import type {
  ListAdminUsersQuery,
  ListAuditLogsQuery,
  UpdateUserStatusInput,
} from '../validators/admin.validators.ts';

function getAuditContext(req: RequestWithId) {
  return {
    requestId: req.requestId ?? null,
    ipAddress: req.ip || req.socket.remoteAddress || null,
  };
}

function getValidated<T>(res: Response, key: keyof ValidatedRequestData): T {
  const validated = res.locals['validated'] as ValidatedRequestData | undefined;
  return validated?.[key] as T;
}

export const handleStudentAccess = (req: AuthenticatedRequest, res: Response): void => {
  res.status(200).json({
    scope: 'student',
    authorized: true,
    role: req.auth?.user.role ?? null,
    message: 'Student-level access verified.',
  });
};

export const handleFacultyAccess = (req: AuthenticatedRequest, res: Response): void => {
  res.status(200).json({
    scope: 'faculty',
    authorized: true,
    role: req.auth?.user.role ?? null,
    message: 'Faculty-level access verified.',
  });
};

export const handleAdminAccess = (req: AuthenticatedRequest, res: Response): void => {
  res.status(200).json({
    scope: 'admin',
    authorized: true,
    role: req.auth?.user.role ?? null,
    message: 'Administrator access verified.',
  });
};

export const handleAdminListUsers = async (
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = getValidated<ListAdminUsersQuery>(res, 'query');
    const result = await listUsersForAdminPaginated(query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleAdminGetUserDetail = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const targetUserId = Number(req.params['id']);
    const user = await getUserDetailForAdmin(targetUserId);
    res.status(200).json({ user });
  } catch (error) {
    next(error);
  }
};

export const handleAdminUpdateUserRole = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }
    const targetUserId = Number(req.params['id']);
    const { role } = req.body as { role: UserRole };
    const updatedUser = await updateUserRoleByAdmin(
      req.auth.user.id,
      targetUserId,
      role,
      getAuditContext(req),
    );
    res.status(200).json({ user: updatedUser });
  } catch (error) {
    next(error);
  }
};

export const handleAdminUpdateUserStatus = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }
    const targetUserId = Number(req.params['id']);
    const { isActive } = req.body as UpdateUserStatusInput;
    const result = await updateUserActiveStatusByAdmin(
      req.auth.user.id,
      targetUserId,
      isActive,
      getAuditContext(req),
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleAdminRevokeUserSessions = async (
  req: AuthenticatedRequest & RequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }
    const targetUserId = Number(req.params['id']);
    const result = await revokeUserSessionsByAdmin(
      req.auth.user.id,
      req.auth.sessionId,
      targetUserId,
      getAuditContext(req),
    );
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleAdminListAuditLogs = async (
  _req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const query = getValidated<ListAuditLogsQuery>(res, 'query');
    const result = await listAuditLogs(query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};

export const handleAdminGetAuditLog = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const auditLogId = Number(req.params['id']);
    const log = await getAuditLogById(auditLogId);
    res.status(200).json({ log });
  } catch (error) {
    next(error);
  }
};
