import express from 'express';
import { corsMiddleware } from './middleware/cors.ts';
import { apiNotFoundHandler, errorHandler } from './middleware/errorHandler.ts';
import { requestIdMiddleware } from './middleware/requestId.ts';
import { apiRouter } from './routes/index.ts';

export const createApp = (): express.Express => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  // Baseline response security headers (preserving iframe preview compatibility)
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    next();
  });

  app.use(requestIdMiddleware);
  app.use(corsMiddleware);
  app.use(express.json({ limit: '1mb' }));
  app.use(express.urlencoded({ extended: false, limit: '1mb' }));

  // Disable caching for authenticated/sensitive API surfaces without touching health checks.
  app.use(
    [
      '/api/auth',
      '/api/users',
      '/api/admin',
      '/api/access',
      '/api/dashboards',
      '/api/announcements',
      '/api/notices',
      '/api/alerts',
      '/api/communities',
      '/api/events',
      '/api/teams',
      '/api/documents',
      '/api/notifications',
    ],
    (_req, res, next) => {
      res.setHeader('Cache-Control', 'no-store');
      res.setHeader('Pragma', 'no-cache');
      next();
    },
  );

  // Mount independent REST API routes
  app.use('/api', apiRouter);

  // Return structured JSON 404 for unknown API paths
  app.use('/api', apiNotFoundHandler);

  // Centralized error handler for API routes
  app.use('/api', errorHandler);

  return app;
};
