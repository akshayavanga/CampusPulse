import cors from 'cors';
import { env } from '../config/env.ts';

const allowedOrigins = new Set<string>(env.corsOrigins);
if (env.appUrl) {
  allowedOrigins.add(env.appUrl);
}

export const corsMiddleware = cors({
  origin(origin, callback) {
    // Allow same-origin requests without an Origin header (e.g. curl, server-side health checks)
    if (!origin) {
      callback(null, true);
      return;
    }

    if (allowedOrigins.has(origin)) {
      callback(null, true);
      return;
    }

    if (!env.isProduction) {
      try {
        const parsed = new URL(origin);
        if (parsed.hostname === 'localhost' || parsed.hostname === '127.0.0.1') {
          callback(null, true);
          return;
        }
      } catch {
        // Malformed Origin header is rejected below
      }
    }

    callback(null, false);
  },
  methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
  allowedHeaders: [
    'Content-Type',
    'Authorization',
    'X-Request-Id',
    'X-Requested-With',
    'X-Admin-Bootstrap-Key',
  ],
  exposedHeaders: ['Content-Disposition', 'X-Request-Id'],
  maxAge: 600,
});
