import { Router } from 'express';
import {
  handleGetDbHealth,
  handleGetHealth,
  handleGetSchemaOverview,
} from '../controllers/health.controller.ts';
import { requireAuth, requireRole } from '../middleware/auth.ts';

export const healthRouter = Router();

// Minimal liveness/readiness probe remains public for Render / uptime monitors.
healthRouter.get('/health', handleGetHealth);

// Technical diagnostics & live schema introspection are restricted to administrators.
healthRouter.get('/health/db', requireAuth, requireRole('admin'), handleGetDbHealth);
healthRouter.get('/health/schema', requireAuth, requireRole('admin'), handleGetSchemaOverview);
