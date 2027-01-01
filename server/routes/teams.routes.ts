import { Router } from 'express';
import {
  handleApplyToTeam,
  handleCreateTeam,
  handleGetTeam,
  handleListTeams,
  handleReviewApplication,
  handleUpdateTeam,
  handleWithdrawApplication,
} from '../controllers/teams.controller.ts';
import { requireAuth } from '../middleware/auth.ts';
import { communicationMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  applyToTeamSchema,
  createTeamSchema,
  listTeamsQuerySchema,
  reviewApplicationSchema,
  teamApplicationParamSchema,
  updateTeamSchema,
} from '../validators/teams.validators.ts';

export const teamsRouter = Router();

teamsRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listTeamsQuerySchema }),
  handleListTeams,
);

teamsRouter.post(
  '/',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ body: createTeamSchema }),
  handleCreateTeam,
);

teamsRouter.get(
  '/:id',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleGetTeam,
);

teamsRouter.patch(
  '/:id',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateTeamSchema }),
  handleUpdateTeam,
);

teamsRouter.post(
  '/:id/apply',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: applyToTeamSchema }),
  handleApplyToTeam,
);

teamsRouter.delete(
  '/:id/applications/me',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleWithdrawApplication,
);

teamsRouter.patch(
  '/:id/applications/:applicationId',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: teamApplicationParamSchema, body: reviewApplicationSchema }),
  handleReviewApplication,
);
