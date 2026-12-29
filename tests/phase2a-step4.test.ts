import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import {
  auditActionValues,
  escapeLikePattern,
  listAdminUsersQuerySchema,
  listAuditLogsQuerySchema,
  updateUserStatusSchema,
} from '../server/validators/admin.validators.ts';
import { auditActionEnum } from '../src/db/schema.ts';
import { AUDIT_ACTION_LABELS, AUDIT_ACTION_OPTIONS } from '../src/utils/format.ts';
import {
  bindRuntimeEnvToIsolatedTestDb,
  getIsolatedTestDbReadiness,
  verifyConnectedTestDatabaseIdentity,
} from './helpers/testDb.ts';

describe('Step 4 — Admin & audit validators and escaping (unit)', () => {
  test('listAdminUsersQuerySchema applies defaults and validates filters', () => {
    const defaults = listAdminUsersQuerySchema.parse({});
    assert.equal(defaults.page, 1);
    assert.equal(defaults.pageSize, 20);
    assert.equal(defaults.search, undefined);
    assert.equal(defaults.role, undefined);
    assert.equal(defaults.isActive, undefined);

    const filtered = listAdminUsersQuerySchema.parse({
      search: '  Ada  ',
      role: 'faculty',
      isActive: 'false',
      page: '2',
      pageSize: '50',
    });
    assert.equal(filtered.search, 'Ada');
    assert.equal(filtered.role, 'faculty');
    assert.equal(filtered.isActive, false);
    assert.equal(filtered.page, 2);
    assert.equal(filtered.pageSize, 50);

    assert.equal(listAdminUsersQuerySchema.safeParse({ isActive: 'yes' }).success, false);
    assert.equal(listAdminUsersQuerySchema.safeParse({ role: 'superadmin' }).success, false);
    assert.equal(listAdminUsersQuerySchema.safeParse({ pageSize: '101' }).success, false);
    assert.equal(listAdminUsersQuerySchema.safeParse({ page: '0' }).success, false);
    assert.equal(listAdminUsersQuerySchema.safeParse({ unknown: 'x' }).success, false);
  });

  test('escapeLikePattern escapes SQL wildcard and escape characters', () => {
    assert.equal(escapeLikePattern('100%_test\\name'), '100\\%\\_test\\\\name');
    assert.equal(escapeLikePattern('ordinary'), 'ordinary');
  });

  test('updateUserStatusSchema enforces strict boolean payload', () => {
    assert.deepEqual(updateUserStatusSchema.parse({ isActive: false }), { isActive: false });
    assert.deepEqual(updateUserStatusSchema.parse({ isActive: true }), { isActive: true });
    assert.equal(updateUserStatusSchema.safeParse({ isActive: 'false' }).success, false);
    assert.equal(updateUserStatusSchema.safeParse({ isActive: 0 }).success, false);
    assert.equal(
      updateUserStatusSchema.safeParse({ isActive: false, role: 'student' }).success,
      false,
    );
  });

  test('listAuditLogsQuerySchema validates all 31 actions, IDs, date ranges, and pagination', () => {
    assert.equal(auditActionValues.length, 31);
    assert.deepEqual([...auditActionValues], [...auditActionEnum.enumValues]);
    assert.deepEqual(
      [...AUDIT_ACTION_OPTIONS],
      [...auditActionEnum.enumValues],
    );
    assert.deepEqual(
      Object.keys(AUDIT_ACTION_LABELS).sort(),
      [...auditActionEnum.enumValues].sort(),
    );

    // Every enum value must be accepted by listAuditLogsQuerySchema.
    for (const action of auditActionEnum.enumValues) {
      const check = listAuditLogsQuerySchema.safeParse({ action });
      assert.equal(check.success, true, `Expected action ${action} to be accepted`);
    }

    const parsed = listAuditLogsQuerySchema.parse({
      action: 'admin.user_deactivated',
      actorUserId: '1',
      targetUserId: '2',
      from: '2026-12-01',
      to: '2026-12-31',
      page: '1',
      pageSize: '25',
    });
    assert.equal(parsed.action, 'admin.user_deactivated');
    assert.equal(parsed.actorUserId, 1);
    assert.equal(parsed.targetUserId, 2);
    assert.equal(parsed.from?.toISOString(), '2026-12-01T00:00:00.000Z');
    assert.equal(parsed.to?.toISOString(), '2026-12-31T23:59:59.999Z');

    // Phase 2B actions parse cleanly.
    for (const action of [
      'alert.broadcasted',
      'notice.deleted',
      'document.uploaded',
      'team.closed',
    ] as const) {
      assert.equal(listAuditLogsQuerySchema.parse({ action }).action, action);
    }

    // Reversed range must fail.
    assert.equal(
      listAuditLogsQuerySchema.safeParse({
        from: '2026-12-31',
        to: '2026-12-01',
      }).success,
      false,
    );
    assert.equal(listAuditLogsQuerySchema.safeParse({ action: 'invalid.action' }).success, false);
    assert.equal(listAuditLogsQuerySchema.safeParse({ from: 'not-a-date' }).success, false);
    assert.equal(listAuditLogsQuerySchema.safeParse({ actorUserId: '-3' }).success, false);
    assert.equal(listAuditLogsQuerySchema.safeParse({ pageSize: '101' }).success, false);
    assert.equal(listAuditLogsQuerySchema.safeParse({ extra: '1' }).success, false);
  });

  test('unit suite never initializes global._postgresPool', () => {
    const globalState = globalThis as { _postgresPool?: unknown };
    assert.equal(globalState._postgresPool, undefined);
  });
});

const readiness = getIsolatedTestDbReadiness();

describe(
  'Step 4 — Admin user management & audit API integration (isolated test DB required)',
  { skip: !readiness.ready ? readiness.reason : false },
  () => {
    let server: Server;
    let baseUrl = '';
    let admin1Token = '';
    let admin1Id = 0;
    let admin2Token = '';
    let admin2Id = 0;
    let studentToken = '';
    let studentId = 0;
    let studentSecondToken = '';
    let studentEmail = '';
    let eqRef: typeof import('drizzle-orm')['eq'];
    let dbRef: typeof import('../src/db/index.ts')['db'];
    let poolRef: typeof import('../src/db/index.ts')['pool'];
    let usersRef: typeof import('../src/db/schema.ts')['users'];

    before(async () => {
      const bootstrapKey = crypto.randomBytes(24).toString('hex');
      process.env['ADMIN_BOOTSTRAP_KEY'] = bootstrapKey;

      const cfg = bindRuntimeEnvToIsolatedTestDb();
      const ormMod = await import('drizzle-orm');
      const dbMod = await import('../src/db/index.ts');
      const schemaMod = await import('../src/db/schema.ts');
      const { createApp } = await import('../server/app.ts');

      eqRef = ormMod.eq;
      dbRef = dbMod.db;
      poolRef = dbMod.pool;
      usersRef = schemaMod.users;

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

      const suffix = Date.now();
      const admin1Res = await fetch(`${baseUrl}/api/auth/bootstrap-admin`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Admin-Bootstrap-Key': bootstrapKey,
        },
        body: JSON.stringify({
          fullName: 'Primary Admin',
          email: `step4.admin1.${suffix}@campus.test`,
          password: 'AdminPassword1!',
          department: 'Administration',
        }),
      });
      assert.equal(admin1Res.status, 201);
      const admin1Data = (await admin1Res.json()) as { token: string; user: { id: number } };
      admin1Token = admin1Data.token;
      admin1Id = admin1Data.user.id;

      // Register second user and promote to admin for concurrent last-admin tests.
      const admin2Email = `step4.admin2.${suffix}@campus.test`;
      const admin2Reg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Secondary Admin',
          email: admin2Email,
          password: 'AdminPassword2!',
          department: 'Operations',
        }),
      });
      assert.equal(admin2Reg.status, 201);
      const admin2Data = (await admin2Reg.json()) as { token: string; user: { id: number } };
      admin2Token = admin2Data.token;
      admin2Id = admin2Data.user.id;

      const promoteRes = await fetch(`${baseUrl}/api/admin/users/${admin2Id}/role`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin1Token}`,
        },
        body: JSON.stringify({ role: 'admin' }),
      });
      assert.equal(promoteRes.status, 200);

      studentEmail = `step4.student_${suffix}@campus.test`;
      const studentReg = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Maya Student',
          email: studentEmail,
          password: 'StudentPassword1!',
          department: 'Engineering',
        }),
      });
      assert.equal(studentReg.status, 201);
      const studentData = (await studentReg.json()) as { token: string; user: { id: number } };
      studentToken = studentData.token;
      studentId = studentData.user.id;

      await dbRef
        .update(usersRef)
        .set({ studentId: `PRIVATE-S4-${suffix}` })
        .where(eqRef(usersRef.id, studentId));

      const studentLogin2 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: studentEmail, password: 'StudentPassword1!' }),
      });
      assert.equal(studentLogin2.status, 200);
      studentSecondToken = ((await studentLogin2.json()) as { token: string }).token;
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

    test('rejects non-admin access on all admin user and audit routes', async () => {
      const checks = [
        fetch(`${baseUrl}/api/admin/users`, {
          headers: { Authorization: `Bearer ${studentToken}` },
        }),
        fetch(`${baseUrl}/api/admin/users/${studentId}`, {
          headers: { Authorization: `Bearer ${studentToken}` },
        }),
        fetch(`${baseUrl}/api/admin/users/${studentId}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${studentToken}`,
          },
          body: JSON.stringify({ isActive: false }),
        }),
        fetch(`${baseUrl}/api/admin/users/${studentId}/revoke-sessions`, {
          method: 'POST',
          headers: { Authorization: `Bearer ${studentToken}` },
        }),
        fetch(`${baseUrl}/api/admin/audit-logs`, {
          headers: { Authorization: `Bearer ${studentToken}` },
        }),
      ];

      const responses = await Promise.all(checks);
      for (const res of responses) {
        assert.equal(res.status, 403);
      }
    });

    test('supports escaped search, role/status filtering, pagination, and omits sensitive fields', async () => {
      const listRes = await fetch(
        `${baseUrl}/api/admin/users?search=${encodeURIComponent('student_')}&role=student&isActive=true&page=1&pageSize=10`,
        { headers: { Authorization: `Bearer ${admin1Token}` } },
      );
      assert.equal(listRes.status, 200);
      assert.equal(listRes.headers.get('cache-control'), 'no-store');
      const body = (await listRes.json()) as {
        users: Array<Record<string, unknown>>;
        pagination: { page: number; pageSize: number; total: number; totalPages: number };
      };
      assert.equal(body.users.length, 1);
      assert.equal(body.users[0]['id'], studentId);
      assert.equal('passwordHash' in body.users[0], false);
      assert.equal('tokenHash' in body.users[0], false);
      assert.equal('studentId' in body.users[0], false);

      // Wildcard % must NOT match everyone.
      const wildcardRes = await fetch(
        `${baseUrl}/api/admin/users?search=${encodeURIComponent('%')}`,
        { headers: { Authorization: `Bearer ${admin1Token}` } },
      );
      assert.equal(wildcardRes.status, 200);
      const wildcardBody = (await wildcardRes.json()) as { users: unknown[] };
      assert.equal(wildcardBody.users.length, 0);

      const detailRes = await fetch(`${baseUrl}/api/admin/users/${studentId}`, {
        headers: { Authorization: `Bearer ${admin1Token}` },
      });
      assert.equal(detailRes.status, 200);
      const detail = ((await detailRes.json()) as { user: Record<string, unknown> }).user;
      assert.equal(detail['activeSessionCount'], 2);
      assert.equal('passwordHash' in detail, false);
      assert.equal('studentId' in detail, false);
    });

    test('prevents self-deactivation and atomically deactivates/reactivates accounts with audit trail', async () => {
      const selfRes = await fetch(`${baseUrl}/api/admin/users/${admin1Id}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin1Token}`,
        },
        body: JSON.stringify({ isActive: false }),
      });
      assert.equal(selfRes.status, 403);

      const deactivateRes = await fetch(`${baseUrl}/api/admin/users/${studentId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin1Token}`,
        },
        body: JSON.stringify({ isActive: false }),
      });
      assert.equal(deactivateRes.status, 200);
      const deactBody = (await deactivateRes.json()) as {
        changed: boolean;
        revokedSessionsCount: number;
        user: { isActive: boolean };
      };
      assert.equal(deactBody.changed, true);
      assert.equal(deactBody.user.isActive, false);
      assert.equal(deactBody.revokedSessionsCount, 2);

      // Both student sessions are revoked immediately.
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${studentToken}` },
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${studentSecondToken}` },
          })
        ).status,
        401,
      );

      // Reactivate student and confirm revoked sessions stay revoked while login works.
      const reactivateRes = await fetch(`${baseUrl}/api/admin/users/${studentId}/status`, {
        method: 'PATCH',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${admin1Token}`,
        },
        body: JSON.stringify({ isActive: true }),
      });
      assert.equal(reactivateRes.status, 200);
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${studentToken}` },
          })
        ).status,
        401,
      );

      const relogin = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: studentEmail, password: 'StudentPassword1!' }),
      });
      assert.equal(relogin.status, 200);

      // Admin revoke-sessions revokes newly created session and audits admin.sessions_revoked.
      const revRes = await fetch(`${baseUrl}/api/admin/users/${studentId}/revoke-sessions`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${admin1Token}` },
      });
      assert.equal(revRes.status, 200);
      assert.equal(
        ((await revRes.json()) as { revokedSessionsCount: number }).revokedSessionsCount,
        1,
      );
    });

    test('protects the last active administrator under concurrent deactivation requests', async () => {
      const [r1, r2] = await Promise.all([
        fetch(`${baseUrl}/api/admin/users/${admin2Id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${admin1Token}`,
          },
          body: JSON.stringify({ isActive: false }),
        }),
        fetch(`${baseUrl}/api/admin/users/${admin1Id}/status`, {
          method: 'PATCH',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${admin2Token}`,
          },
          body: JSON.stringify({ isActive: false }),
        }),
      ]);

      const statuses = [r1.status, r2.status].sort();
      // Exactly one succeeds (200) and the other is blocked by LAST_ADMIN_PROTECTION (409).
      assert.deepEqual(statuses, [200, 409]);

      const survivorToken = r1.status === 200 ? admin1Token : admin2Token;
      const auditRes = await fetch(
        `${baseUrl}/api/admin/audit-logs?action=admin.user_deactivated&page=1&pageSize=10`,
        { headers: { Authorization: `Bearer ${survivorToken}` } },
      );
      assert.equal(auditRes.status, 200);
      const auditBody = (await auditRes.json()) as {
        logs: Array<{ id: number; createdAt: string; metadata: Record<string, unknown> }>;
      };
      assert.equal(auditBody.logs.length >= 1, true);
      for (const entry of auditBody.logs) {
        assert.equal('passwordHash' in entry.metadata, false);
        assert.equal('studentId' in entry.metadata, false);
      }

      // Audit API is strictly read-only.
      const firstId = auditBody.logs[0].id;
      const delRes = await fetch(`${baseUrl}/api/admin/audit-logs/${firstId}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${survivorToken}` },
      });
      assert.equal(delRes.status, 404);
    });
  },
);
