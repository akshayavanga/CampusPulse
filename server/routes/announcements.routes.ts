import { Router } from 'express';
import {
  handleArchiveAnnouncement,
  handleCreateAnnouncement,
  handleGetAnnouncementById,
  handleListAnnouncements,
  handleMarkAnnouncementRead,
  handleUpdateAnnouncement,
} from '../controllers/announcements.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { communicationMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  createAnnouncementSchema,
  listAnnouncementsQuerySchema,
  updateAnnouncementSchema,
} from '../validators/announcement.validators.ts';

export const announcementsRouter = Router();

announcementsRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listAnnouncementsQuerySchema }),
  handleListAnnouncements,
);

announcementsRouter.post(
  '/',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ body: createAnnouncementSchema }),
  handleCreateAnnouncement,
);

announcementsRouter.get(
  '/:id',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleGetAnnouncementById,
);

announcementsRouter.patch(
  '/:id',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateAnnouncementSchema }),
  handleUpdateAnnouncement,
);

announcementsRouter.post(
  '/:id/archive',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleArchiveAnnouncement,
);

announcementsRouter.post(
  '/:id/read',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleMarkAnnouncementRead,
);
