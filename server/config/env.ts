import 'dotenv/config';
import { z } from 'zod';

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  CORS_ORIGIN: z.string().optional().default(''),
  APP_URL: z.string().optional().default(''),
  SQL_HOST: z.string().optional().default(''),
  SQL_DB_NAME: z.string().optional().default(''),
  SQL_USER: z.string().optional().default(''),
  SQL_PASSWORD: z.string().optional().default(''),
  ADMIN_BOOTSTRAP_KEY: z.string().optional().default(''),
  SESSION_TTL_HOURS: z.coerce.number().int().min(1).max(720).default(24),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error('Invalid server environment configuration:', parsed.error.flatten().fieldErrors);
  throw new Error('Server environment validation failed.');
}

const rawBootstrapKey = parsed.data.ADMIN_BOOTSTRAP_KEY.trim();

export const env = {
  nodeEnv: parsed.data.NODE_ENV,
  isProduction: parsed.data.NODE_ENV === 'production',
  port: parsed.data.PORT,
  corsOrigins: parsed.data.CORS_ORIGIN.split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
  appUrl: parsed.data.APP_URL,
  auth: {
    // Store the key strictly in server memory; never expose it in API responses or logs.
    adminBootstrapKey: rawBootstrapKey,
    isBootstrapKeyStrong: rawBootstrapKey.length >= 32,
    sessionTtlHours: parsed.data.SESSION_TTL_HOURS,
    sessionTtlMs: parsed.data.SESSION_TTL_HOURS * 60 * 60 * 1000,
  },
  db: {
    hasHost: Boolean(parsed.data.SQL_HOST),
    hasDbName: Boolean(parsed.data.SQL_DB_NAME),
    hasUser: Boolean(parsed.data.SQL_USER),
    hasPassword: Boolean(parsed.data.SQL_PASSWORD),
    isConfigured: Boolean(
      parsed.data.SQL_HOST &&
        parsed.data.SQL_DB_NAME &&
        parsed.data.SQL_USER &&
        parsed.data.SQL_PASSWORD,
    ),
  },
} as const;
