import { Router } from 'express';
import {
  handleArchiveNotification,
  handleGetUnreadCount,
  handleListNotifications,
  handleMarkAllNotificationsRead,
  handleMarkNotificationRead,
} from '../controllers/notifications.controller.ts';
import { requireAuth } from '../middleware/auth.ts';
import { communicationMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  archiveNotificationSchema,
  listNotificationsQuerySchema,
} from '../validators/communication.validators.ts';

export const notificationsRouter = Router();

notificationsRouter.get(
  '/unread-count',
  requireAuth,
  handleGetUnreadCount,
);

notificationsRouter.post(
  '/read-all',
  requireAuth,
  communicationMutationRateLimiter,
  handleMarkAllNotificationsRead,
);

notificationsRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listNotificationsQuerySchema }),
  handleListNotifications,
);

notificationsRouter.patch(
  '/:id/read',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleMarkNotificationRead,
);

notificationsRouter.patch(
  '/:id/archive',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: archiveNotificationSchema }),
  handleArchiveNotification,
);
