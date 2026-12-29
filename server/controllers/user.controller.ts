import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import { AppError } from '../middleware/errorHandler.ts';
import type { RequestWithId } from '../middleware/requestId.ts';
import { getOwnProfile, updateOwnProfile } from '../services/profile.service.ts';
import type { UpdateProfileInput } from '../validators/user.validators.ts';

type AuthenticatedRequestWithId = AuthenticatedRequest & RequestWithId;

export const handleGetOwnProfile = async (
  req: AuthenticatedRequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }

    const profile = await getOwnProfile(req.auth.user.id);
    res.status(200).json({ profile });
  } catch (error) {
    next(error);
  }
};

export const handleUpdateOwnProfile = async (
  req: AuthenticatedRequestWithId,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    if (!req.auth) {
      throw new AppError('Authentication is required.', 401, 'AUTHENTICATION_REQUIRED');
    }

    const payload = req.body as UpdateProfileInput;
    const result = await updateOwnProfile(req.auth.user.id, payload, {
      requestId: req.requestId ?? null,
      ipAddress: req.ip || req.socket.remoteAddress || null,
    });

    res.status(200).json(result);
  } catch (error) {
    next(error);
  }
};
