import { Router } from 'express';
import {
  handleBootstrapAdmin,
  handleBootstrapStatus,
  handleChangePassword,
  handleGetMe,
  handleListSessions,
  handleLogin,
  handleLogout,
  handleRegister,
  handleRevokeOtherSessions,
  handleRevokeSession,
} from '../controllers/auth.controller.ts';
import { requireAuth } from '../middleware/auth.ts';
import {
  bootstrapRateLimiter,
  loginRateLimiter,
  passwordChangeRateLimiter,
  registerRateLimiter,
  sessionMutationRateLimiter,
} from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import {
  bootstrapAdminSchema,
  changePasswordSchema,
  idParamSchema,
  loginSchema,
  registerSchema,
} from '../validators/auth.validators.ts';

export const authRouter = Router();

authRouter.post(
  '/register',
  registerRateLimiter,
  validateRequest({ body: registerSchema }),
  handleRegister,
);

authRouter.post(
  '/login',
  loginRateLimiter,
  validateRequest({ body: loginSchema }),
  handleLogin,
);

authRouter.post('/logout', requireAuth, handleLogout);
authRouter.get('/me', requireAuth, handleGetMe);
authRouter.post(
  '/change-password',
  requireAuth,
  passwordChangeRateLimiter,
  validateRequest({ body: changePasswordSchema }),
  handleChangePassword,
);
authRouter.get('/sessions', requireAuth, handleListSessions);
authRouter.post(
  '/sessions/revoke-others',
  requireAuth,
  sessionMutationRateLimiter,
  handleRevokeOtherSessions,
);
authRouter.delete(
  '/sessions/:id',
  requireAuth,
  sessionMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleRevokeSession,
);

authRouter.get('/bootstrap-status', handleBootstrapStatus);
authRouter.post(
  '/bootstrap-admin',
  bootstrapRateLimiter,
  validateRequest({ body: bootstrapAdminSchema }),
  handleBootstrapAdmin,
);
