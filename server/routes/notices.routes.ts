import { Router } from 'express';
import {
  handleAcknowledgeNotice,
  handleArchiveNotice,
  handleCreateNotice,
  handleDeleteNotice,
  handleGetNoticeById,
  handleListNotices,
  handleUpdateNotice,
} from '../controllers/notices.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { communicationMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  createNoticeSchema,
  listNoticesQuerySchema,
  updateNoticeSchema,
} from '../validators/communication.validators.ts';

export const noticesRouter = Router();

noticesRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listNoticesQuerySchema }),
  handleListNotices,
);

noticesRouter.post(
  '/',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ body: createNoticeSchema }),
  handleCreateNotice,
);

noticesRouter.get(
  '/:id',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleGetNoticeById,
);

noticesRouter.patch(
  '/:id',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateNoticeSchema }),
  handleUpdateNotice,
);

noticesRouter.post(
  '/:id/archive',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleArchiveNotice,
);

noticesRouter.delete(
  '/:id',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleDeleteNotice,
);

noticesRouter.post(
  '/:id/acknowledge',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleAcknowledgeNotice,
);
