import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type {
  ApplyToTeamInput,
  CreateTeamInput,
  ListTeamsQuery,
  ReviewApplicationInput,
  UpdateTeamInput,
} from '../validators/teams.validators.ts';
import {
  applyToTeam,
  createTeam,
  getTeamById,
  listTeams,
  reviewTeamApplication,
  updateTeam,
  withdrawTeamApplication,
} from '../services/teams.service.ts';

function toSubject(req: AuthenticatedRequest) {
  return {
    id: req.auth!.user.id,
    role: req.auth!.user.role,
    department: req.auth!.user.department,
    graduationYear: req.auth!.user.graduationYear,
  };
}

function toAuditCtx(req: AuthenticatedRequest) {
  return {
    requestId: req.header('x-request-id') ?? null,
    ipAddress: req.ip ?? null,
  };
}

export const handleListTeams = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const query = ((res.locals['validated'] as { query?: ListTeamsQuery } | undefined)?.query ??
      req.query) as ListTeamsQuery;
    const data = await listTeams(toSubject(req), query);
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleGetTeam = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const data = await getTeamById(toSubject(req), Number(id));
    res.status(200).json(data);
  } catch (err) {
    next(err);
  }
};

export const handleCreateTeam = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const body = req.body as CreateTeamInput;
    const team = await createTeam(toSubject(req), body, toAuditCtx(req));
    res.status(201).json({ team });
  } catch (err) {
    next(err);
  }
};

export const handleUpdateTeam = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const body = req.body as UpdateTeamInput;
    const team = await updateTeam(toSubject(req), Number(id), body, toAuditCtx(req));
    res.status(200).json({ team });
  } catch (err) {
    next(err);
  }
};

export const handleApplyToTeam = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const body = req.body as ApplyToTeamInput;
    const application = await applyToTeam(toSubject(req), Number(id), body);
    res.status(201).json({ application });
  } catch (err) {
    next(err);
  }
};

export const handleWithdrawApplication = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id } = req.params as unknown as { id: number };
    const result = await withdrawTeamApplication(toSubject(req), Number(id));
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};

export const handleReviewApplication = async (
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
) => {
  try {
    const { id, applicationId } = req.params as unknown as { id: number; applicationId: number };
    const body = req.body as ReviewApplicationInput;
    const result = await reviewTeamApplication(
      toSubject(req),
      Number(id),
      Number(applicationId),
      body.decision,
    );
    res.status(200).json(result);
  } catch (err) {
    next(err);
  }
};
