import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { ValidatedRequestData } from '../middleware/validateRequest.ts';
import {
  getUnreadNotificationCount,
  listUserNotifications,
  markAllNotificationsRead,
  markNotificationRead,
  setNotificationArchived,
} from '../services/notifications.service.ts';
import type {
  ArchiveNotificationInput,
  ListNotificationsQuery,
} from '../validators/communication.validators.ts';

export async function handleListNotifications(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const query = validated.query as ListNotificationsQuery;
    const result = await listUserNotifications(req.auth!.user.id, query);
    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
}

export async function handleGetUnreadCount(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const unreadCount = await getUnreadNotificationCount(req.auth!.user.id);
    res.status(200).json({ unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function handleMarkNotificationRead(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const notification = await markNotificationRead(req.auth!.user.id, id);
    const unreadCount = await getUnreadNotificationCount(req.auth!.user.id);
    res.status(200).json({ notification, unreadCount });
  } catch (error) {
    next(error);
  }
}

export async function handleMarkAllNotificationsRead(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const updatedCount = await markAllNotificationsRead(req.auth!.user.id);
    res.status(200).json({ updatedCount, unreadCount: 0 });
  } catch (error) {
    next(error);
  }
}

export async function handleArchiveNotification(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const { id } = validated.params as { id: number };
    const body = validated.body as ArchiveNotificationInput;
    const notification = await setNotificationArchived(req.auth!.user.id, id, body.archived);
    const unreadCount = await getUnreadNotificationCount(req.auth!.user.id);
    res.status(200).json({ notification, unreadCount });
  } catch (error) {
    next(error);
  }
}
