import { Router } from 'express';
import {
  handleArchiveCommunityPost,
  handleCreateCommunity,
  handleCreateCommunityPost,
  handleGetCommunity,
  handleJoinCommunity,
  handleLeaveCommunity,
  handleListCommunities,
  handleListCommunityMembers,
  handleListCommunityPosts,
  handleRemoveMember,
  handleReviewCommunity,
  handleUpdateCommunity,
  handleUpdateMemberRole,
} from '../controllers/communities.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { communicationMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { idParamSchema } from '../validators/auth.validators.ts';
import {
  communityMemberParamSchema,
  communityPostParamSchema,
  createCommunityPostSchema,
  createCommunitySchema,
  listCommunitiesQuerySchema,
  reviewCommunitySchema,
  updateCommunitySchema,
  updateMemberRoleSchema,
} from '../validators/communities.validators.ts';

export const communitiesRouter = Router();

communitiesRouter.get(
  '/',
  requireAuth,
  validateRequest({ query: listCommunitiesQuerySchema }),
  handleListCommunities,
);

communitiesRouter.post(
  '/',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ body: createCommunitySchema }),
  handleCreateCommunity,
);

communitiesRouter.get(
  '/:id',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleGetCommunity,
);

communitiesRouter.patch(
  '/:id',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateCommunitySchema }),
  handleUpdateCommunity,
);

communitiesRouter.post(
  '/:id/review',
  requireAuth,
  requireRole('faculty', 'admin'),
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: reviewCommunitySchema }),
  handleReviewCommunity,
);

communitiesRouter.post(
  '/:id/join',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleJoinCommunity,
);

communitiesRouter.delete(
  '/:id/leave',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleLeaveCommunity,
);

communitiesRouter.get(
  '/:id/members',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleListCommunityMembers,
);

communitiesRouter.patch(
  '/:id/members/:userId',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: communityMemberParamSchema, body: updateMemberRoleSchema }),
  handleUpdateMemberRole,
);

communitiesRouter.delete(
  '/:id/members/:userId',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: communityMemberParamSchema }),
  handleRemoveMember,
);

communitiesRouter.get(
  '/:id/posts',
  requireAuth,
  validateRequest({ params: idParamSchema }),
  handleListCommunityPosts,
);

communitiesRouter.post(
  '/:id/posts',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: createCommunityPostSchema }),
  handleCreateCommunityPost,
);

communitiesRouter.delete(
  '/:id/posts/:postId',
  requireAuth,
  communicationMutationRateLimiter,
  validateRequest({ params: communityPostParamSchema }),
  handleArchiveCommunityPost,
);
