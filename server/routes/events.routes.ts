import { Router } from 'express';
import {
  handleCancelEventRegistration,
  handleCreateEvent,
  handleExportEventCsv,
  handleListEventRegistrations,
  handleListEvents,
  handleMarkEventAttendance,
  handleRegisterForEvent,
  handleUpdateEvent,
} from '../controllers/events.controller.ts';
import { requireAuth } from '../middleware/auth.ts';
import { communicationMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  createEventSchema,
  eventParticipantParamSchema,
  listEventsQuerySchema,
  markAttendanceSchema,
  updateEventSchema,
} from '../validators/events.validators.ts';

export const eventsRouter = Router();

eventsRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listEventsQuerySchema }),
  handleListEvents,
);

eventsRouter.post(
  '/',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ body: createEventSchema }),
  handleCreateEvent,
);

eventsRouter.patch(
  '/:id',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateEventSchema }),
  handleUpdateEvent,
);

eventsRouter.post(
  '/:id/register',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleRegisterForEvent,
);

eventsRouter.delete(
  '/:id/register',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleCancelEventRegistration,
);

eventsRouter.get(
  '/:id/registrations',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleListEventRegistrations,
);

eventsRouter.patch(
  '/:id/registrations/:userId/attendance',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: eventParticipantParamSchema, body: markAttendanceSchema }),
  handleMarkEventAttendance,
);

eventsRouter.get(
  '/:id/registrations/export',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleExportEventCsv,
);
