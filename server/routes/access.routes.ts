import { Router } from 'express';
import {
  handleAdminAccess,
  handleAdminGetAuditLog,
  handleAdminGetUserDetail,
  handleAdminListAuditLogs,
  handleAdminListUsers,
  handleAdminRevokeUserSessions,
  handleAdminUpdateUserRole,
  handleAdminUpdateUserStatus,
  handleFacultyAccess,
  handleStudentAccess,
} from '../controllers/access.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';
import { adminMutationRateLimiter } from '../middleware/rateLimit.ts';
import { validateRequest } from '../middleware/validateRequest.ts';
import {
  listAdminUsersQuerySchema,
  listAuditLogsQuerySchema,
  updateUserStatusSchema,
} from '../validators/admin.validators.ts';
import { idParamSchema, updateRoleSchema } from '../validators/auth.validators.ts';

export const accessRouter = Router();

// Role-scoped access verification routes
accessRouter.get(
  '/access/student',
  requireAuth,
  requireRole('student', 'organizer', 'faculty', 'admin'),
  handleStudentAccess,
);
accessRouter.get(
  '/access/faculty',
  requireAuth,
  requireRole('faculty', 'admin'),
  handleFacultyAccess,
);
accessRouter.get('/access/admin', requireAuth, requireRole('admin'), handleAdminAccess);

// Administrator-only user and role governance routes
accessRouter.get(
  '/admin/users',
  requireAuth,
  requireRole('admin'),
  validateRequest({ query: listAdminUsersQuerySchema }),
  handleAdminListUsers,
);
accessRouter.get(
  '/admin/users/:id',
  requireAuth,
  requireRole('admin'),
  validateRequest({ params: idParamSchema }),
  handleAdminGetUserDetail,
);
accessRouter.patch(
  '/admin/users/:id/role',
  requireAuth,
  requireRole('admin'),
  adminMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateRoleSchema }),
  handleAdminUpdateUserRole,
);
accessRouter.patch(
  '/admin/users/:id/status',
  requireAuth,
  requireRole('admin'),
  adminMutationRateLimiter,
  validateRequest({ params: idParamSchema, body: updateUserStatusSchema }),
  handleAdminUpdateUserStatus,
);
accessRouter.post(
  '/admin/users/:id/revoke-sessions',
  requireAuth,
  requireRole('admin'),
  adminMutationRateLimiter,
  validateRequest({ params: idParamSchema }),
  handleAdminRevokeUserSessions,
);

// Administrator-only read-only audit trail routes (no write/update/delete routes exist)
accessRouter.get(
  '/admin/audit-logs',
  requireAuth,
  requireRole('admin'),
  validateRequest({ query: listAuditLogsQuerySchema }),
  handleAdminListAuditLogs,
);
accessRouter.get(
  '/admin/audit-logs/:id',
  requireAuth,
  requireRole('admin'),
  validateRequest({ params: idParamSchema }),
  handleAdminGetAuditLog,
);
