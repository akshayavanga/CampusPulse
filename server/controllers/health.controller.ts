import type { NextFunction, Request, Response } from 'express';
import {
  checkDatabaseHealth,
  getApiHealth,
  getSchemaOverview,
} from '../services/health.service.ts';

export const handleGetHealth = async (_req: Request, res: Response): Promise<void> => {
  const api = getApiHealth();
  const database = await checkDatabaseHealth();

  const isHealthy = database.status === 'connected';
  // Public liveness check returns minimal metadata without exposing database names or versions.
  res.status(isHealthy ? 200 : 503).json({
    status: isHealthy ? 'ok' : 'degraded',
    api: {
      status: api.status,
      service: api.service,
      uptimeSeconds: api.uptimeSeconds,
      timestamp: api.timestamp,
      databaseConfigured: api.databaseConfigured,
    },
    database: {
      status: database.status,
      engine: database.engine,
      latencyMs: database.latencyMs,
      checkedAt: database.checkedAt,
    },
  });
};

export const handleGetDbHealth = async (_req: Request, res: Response): Promise<void> => {
  const database = await checkDatabaseHealth();
  res.status(database.status === 'connected' ? 200 : 503).json(database);
};

export const handleGetSchemaOverview = async (
  _req: Request,
  res: Response,
  next: NextFunction,
): Promise<void> => {
  try {
    const overview = await getSchemaOverview();
    res.status(200).json(overview);
  } catch (error) {
    next(error);
  }
};
