import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { ValidatedRequestData } from '../middleware/validateRequest.ts';
import {
  acknowledgeNotice,
  archiveNotice,
  createNotice,
  deleteNotice,
  getNoticeById,
  listNotices,
  updateNotice,
} from '../services/notices.service.ts';
import type { PermissionSubject } from '../services/permissions.ts';
import type {
  CreateNoticeInput,
  ListNoticesQuery,
  UpdateNoticeInput,
} from '../validators/communication.validators.ts';

function toSubject(req: AuthenticatedRequest): PermissionSubject {
  const user = req.auth!.user;
  return {
    id: user.id,
    role: user.role,
    department: user.department,
    graduationYear: user.graduationYear,
  };
}

function getAuditContext(req: AuthenticatedRequest & { requestId?: string }) {
  return {
    requestId: req.requestId ?? null,
    ipAddress: req.ip ?? null,
  };
}

export async function handleListNotices(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const query = validated.query as ListNoticesQuery;
    const result = await listNotices(toSubject(req), query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleGetNoticeById(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const notice = await getNoticeById(toSubject(req), id);
    res.status(200).json({ notice });
  } catch (error) {
    next(error);
  }
}

export async function handleCreateNotice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const body = validated.body as CreateNoticeInput;
    const result = await createNotice(toSubject(req), body, getAuditContext(req));
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleUpdateNotice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const body = validated.body as UpdateNoticeInput;
    const notice = await updateNotice(toSubject(req), id, body, getAuditContext(req));
    res.status(200).json({ notice });
  } catch (error) {
    next(error);
  }
}

export async function handleArchiveNotice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const notice = await archiveNotice(toSubject(req), id, getAuditContext(req));
    res.status(200).json({ notice });
  } catch (error) {
    next(error);
  }
}

export async function handleDeleteNotice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const result = await deleteNotice(toSubject(req), id, getAuditContext(req));
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleAcknowledgeNotice(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const result = await acknowledgeNotice(toSubject(req), id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
