import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { sanitizeAuditMetadata } from '../server/services/auditSanitizer.ts';
import { toSafeProfile, toSafeUser } from '../server/services/userProjection.ts';
import { updateProfileSchema } from '../server/validators/user.validators.ts';
import {
  TestDbUnconfiguredError,
  bindRuntimeEnvToIsolatedTestDb,
  getIsolatedTestDbReadiness,
  resolveIsolatedTestDbConfig,
  verifyConnectedTestDatabaseIdentity,
} from './helpers/testDb.ts';

describe('Step 2 — Profile validation, privacy, sanitizer, and test-DB guards (unit)', () => {
  test('normalizes valid profile fields and deduplicates interests case-insensitively', () => {
    const parsed = updateProfileSchema.parse({
      fullName: '  Ada   Lovelace  ',
      department: '  Computer   Science ',
      graduationYear: 2027,
      bio: '  Building campus robotics tools.  ',
      interests: ['  Robotics ', 'robotics', '  Systems  Design ', 'AI'],
    });

    assert.equal(parsed.fullName, 'Ada Lovelace');
    assert.equal(parsed.department, 'Computer Science');
    assert.equal(parsed.graduationYear, 2027);
    assert.equal(parsed.bio, 'Building campus robotics tools.');
    assert.deepEqual(parsed.interests, ['Robotics', 'Systems Design', 'AI']);
  });

  test('allows clearing department and graduationYear with null or empty string', () => {
    const parsed = updateProfileSchema.parse({
      department: '   ',
      graduationYear: '',
      bio: '',
      interests: [],
    });

    assert.equal(parsed.department, null);
    assert.equal(parsed.graduationYear, null);
    assert.equal(parsed.bio, '');
    assert.deepEqual(parsed.interests, []);
  });

  test('rejects empty patch payloads', () => {
    assert.equal(updateProfileSchema.safeParse({}).success, false);
  });

  test('blocks non-editable and privileged fields via strict allowlist', () => {
    const forbiddenPayloads: Array<Record<string, unknown>> = [
      { fullName: 'Ada Lovelace', role: 'admin' },
      { fullName: 'Ada Lovelace', email: 'spoof@example.edu' },
      { fullName: 'Ada Lovelace', isActive: false },
      { fullName: 'Ada Lovelace', studentId: 'CS-9999' },
      { fullName: 'Ada Lovelace', passwordHash: 'scrypt:fake' },
      { fullName: 'Ada Lovelace', id: 1 },
      { unknownField: 'unexpected' },
    ];

    for (const payload of forbiddenPayloads) {
      const result = updateProfileSchema.safeParse(payload);
      assert.equal(result.success, false, `Expected rejection for payload: ${JSON.stringify(payload)}`);
    }
  });

  test('enforces field bounds and rejects invalid graduationYear types', () => {
    assert.equal(updateProfileSchema.safeParse({ fullName: 'A' }).success, false);
    assert.equal(updateProfileSchema.safeParse({ bio: 'x'.repeat(501) }).success, false);
    assert.equal(
      updateProfileSchema.safeParse({ interests: Array.from({ length: 16 }, (_, i) => `item-${i}`) })
        .success,
      false,
    );
    assert.equal(updateProfileSchema.safeParse({ graduationYear: 1949 }).success, false);
    assert.equal(updateProfileSchema.safeParse({ graduationYear: 2101 }).success, false);
    assert.equal(updateProfileSchema.safeParse({ graduationYear: 2026.5 }).success, false);
    assert.equal(updateProfileSchema.safeParse({ graduationYear: true }).success, false);
    assert.equal(updateProfileSchema.safeParse({ graduationYear: '2026' }).success, false);
  });

  test('sanitizeAuditMetadata recursively strips secrets, tokens, hashes, emails, and student IDs', () => {
    const cleaned = sanitizeAuditMetadata({
      changedFields: ['fullName', 'bio'],
      password: 'plain-password',
      passwordHash: 'scrypt:abc',
      token: 'raw-bearer-token',
      tokenHash: 'sha256:abc',
      authorization: 'Bearer xyz',
      studentId: 'CS-2027-001',
      student_id: 'CS-2027-001',
      email: 'student@campus.edu',
      bootstrapKey: 'top-secret',
      nested: {
        secret: 'hidden',
        api_key: 'hidden',
        ip: '10.0.0.1',
        safeNote: 'kept',
      },
      longText: 'z'.repeat(400),
    });

    assert.deepEqual(cleaned['changedFields'], ['fullName', 'bio']);
    assert.equal('password' in cleaned, false);
    assert.equal('passwordHash' in cleaned, false);
    assert.equal('token' in cleaned, false);
    assert.equal('tokenHash' in cleaned, false);
    assert.equal('authorization' in cleaned, false);
    assert.equal('studentId' in cleaned, false);
    assert.equal('student_id' in cleaned, false);
    assert.equal('email' in cleaned, false);
    assert.equal('bootstrapKey' in cleaned, false);
    assert.deepEqual(cleaned['nested'], { safeNote: 'kept' });
    assert.equal((cleaned['longText'] as string).length, 256);
  });

  test('toSafeProfile and toSafeUser omit passwordHash and private studentId', () => {
    const now = new Date('2026-12-27T12:00:00.000Z');
    const row = {
      id: 42,
      email: 'student@campus.edu',
      fullName: 'Grace Hopper',
      department: 'Computer Science',
      graduationYear: 2028,
      bio: 'Compiler club lead.',
      studentId: 'PRIVATE-9988',
      interests: ['Compilers', 'Systems'],
      passwordHash: 'scrypt:super-secret-hash',
      role: 'student' as const,
      isActive: true,
      lastLoginAt: now,
      createdAt: now,
      updatedAt: now,
    };

    const profile = toSafeProfile(row);
    const safeUser = toSafeUser(row);

    assert.equal('passwordHash' in profile, false);
    assert.equal('studentId' in profile, false);
    assert.equal('tokenHash' in profile, false);
    assert.deepEqual(profile.interests, ['Compilers', 'Systems']);

    assert.equal('passwordHash' in safeUser, false);
    assert.equal('studentId' in safeUser, false);
    assert.equal('tokenHash' in safeUser, false);
  });

  test('isolated test DB guard distinguishes unconfigured from partial, invalid, or colliding configs', () => {
    // Completely unconfigured throws TestDbUnconfiguredError and readiness returns ready: false.
    assert.throws(() => resolveIsolatedTestDbConfig({}), TestDbUnconfiguredError);
    assert.equal(getIsolatedTestDbReadiness({}).ready, false);

    // Partial configuration must fail loudly (NOT silently skip).
    assert.throws(
      () =>
        getIsolatedTestDbReadiness({
          TEST_SQL_DB_NAME: 'campuspulse_test',
        }),
      /Ambiguous\/partial/,
    );

    // Invalid port must fail loudly.
    assert.throws(
      () =>
        getIsolatedTestDbReadiness({
          TEST_SQL_HOST: '127.0.0.1',
          TEST_SQL_PORT: 'not-a-port',
          TEST_SQL_DB_NAME: 'campuspulse_test',
          TEST_SQL_USER: 'tester',
          TEST_SQL_PASSWORD: 'pw',
        }),
      /Invalid TEST_SQL_PORT/,
    );

    // Collision with SQL_DB_NAME must fail loudly instead of skipping.
    assert.throws(
      () =>
        getIsolatedTestDbReadiness({
          TEST_SQL_HOST: '127.0.0.1',
          TEST_SQL_PORT: '5432',
          TEST_SQL_DB_NAME: 'campuspulse_dev',
          TEST_SQL_USER: 'tester',
          TEST_SQL_PASSWORD: 'pw',
          SQL_HOST: '127.0.0.1',
          SQL_PORT: '5432',
          SQL_DB_NAME: 'campuspulse_dev',
        }),
      /matches SQL_DB_NAME/,
    );

    // Collision with ambient PGDATABASE must fail loudly.
    assert.throws(
      () =>
        getIsolatedTestDbReadiness({
          TEST_SQL_HOST: '127.0.0.1',
          TEST_SQL_PORT: '5433',
          TEST_SQL_DB_NAME: 'ambient_dev',
          TEST_SQL_USER: 'tester',
          TEST_SQL_PASSWORD: 'pw',
          PGHOST: '127.0.0.1',
          PGPORT: '5433',
          PGDATABASE: 'ambient_dev',
        }),
      /matches PGDATABASE/,
    );

    // Hardcoded protected development database name must always fail loudly.
    assert.throws(
      () =>
        getIsolatedTestDbReadiness({
          TEST_SQL_HOST: '127.0.0.1',
          TEST_SQL_DB_NAME: 'cloud_sql_development_database',
          TEST_SQL_USER: 'tester',
          TEST_SQL_PASSWORD: 'pw',
        }),
      /protected development database/,
    );
  });

  test('bindRuntimeEnvToIsolatedTestDb refuses cached global pool and overrides SQL_* and PG*', () => {
    const fakeEnv: NodeJS.ProcessEnv = {
      SQL_HOST: 'dev-host',
      SQL_PORT: '5432',
      SQL_DB_NAME: 'campuspulse_dev',
      PGHOST: 'dev-host',
      PGPORT: '5432',
      PGDATABASE: 'campuspulse_dev',
      TEST_SQL_HOST: '127.0.0.1',
      TEST_SQL_PORT: '5439',
      TEST_SQL_DB_NAME: 'campuspulse_test',
      TEST_SQL_USER: 'tester',
      TEST_SQL_PASSWORD: 'pw',
    };

    // Cached pool must hard-abort.
    assert.throws(
      () => bindRuntimeEnvToIsolatedTestDb({ ...fakeEnv }, { _postgresPool: {} }),
      /global\._postgresPool is already initialized/,
    );

    // Fresh global state binds both SQL_* and PG* to TEST_SQL_*.
    const bound = bindRuntimeEnvToIsolatedTestDb(fakeEnv, {});
    assert.equal(bound.database, 'campuspulse_test');
    assert.equal(fakeEnv['SQL_HOST'], '127.0.0.1');
    assert.equal(fakeEnv['SQL_PORT'], '5439');
    assert.equal(fakeEnv['SQL_DB_NAME'], 'campuspulse_test');
    assert.equal(fakeEnv['PGHOST'], '127.0.0.1');
    assert.equal(fakeEnv['PGPORT'], '5439');
    assert.equal(fakeEnv['PGDATABASE'], 'campuspulse_test');
  });

  test('verifyConnectedTestDatabaseIdentity rejects wrong database, protected DB, wrong user, and wrong port', async () => {
    const expected = {
      host: '127.0.0.1',
      port: 5439,
      database: 'campuspulse_test',
      user: 'tester',
      password: 'pw',
      protectedDbNames: ['cloud_sql_development_database', 'campuspulse_dev'],
    };

    const ok = await verifyConnectedTestDatabaseIdentity(
      {
        query: async () => ({
          rows: [
            {
              db_name: 'campuspulse_test',
              db_user: 'tester',
              schema_name: 'public',
              server_addr: '127.0.0.1',
              server_port: 5439,
            },
          ],
        }),
      },
      expected,
    );
    assert.equal(ok.database, 'campuspulse_test');
    assert.equal(ok.serverPort, 5439);

    await assert.rejects(
      () =>
        verifyConnectedTestDatabaseIdentity(
          {
            query: async () => ({
              rows: [
                {
                  db_name: 'cloud_sql_development_database',
                  db_user: 'tester',
                  schema_name: 'public',
                  server_addr: '127.0.0.1',
                  server_port: 5439,
                },
              ],
            }),
          },
          expected,
        ),
      /protected development database/,
    );

    await assert.rejects(
      () =>
        verifyConnectedTestDatabaseIdentity(
          {
            query: async () => ({
              rows: [
                {
                  db_name: 'other_db',
                  db_user: 'tester',
                  schema_name: 'public',
                  server_addr: '127.0.0.1',
                  server_port: 5439,
                },
              ],
            }),
          },
          expected,
        ),
      /does not match expected/,
    );

    await assert.rejects(
      () =>
        verifyConnectedTestDatabaseIdentity(
          {
            query: async () => ({
              rows: [
                {
                  db_name: 'campuspulse_test',
                  db_user: 'wrong_user',
                  schema_name: 'public',
                  server_addr: '127.0.0.1',
                  server_port: 5439,
                },
              ],
            }),
          },
          expected,
        ),
      /connected user/,
    );

    await assert.rejects(
      () =>
        verifyConnectedTestDatabaseIdentity(
          {
            query: async () => ({
              rows: [
                {
                  db_name: 'campuspulse_test',
                  db_user: 'tester',
                  schema_name: 'public',
                  server_addr: '127.0.0.1',
                  server_port: 5432,
                },
              ],
            }),
          },
          expected,
        ),
      /server port/,
    );
  });

  test('unit suite never initializes global._postgresPool', () => {
    const globalState = globalThis as { _postgresPool?: unknown };
    assert.equal(globalState._postgresPool, undefined);
  });
});

// Throws loudly if TEST_SQL_* is partial, invalid, or collides with SQL_* / PG* / dev DB.
// Returns { ready: false } ONLY when zero TEST_SQL_* vars are configured.
const readiness = getIsolatedTestDbReadiness();

describe(
  'Step 2 — Profile & Audit API integration (isolated test DB required)',
  { skip: !readiness.ready ? readiness.reason : false },
  () => {
    let server: Server;
    let baseUrl = '';
    let userAToken = '';
    let userAId = 0;
    let userBToken = '';
    let userBId = 0;
    let eqRef: typeof import('drizzle-orm')['eq'];
    let sqlRef: typeof import('drizzle-orm')['sql'];
    let dbRef: typeof import('../src/db/index.ts')['db'];
    let poolRef: typeof import('../src/db/index.ts')['pool'];
    let usersRef: typeof import('../src/db/schema.ts')['users'];
    let auditLogsRef: typeof import('../src/db/schema.ts')['auditLogs'];

    before(async () => {
      // Must execute BEFORE importing any module that imports src/db/index.ts.
      const cfg = bindRuntimeEnvToIsolatedTestDb();
      const ormMod = await import('drizzle-orm');
      const dbMod = await import('../src/db/index.ts');
      const schemaMod = await import('../src/db/schema.ts');
      const { createApp } = await import('../server/app.ts');

      eqRef = ormMod.eq;
      sqlRef = ormMod.sql;
      dbRef = dbMod.db;
      poolRef = dbMod.pool;
      usersRef = schemaMod.users;
      auditLogsRef = schemaMod.auditLogs;

      // Verify actual connected PostgreSQL session identity before any write runs.
      await verifyConnectedTestDatabaseIdentity(poolRef, cfg);

      const app = createApp();
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to resolve ephemeral test server address.');
      }
      baseUrl = `http://127.0.0.1:${addr.port}`;
    });

    after(async () => {
      if (server) {
        await new Promise<void>((resolve, reject) => {
          server.close((err) => (err ? reject(err) : resolve()));
        });
      }
      if (poolRef) {
        await poolRef.end();
      }
    });

    test('GET /api/users/me requires valid authentication', async () => {
      const res = await fetch(`${baseUrl}/api/users/me`);
      assert.equal(res.status, 401);
      assert.equal(res.headers.get('cache-control'), 'no-store');
    });

    test('registers two isolated students and verifies profile privacy + audit entries', async () => {
      const suffix = Date.now();
      const regA = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Test Student A',
          email: `step2.a.${suffix}@campus.test`,
          password: 'Password123!',
          department: 'Physics',
          graduationYear: 2027,
        }),
      });
      assert.equal(regA.status, 201);
      const dataA = (await regA.json()) as { token: string; user: { id: number } };
      userAToken = dataA.token;
      userAId = dataA.user.id;

      await dbRef
        .update(usersRef)
        .set({ studentId: `SID-${suffix}-A` })
        .where(eqRef(usersRef.id, userAId));

      const regB = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Test Student B',
          email: `step2.b.${suffix}@campus.test`,
          password: 'Password123!',
        }),
      });
      assert.equal(regB.status, 201);
      const dataB = (await regB.json()) as { token: string; user: { id: number } };
      userBToken = dataB.token;
      userBId = dataB.user.id;

      const meRes = await fetch(`${baseUrl}/api/users/me`, {
        headers: { Authorization: `Bearer ${userAToken}` },
      });
      assert.equal(meRes.status, 200);
      assert.equal(meRes.headers.get('cache-control'), 'no-store');
      const meBody = (await meRes.json()) as { profile: Record<string, unknown> };
      assert.equal(meBody.profile['id'], userAId);
      assert.equal('passwordHash' in meBody.profile, false);
      assert.equal('tokenHash' in meBody.profile, false);
      assert.equal('studentId' in meBody.profile, false);
    });

    test('PATCH /api/users/me blocks role, email, isActive, and studentId tampering', async () => {
      for (const forbidden of [
        { role: 'admin' },
        { email: 'hijack@campus.test' },
        { isActive: false },
        { studentId: 'NEW-ID-123' },
      ]) {
        const res = await fetch(`${baseUrl}/api/users/me`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${userAToken}`,
          },
          body: JSON.stringify(forbidden),
        });
        assert.equal(res.status, 400);
      }
    });

    test('PATCH /api/users/me handles concurrent edits and deactivation safely with append-only audit log', async () => {
      const requestId = `req-step2-${Date.now()}`;
      const patchRes = await fetch(`${baseUrl}/api/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userAToken}`,
          'X-Request-Id': requestId,
        },
        body: JSON.stringify({
          fullName: '  Test Student  A Updated ',
          bio: 'Interested in distributed systems.',
          interests: ['Systems', 'systems', 'Databases'],
        }),
      });
      assert.equal(patchRes.status, 200);
      const patchBody = (await patchRes.json()) as {
        profile: Record<string, unknown>;
        changedFields: string[];
        updated: boolean;
      };
      assert.equal(patchBody.updated, true);
      assert.equal(patchBody.profile['fullName'], 'Test Student A Updated');
      assert.deepEqual(patchBody.profile['interests'], ['Systems', 'Databases']);
      assert.deepEqual(patchBody.changedFields.sort(), ['bio', 'fullName', 'interests']);
      assert.equal('studentId' in patchBody.profile, false);

      // Verify ownership: User B's profile remains untouched.
      const meB = await fetch(`${baseUrl}/api/users/me`, {
        headers: { Authorization: `Bearer ${userBToken}` },
      });
      const meBBody = (await meB.json()) as { profile: Record<string, unknown> };
      assert.equal(meBBody.profile['id'], userBId);
      assert.equal(meBBody.profile['fullName'], 'Test Student B');

      // Concurrent identical updates serialize on FOR UPDATE and produce at most one audit change.
      const req1 = `req-conc-1-${Date.now()}`;
      const req2 = `req-conc-2-${Date.now()}`;
      const [c1, c2] = await Promise.all([
        fetch(`${baseUrl}/api/users/me`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${userAToken}`,
            'X-Request-Id': req1,
          },
          body: JSON.stringify({ bio: 'Serialized bio value.' }),
        }),
        fetch(`${baseUrl}/api/users/me`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${userAToken}`,
            'X-Request-Id': req2,
          },
          body: JSON.stringify({ bio: 'Serialized bio value.' }),
        }),
      ]);
      assert.equal(c1.status, 200);
      assert.equal(c2.status, 200);
      const b1 = (await c1.json()) as { updated: boolean };
      const b2 = (await c2.json()) as { updated: boolean };
      assert.equal([b1.updated, b2.updated].filter(Boolean).length, 1);

      // Deactivating the user prevents profile updates with active-user check.
      await dbRef.update(usersRef).set({ isActive: false }).where(eqRef(usersRef.id, userAId));
      const deactivatedPatch = await fetch(`${baseUrl}/api/users/me`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${userAToken}`,
        },
        body: JSON.stringify({ bio: 'Should be rejected' }),
      });
      assert.equal(deactivatedPatch.status, 401);
      await dbRef.update(usersRef).set({ isActive: true }).where(eqRef(usersRef.id, userAId));

      // Verify append-only trigger blocks UPDATE and DELETE.
      const auditRows = await dbRef
        .select()
        .from(auditLogsRef)
        .where(eqRef(auditLogsRef.requestId, requestId));
      assert.equal(auditRows.length, 1);
      assert.equal(auditRows[0].action, 'user.profile_updated');
      assert.equal(auditRows[0].actorUserId, userAId);
      assert.equal(auditRows[0].targetUserId, userAId);

      await assert.rejects(
        async () => {
          await dbRef.execute(
            sqlRef`UPDATE public.audit_logs SET resource_id = 'tampered' WHERE id = ${auditRows[0].id}`,
          );
        },
        (err: unknown) => {
          const code =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          return code === '42501';
        },
      );
      await assert.rejects(
        async () => {
          await dbRef.execute(sqlRef`DELETE FROM public.audit_logs WHERE id = ${auditRows[0].id}`);
        },
        (err: unknown) => {
          const code =
            (err as { code?: string; cause?: { code?: string } })?.code ??
            (err as { cause?: { code?: string } })?.cause?.code;
          return code === '42501';
        },
      );
    });
  },
);
