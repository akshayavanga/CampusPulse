import { Router } from 'express';
import {
  handleAcknowledgeAlert,
  handleCreateAlert,
  handleGetActiveAlerts,
  handleGetAlertById,
  handleGetAlertCompliance,
  handleListAlerts,
  handleResolveAlert,
} from '../controllers/alerts.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import {
  alertBroadcastRateLimiter,
  communicationMutationRateLimiter,
} from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  acknowledgeAlertSchema,
  alertComplianceQuerySchema,
  createAlertSchema,
  listAlertsQuerySchema,
  resolveAlertSchema,
} from '../validators/communication.validators.ts';

export const alertsRouter = Router();

alertsRouter.get('/active', requireAuth, handleGetActiveAlerts);

alertsRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listAlertsQuerySchema }),
  handleListAlerts,
);

alertsRouter.post(
  '/',
  requireAuth,
  requireRole('faculty', 'admin'),
  alertBroadcastRateLimiter,
  validateRequest({ body: createAlertSchema }),
  handleCreateAlert,
);

alertsRouter.get(
  '/:id',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleGetAlertById,
);

alertsRouter.post(
  '/:id/acknowledge',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: acknowledgeAlertSchema }),
  handleAcknowledgeAlert,
);

alertsRouter.post(
  '/:id/resolve',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: resolveAlertSchema }),
  handleResolveAlert,
);

alertsRouter.get(
  '/:id/compliance',
  requireAuth,
  requireRole('faculty', 'admin'),
  validateRequest({ params: idParamSchema, query: alertComplianceQuerySchema }),
  handleGetAlertCompliance,
);
