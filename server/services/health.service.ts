import { env } from '../config/env.ts';
import { isDatabaseConfigured, pool } from '../../src/db/index.ts';
import { AppError } from '../middleware/errorHandler.ts';

export interface ApiHealthReport {
  status: 'ok';
  service: string;
  environment: string;
  nodeVersion: string;
  uptimeSeconds: number;
  timestamp: string;
  databaseConfigured: boolean;
}

export interface DatabaseHealthReport {
  status: 'connected' | 'unconfigured' | 'error';
  engine: 'postgresql';
  latencyMs: number | null;
  databaseName: string | null;
  serverVersion: string | null;
  checkedAt: string;
  error?: string;
}

export interface SchemaColumnInfo {
  name: string;
  dataType: string;
  isNullable: boolean;
}

export interface SchemaConstraintInfo {
  name: string;
  type: string;
}

export interface SchemaTableSummary {
  tableName: string;
  columns: SchemaColumnInfo[];
  constraints: SchemaConstraintInfo[];
  indexes: string[];
}

export interface SchemaOverviewReport {
  schema: string;
  tableCount: number;
  tables: SchemaTableSummary[];
  checkedAt: string;
}

export const getApiHealth = (): ApiHealthReport => {
  return {
    status: 'ok',
    service: 'campuspulse-api',
    environment: env.nodeEnv,
    nodeVersion: process.version,
    uptimeSeconds: Math.round(process.uptime()),
    timestamp: new Date().toISOString(),
    databaseConfigured: env.db.isConfigured,
  };
};

export const checkDatabaseHealth = async (): Promise<DatabaseHealthReport> => {
  const checkedAt = new Date().toISOString();

  if (!isDatabaseConfigured()) {
    return {
      status: 'unconfigured',
      engine: 'postgresql',
      latencyMs: null,
      databaseName: null,
      serverVersion: null,
      checkedAt,
      error: 'PostgreSQL environment variables are not configured on the server.',
    };
  }

  const startedAt = performance.now();
  try {
    const result = await pool.query<{
      ok: number;
      database_name: string;
      server_version: string;
    }>('SELECT 1 AS ok, current_database() AS database_name, version() AS server_version');

    const latencyMs = Math.round((performance.now() - startedAt) * 100) / 100;
    const row = result.rows[0];
    const shortVersion = row?.server_version ? row.server_version.split(' on ')[0] : null;

    return {
      status: row?.ok === 1 ? 'connected' : 'error',
      engine: 'postgresql',
      latencyMs,
      databaseName: row?.database_name ?? null,
      serverVersion: shortVersion,
      checkedAt,
    };
  } catch (error) {
    console.error('Database health probe failed:', error);
    return {
      status: 'error',
      engine: 'postgresql',
      latencyMs: null,
      databaseName: null,
      serverVersion: null,
      checkedAt,
      error: 'Unable to reach PostgreSQL database.',
    };
  }
};

export const getSchemaOverview = async (): Promise<SchemaOverviewReport> => {
  if (!isDatabaseConfigured()) {
    throw new AppError(
      'PostgreSQL environment variables are not configured.',
      503,
      'DATABASE_UNCONFIGURED',
    );
  }

  try {
    const [tablesRes, columnsRes, constraintsRes, indexesRes] = await Promise.all([
      pool.query<{ table_name: string }>(
        `SELECT table_name
         FROM information_schema.tables
         WHERE table_schema = 'public' AND table_type = 'BASE TABLE'
         ORDER BY table_name`,
      ),
      pool.query<{
        table_name: string;
        column_name: string;
        data_type: string;
        udt_name: string;
        is_nullable: string;
      }>(
        `SELECT table_name, column_name, data_type, udt_name, is_nullable
         FROM information_schema.columns
         WHERE table_schema = 'public'
         ORDER BY table_name, ordinal_position`,
      ),
      pool.query<{
        table_name: string;
        constraint_name: string;
        constraint_type: string;
      }>(
        `SELECT table_name, constraint_name, constraint_type
         FROM information_schema.table_constraints
         WHERE table_schema = 'public'
           AND constraint_type IN ('PRIMARY KEY', 'FOREIGN KEY', 'UNIQUE', 'CHECK')
           AND constraint_name NOT LIKE '%_not_null'
         ORDER BY table_name, constraint_type, constraint_name`,
      ),
      pool.query<{
        tablename: string;
        indexname: string;
      }>(
        `SELECT tablename, indexname
         FROM pg_indexes
         WHERE schemaname = 'public'
         ORDER BY tablename, indexname`,
      ),
    ]);

    const columnsByTable = new Map<string, SchemaColumnInfo[]>();
    for (const col of columnsRes.rows) {
      const list = columnsByTable.get(col.table_name) ?? [];
      list.push({
        name: col.column_name,
        dataType: col.data_type === 'USER-DEFINED' ? col.udt_name : col.data_type,
        isNullable: col.is_nullable === 'YES',
      });
      columnsByTable.set(col.table_name, list);
    }

    const constraintsByTable = new Map<string, SchemaConstraintInfo[]>();
    for (const c of constraintsRes.rows) {
      const list = constraintsByTable.get(c.table_name) ?? [];
      list.push({
        name: c.constraint_name,
        type: c.constraint_type,
      });
      constraintsByTable.set(c.table_name, list);
    }

    const indexesByTable = new Map<string, string[]>();
    for (const idx of indexesRes.rows) {
      const list = indexesByTable.get(idx.tablename) ?? [];
      list.push(idx.indexname);
      indexesByTable.set(idx.tablename, list);
    }

    const tables: SchemaTableSummary[] = tablesRes.rows.map((row) => ({
      tableName: row.table_name,
      columns: columnsByTable.get(row.table_name) ?? [],
      constraints: constraintsByTable.get(row.table_name) ?? [],
      indexes: indexesByTable.get(row.table_name) ?? [],
    }));

    return {
      schema: 'public',
      tableCount: tables.length,
      tables,
      checkedAt: new Date().toISOString(),
    };
  } catch (error) {
    console.error('Failed to inspect PostgreSQL schema:', error);
    throw new AppError(
      'Failed to retrieve database schema overview.',
      500,
      'SCHEMA_INSPECTION_FAILED',
      { cause: error },
    );
  }
};
