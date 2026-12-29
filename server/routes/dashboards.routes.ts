import { Router } from 'express';
import {
  handleAdminDashboard,
  handleFacultyDashboard,
  handleOrganizerDashboard,
  handleStudentDashboard,
} from '../controllers/dashboards.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import { facultyDashboardQuerySchema } from '../validators/announcement.validators.ts';

export const dashboardsRouter = Router();

dashboardsRouter.get(
  '/student',
  requireAuth,
  requireRole('student', 'organizer', 'admin'),
  handleStudentDashboard,
);

dashboardsRouter.get(
  '/organizer',
  requireAuth,
  requireRole('organizer', 'admin'),
  handleOrganizerDashboard,
);

dashboardsRouter.get(
  '/faculty',
  requireAuth,
  requireRole('faculty', 'admin'),
  validateRequest({ query: facultyDashboardQuerySchema }),
  handleFacultyDashboard,
);

dashboardsRouter.get(
  '/admin',
  requireAuth,
  requireRole('admin'),
  handleAdminDashboard,
);
