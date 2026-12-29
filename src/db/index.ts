import { drizzle } from 'drizzle-orm/node-postgres';
import { Pool } from 'pg';
import * as schema from './schema.ts';

declare global {
  var _postgresPool: Pool | undefined;
}

export const isDatabaseConfigured = (): boolean => {
  return Boolean(
    process.env['SQL_HOST'] &&
      process.env['SQL_USER'] &&
      process.env['SQL_PASSWORD'] &&
      process.env['SQL_DB_NAME'],
  );
};

export const createPool = (): Pool => {
  if (!global._postgresPool) {
    const rawPort = process.env['SQL_PORT']?.trim();
    const parsedPort = rawPort ? Number(rawPort) : undefined;
    global._postgresPool = new Pool({
      host: process.env['SQL_HOST'],
      port: parsedPort && Number.isInteger(parsedPort) ? parsedPort : undefined,
      user: process.env['SQL_USER'],
      password: process.env['SQL_PASSWORD'],
      database: process.env['SQL_DB_NAME'],
      max: 10,
      connectionTimeoutMillis: 15000,
    });

    global._postgresPool.on('error', (err) => {
      console.error('Unexpected error on idle PostgreSQL pool client:', err);
    });
  }
  return global._postgresPool;
};

// Lazy pool: connections are opened only when a request executes a query.
export const pool = createPool();
export const db = drizzle(pool, { schema });
