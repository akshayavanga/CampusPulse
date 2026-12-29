import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { ValidatedRequestData } from '../middleware/validateRequest.ts';
import {
  archiveAnnouncement,
  createAnnouncement,
  getAnnouncementById,
  listAnnouncements,
  markAnnouncementRead,
  updateAnnouncement,
} from '../services/announcements.service.ts';
import type { PermissionSubject } from '../services/permissions.ts';
import type {
  CreateAnnouncementInput,
  ListAnnouncementsQuery,
  UpdateAnnouncementInput,
} from '../validators/announcement.validators.ts';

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

export async function handleListAnnouncements(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const query = validated.query as ListAnnouncementsQuery;
    const result = await listAnnouncements(toSubject(req), query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleGetAnnouncementById(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const announcement = await getAnnouncementById(toSubject(req), id);
    res.status(200).json({ announcement });
  } catch (error) {
    next(error);
  }
}

export async function handleCreateAnnouncement(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const body = validated.body as CreateAnnouncementInput;
    const result = await createAnnouncement(toSubject(req), body, getAuditContext(req));
    res.status(201).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleUpdateAnnouncement(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const body = validated.body as UpdateAnnouncementInput;
    const announcement = await updateAnnouncement(toSubject(req), id, body, getAuditContext(req));
    res.status(200).json({ announcement });
  } catch (error) {
    next(error);
  }
}

export async function handleArchiveAnnouncement(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const announcement = await archiveAnnouncement(toSubject(req), id, getAuditContext(req));
    res.status(200).json({ announcement });
  } catch (error) {
    next(error);
  }
}

export async function handleMarkAnnouncementRead(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const result = await markAnnouncementRead(toSubject(req), id);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}
