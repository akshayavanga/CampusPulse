import type { NextFunction, Response } from 'express';
import type { AuthenticatedRequest } from '../middleware/auth.ts';
import type { ValidatedRequestData } from '../middleware/validateRequest.ts';
import {
  getAdminDashboard,
  getFacultyDashboard,
  getOrganizerDashboard,
  getStudentDashboard,
} from '../services/dashboards.service.ts';
import type { PermissionSubject } from '../services/permissions.ts';
import type { FacultyDashboardQuery } from '../validators/announcement.validators.ts';

function toSubject(req: AuthenticatedRequest): PermissionSubject {
  const user = req.auth!.user;
  return {
    id: user.id,
    role: user.role,
    department: user.department,
    graduationYear: user.graduationYear,
  };
}

export async function handleStudentDashboard(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await getStudentDashboard(toSubject(req));
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
}

export async function handleOrganizerDashboard(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await getOrganizerDashboard(toSubject(req));
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
}

export async function handleFacultyDashboard(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const validated = res.locals['validated'] as ValidatedRequestData;
    const query = validated.query as FacultyDashboardQuery;
    const data = await getFacultyDashboard(toSubject(req), query);
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
}

export async function handleAdminDashboard(
  req: AuthenticatedRequest,
  res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    const data = await getAdminDashboard(toSubject(req));
    res.status(200).json(data);
  } catch (error) {
    next(error);
  }
}
