import { Router } from 'express';
import { handleGetOwnProfile, handleUpdateOwnProfile } from '../controllers/user.controller.ts';
import { requireAuth } from '../middleware/auth.ts';
import { profileUpdateRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { updateProfileSchema } from '../validators/user.validators.ts';

export const userRouter = Router();

userRouter.get('/me', requireAuth, handleGetOwnProfile);

userRouter.patch(
  '/me',
  requireAuth,
  profileUpdateRateLimiter,
  validateRequest({ body: updateProfileSchema }),
  handleUpdateOwnProfile,
);
