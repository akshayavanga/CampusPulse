import { Router } from 'express';
import {
  handleGetDbHealth,
  handleGetHealth,
  handleGetSchemaOverview,
} from '../controllers/health.controller.ts';

export const healthRouter = Router();

healthRouter.get('/health', handleGetHealth);
healthRouter.get('/health/db', handleGetDbHealth);
healthRouter.get('/health/schema', handleGetSchemaOverview);
