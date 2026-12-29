import { Pool } from 'pg';

export interface IsolatedTestDbConfig {
  host: string;
  port: number;
  database: string;
  user: string;
  password: string;
  protectedDbNames: string[];
}

export interface ConnectedDbIdentityRow {
  db_name: string | null;
  db_user: string | null;
  schema_name: string | null;
  server_addr: string | null;
  server_port: number | string | null;
}

export interface QueryablePool {
  query: (text: string) => Promise<{ rows: ConnectedDbIdentityRow[] }>;
}

const DEFAULT_PG_PORT = 5432;
const FORBIDDEN_DEV_DB_NAMES = new Set(['cloud_sql_development_database']);

/**
 * Thrown ONLY when zero TEST_SQL_* environment variables are configured.
 * Partial, invalid, or colliding configurations throw a standard Error so they fail loudly.
 */
export class TestDbUnconfiguredError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'TestDbUnconfiguredError';
  }
}

function parsePort(raw: string | undefined, label: string): number {
  const trimmed = raw?.trim();
  if (!trimmed) return DEFAULT_PG_PORT;
  if (!/^\d+$/.test(trimmed)) {
    throw new Error(`Invalid ${label} value "${trimmed}": expected an integer port (1-65535).`);
  }
  const parsed = Number(trimmed);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid ${label} value "${trimmed}": expected an integer port (1-65535).`);
  }
  return parsed;
}

function normalizeHost(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase();
}

function normalizeDbName(raw: string | undefined): string {
  return (raw ?? '').trim().toLowerCase();
}

export function resolveIsolatedTestDbConfig(
  envMap: NodeJS.ProcessEnv = process.env,
): IsolatedTestDbConfig {
  const rawHost = envMap['TEST_SQL_HOST']?.trim() ?? '';
  const rawPort = envMap['TEST_SQL_PORT']?.trim() ?? '';
  const rawDatabase = envMap['TEST_SQL_DB_NAME']?.trim() ?? '';
  const rawUser = envMap['TEST_SQL_USER']?.trim() ?? '';
  const rawPassword = envMap['TEST_SQL_PASSWORD'] ?? '';

  const anyConfigured = Boolean(rawHost || rawPort || rawDatabase || rawUser || rawPassword);
  if (!anyConfigured) {
    throw new TestDbUnconfiguredError(
      'Isolated test database is NOT configured. Set TEST_SQL_HOST, TEST_SQL_DB_NAME, TEST_SQL_USER, and TEST_SQL_PASSWORD (and optional TEST_SQL_PORT) to run database integration tests.',
    );
  }

  const missing: string[] = [];
  if (!rawHost) missing.push('TEST_SQL_HOST');
  if (!rawDatabase) missing.push('TEST_SQL_DB_NAME');
  if (!rawUser) missing.push('TEST_SQL_USER');
  if (!rawPassword) missing.push('TEST_SQL_PASSWORD');

  if (missing.length > 0) {
    throw new Error(
      `Ambiguous/partial isolated test database configuration. Missing: ${missing.join(', ')}.`,
    );
  }

  const testPort = parsePort(rawPort, 'TEST_SQL_PORT');
  const testHost = normalizeHost(rawHost);
  const testDb = normalizeDbName(rawDatabase);

  const devHost = normalizeHost(envMap['SQL_HOST']);
  const devPort = parsePort(envMap['SQL_PORT'], 'SQL_PORT');
  const devDb = normalizeDbName(envMap['SQL_DB_NAME']);

  const pgHost = normalizeHost(envMap['PGHOST']);
  const pgPort = parsePort(envMap['PGPORT'], 'PGPORT');
  const pgDb = normalizeDbName(envMap['PGDATABASE']);

  const protectedDbNames = new Set<string>(FORBIDDEN_DEV_DB_NAMES);
  if (devDb) protectedDbNames.add(devDb);
  if (pgDb) protectedDbNames.add(pgDb);

  if (FORBIDDEN_DEV_DB_NAMES.has(testDb)) {
    throw new Error(
      `Refusing to run tests against protected development database "${rawDatabase}".`,
    );
  }

  if (devDb && testDb === devDb) {
    throw new Error(
      `Refusing to run tests against primary database "${rawDatabase}" (TEST_SQL_DB_NAME matches SQL_DB_NAME).`,
    );
  }

  if (pgDb && testDb === pgDb) {
    throw new Error(
      `Refusing to run tests against ambient database "${rawDatabase}" (TEST_SQL_DB_NAME matches PGDATABASE).`,
    );
  }

  if (devHost && devDb && testHost === devHost && testPort === devPort && testDb === devDb) {
    throw new Error(
      `Refusing to run tests: TEST_SQL_* resolves to the same (host, port, database) as SQL_*.`,
    );
  }

  if (pgHost && pgDb && testHost === pgHost && testPort === pgPort && testDb === pgDb) {
    throw new Error(
      `Refusing to run tests: TEST_SQL_* resolves to the same (host, port, database) as PG*.`,
    );
  }

  return {
    host: rawHost,
    port: testPort,
    database: rawDatabase,
    user: rawUser,
    password: rawPassword,
    protectedDbNames: [...protectedDbNames],
  };
}

/**
 * Returns { ready: false } ONLY when zero TEST_SQL_* vars are present.
 * Any partial, invalid, or colliding configuration throws loudly instead of skipping.
 */
export function getIsolatedTestDbReadiness(
  envMap: NodeJS.ProcessEnv = process.env,
): { ready: true; config: IsolatedTestDbConfig } | { ready: false; reason: string } {
  try {
    return { ready: true, config: resolveIsolatedTestDbConfig(envMap) };
  } catch (error) {
    if (error instanceof TestDbUnconfiguredError) {
      return { ready: false, reason: error.message };
    }
    throw error;
  }
}

export function createIsolatedTestPool(envMap: NodeJS.ProcessEnv = process.env): Pool {
  const cfg = resolveIsolatedTestDbConfig(envMap);
  return new Pool({
    host: cfg.host,
    port: cfg.port,
    database: cfg.database,
    user: cfg.user,
    password: cfg.password,
    max: 5,
    connectionTimeoutMillis: 15000,
  });
}

/**
 * Binds runtime SQL_* and PG* environment variables to the verified isolated TEST_SQL_* database.
 * Hard-aborts if a cached global PostgreSQL pool already exists, preventing accidental reuse
 * of a development pool during integration tests.
 */
export function bindRuntimeEnvToIsolatedTestDb(
  envMap: NodeJS.ProcessEnv = process.env,
  globalState: { _postgresPool?: unknown } = globalThis as { _postgresPool?: unknown },
): IsolatedTestDbConfig {
  if (globalState._postgresPool !== undefined) {
    throw new Error(
      'Refusing to bind isolated test database: global._postgresPool is already initialized. Ensure bindRuntimeEnvToIsolatedTestDb() runs before importing any module that touches src/db/index.ts.',
    );
  }

  const cfg = resolveIsolatedTestDbConfig(envMap);
  envMap['SQL_HOST'] = cfg.host;
  envMap['SQL_PORT'] = String(cfg.port);
  envMap['SQL_DB_NAME'] = cfg.database;
  envMap['SQL_USER'] = cfg.user;
  envMap['SQL_PASSWORD'] = cfg.password;

  // Override ambient libpq variables so pg defaults cannot drift from TEST_SQL_*.
  envMap['PGHOST'] = cfg.host;
  envMap['PGPORT'] = String(cfg.port);
  envMap['PGDATABASE'] = cfg.database;
  envMap['PGUSER'] = cfg.user;
  envMap['PGPASSWORD'] = cfg.password;

  return cfg;
}

/**
 * Verifies the live connected PostgreSQL session identity BEFORE any integration test write runs.
 */
export async function verifyConnectedTestDatabaseIdentity(
  pool: QueryablePool,
  expected: IsolatedTestDbConfig,
): Promise<{
  database: string;
  user: string;
  schema: string | null;
  serverAddr: string | null;
  serverPort: number | null;
}> {
  const result = await pool.query(
    `SELECT
       current_database() AS db_name,
       current_user AS db_user,
       current_schema() AS schema_name,
       inet_server_addr()::text AS server_addr,
       inet_server_port() AS server_port`,
  );

  const row = result.rows[0];
  if (!row || !row.db_name || !row.db_user) {
    throw new Error('Unable to verify connected test database identity.');
  }

  const actualDb = row.db_name.trim().toLowerCase();
  const expectedDb = expected.database.trim().toLowerCase();

  if (FORBIDDEN_DEV_DB_NAMES.has(actualDb) || expected.protectedDbNames.includes(actualDb)) {
    throw new Error(
      `Aborting integration tests: connected session database "${row.db_name}" is a protected development database.`,
    );
  }

  if (actualDb !== expectedDb) {
    throw new Error(
      `Aborting integration tests: connected database "${row.db_name}" does not match expected "${expected.database}".`,
    );
  }

  if (row.db_user !== expected.user) {
    throw new Error(
      `Aborting integration tests: connected user "${row.db_user}" does not match expected "${expected.user}".`,
    );
  }

  const actualPort =
    row.server_port === null || row.server_port === undefined ? null : Number(row.server_port);
  if (actualPort !== null && (!Number.isInteger(actualPort) || actualPort !== expected.port)) {
    throw new Error(
      `Aborting integration tests: connected server port "${String(row.server_port)}" does not match expected "${expected.port}".`,
    );
  }

  return {
    database: row.db_name,
    user: row.db_user,
    schema: row.schema_name,
    serverAddr: row.server_addr,
    serverPort: actualPort,
  };
}
