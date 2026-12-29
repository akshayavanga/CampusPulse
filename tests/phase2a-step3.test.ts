import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { hashPassword, verifyPassword } from '../server/services/password.service.ts';
import { changePasswordSchema, passwordSchema } from '../server/validators/auth.validators.ts';
import {
  bindRuntimeEnvToIsolatedTestDb,
  getIsolatedTestDbReadiness,
  verifyConnectedTestDatabaseIdentity,
} from './helpers/testDb.ts';

describe('Step 3 — Password policy, validation, and scrypt hashing (unit)', () => {
  test('changePasswordSchema validates fields and defaults revokeOtherSessions to false', () => {
    const parsed = changePasswordSchema.parse({
      currentPassword: 'OldPassword1!',
      newPassword: 'NewPassword2!',
    });

    assert.equal(parsed.currentPassword, 'OldPassword1!');
    assert.equal(parsed.newPassword, 'NewPassword2!');
    assert.equal(parsed.revokeOtherSessions, false);

    const optIn = changePasswordSchema.parse({
      currentPassword: 'OldPassword1!',
      newPassword: 'NewPassword2!',
      revokeOtherSessions: true,
    });
    assert.equal(optIn.revokeOtherSessions, true);
  });

  test('changePasswordSchema rejects weak passwords, wrong types, and extra fields', () => {
    const invalidPayloads: Array<Record<string, unknown>> = [
      { currentPassword: '', newPassword: 'NewPassword2!' },
      { currentPassword: 'OldPassword1!', newPassword: 'short1' },
      { currentPassword: 'OldPassword1!', newPassword: 'onlyletterslong' },
      { currentPassword: 'OldPassword1!', newPassword: '1234567890' },
      { currentPassword: 'OldPassword1!', newPassword: 'x'.repeat(129) },
      { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!', revokeOtherSessions: 'true' },
      { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!', revokeOtherSessions: 1 },
      { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!', userId: 99 },
      { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!', role: 'admin' },
      { currentPassword: 'OldPassword1!', newPassword: 'NewPassword2!', passwordHash: 'scrypt:x' },
    ];

    for (const payload of invalidPayloads) {
      const result = changePasswordSchema.safeParse(payload);
      assert.equal(result.success, false, `Expected rejection for ${JSON.stringify(payload)}`);
    }

    assert.equal(passwordSchema.safeParse('ValidPass1!').success, true);
  });

  test('salted scrypt produces unique hashes and verifies correctly', async () => {
    const hash1 = await hashPassword('CampusPass99!');
    const hash2 = await hashPassword('CampusPass99!');

    assert.notEqual(hash1, hash2);
    assert.equal(hash1.startsWith('scrypt$'), true);
    assert.equal(await verifyPassword('CampusPass99!', hash1), true);
    assert.equal(await verifyPassword('WrongPass99!', hash1), false);
    assert.equal(await verifyPassword('CampusPass99!', 'malformed-hash'), false);
  });

  test('opaque 256-bit token and SHA-256 hash format remain intact', () => {
    const rawToken = crypto.randomBytes(32).toString('base64url');
    const digest = crypto.createHash('sha256').update(rawToken).digest('hex');

    assert.equal(Buffer.from(rawToken, 'base64url').length, 32);
    assert.match(digest, /^[0-9a-f]{64}$/);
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
  'Step 3 — Password change & session management integration (isolated test DB required)',
  { skip: !readiness.ready ? readiness.reason : false },
  () => {
    let server: Server;
    let baseUrl = '';
    let userAEmail = '';
    let userAId = 0;
    let sessionA1Token = '';
    let sessionA1Id = 0;
    let sessionA2Token = '';
    let sessionA2Id = 0;
    let sessionA3Token = '';
    let sessionBToken = '';
    let sessionBId = 0;
    let eqRef: typeof import('drizzle-orm')['eq'];
    let dbRef: typeof import('../src/db/index.ts')['db'];
    let poolRef: typeof import('../src/db/index.ts')['pool'];
    let auditLogsRef: typeof import('../src/db/schema.ts')['auditLogs'];

    before(async () => {
      const cfg = bindRuntimeEnvToIsolatedTestDb();
      const ormMod = await import('drizzle-orm');
      const dbMod = await import('../src/db/index.ts');
      const schemaMod = await import('../src/db/schema.ts');
      const { createApp } = await import('../server/app.ts');

      eqRef = ormMod.eq;
      dbRef = dbMod.db;
      poolRef = dbMod.pool;
      auditLogsRef = schemaMod.auditLogs;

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
      userAEmail = `step3.a.${suffix}@campus.test`;

      const regA = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Step Three A',
          email: userAEmail,
          password: 'InitialPassword1!',
        }),
      });
      assert.equal(regA.status, 201);
      const dataA1 = (await regA.json()) as { token: string; user: { id: number } };
      sessionA1Token = dataA1.token;
      userAId = dataA1.user.id;

      const loginA2 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Device-2' },
        body: JSON.stringify({ email: userAEmail, password: 'InitialPassword1!' }),
      });
      assert.equal(loginA2.status, 200);
      sessionA2Token = ((await loginA2.json()) as { token: string }).token;

      const loginA3 = await fetch(`${baseUrl}/api/auth/login`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'User-Agent': 'Device-3' },
        body: JSON.stringify({ email: userAEmail, password: 'InitialPassword1!' }),
      });
      assert.equal(loginA3.status, 200);
      sessionA3Token = ((await loginA3.json()) as { token: string }).token;

      const regB = await fetch(`${baseUrl}/api/auth/register`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fullName: 'Step Three B',
          email: `step3.b.${suffix}@campus.test`,
          password: 'OtherPassword1!',
        }),
      });
      assert.equal(regB.status, 201);
      sessionBToken = ((await regB.json()) as { token: string }).token;

      const listA = await fetch(`${baseUrl}/api/auth/sessions`, {
        headers: { Authorization: `Bearer ${sessionA1Token}` },
      });
      assert.equal(listA.status, 200);
      const bodyA = (await listA.json()) as {
        sessions: Array<{ id: number; userAgent: string | null; isCurrent: boolean }>;
      };
      assert.equal(bodyA.sessions.length, 3);
      for (const s of bodyA.sessions) {
        assert.equal('token' in s, false);
        assert.equal('tokenHash' in s, false);
      }
      sessionA1Id = bodyA.sessions.find((s) => s.isCurrent)!.id;
      sessionA2Id = bodyA.sessions.find((s) => s.userAgent === 'Device-2')!.id;

      const listB = await fetch(`${baseUrl}/api/auth/sessions`, {
        headers: { Authorization: `Bearer ${sessionBToken}` },
      });
      assert.equal(listB.status, 200);
      const bodyB = (await listB.json()) as { sessions: Array<{ id: number }> };
      assert.equal(bodyB.sessions.length, 1);
      sessionBId = bodyB.sessions[0].id;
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

    test('blocks revoking current session and cross-account sessions', async () => {
      const selfRevoke = await fetch(`${baseUrl}/api/auth/sessions/${sessionA1Id}`, {
        method: 'DELETE',
        headers: { Authorization: `Bearer ${sessionA1Token}` },
      });
      assert.equal(selfRevoke.status, 409);

      const crossReqId = `req-cross-${Date.now()}`;
      const crossRevoke = await fetch(`${baseUrl}/api/auth/sessions/${sessionBId}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionA1Token}`,
          'X-Request-Id': crossReqId,
        },
      });
      assert.equal(crossRevoke.status, 404);

      const bMe = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${sessionBToken}` },
      });
      assert.equal(bMe.status, 200);

      const crossAudit = await dbRef
        .select()
        .from(auditLogsRef)
        .where(eqRef(auditLogsRef.requestId, crossReqId));
      assert.equal(crossAudit.length, 0);
    });

    test('rejects incorrect current password and same password without side effects', async () => {
      const wrongReqId = `req-wrong-pw-${Date.now()}`;
      const wrongRes = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionA1Token}`,
          'X-Request-Id': wrongReqId,
        },
        body: JSON.stringify({
          currentPassword: 'WrongPassword1!',
          newPassword: 'UpdatedPassword2!',
          revokeOtherSessions: true,
        }),
      });
      assert.equal(wrongRes.status, 401);

      const a2StillActive = await fetch(`${baseUrl}/api/auth/me`, {
        headers: { Authorization: `Bearer ${sessionA2Token}` },
      });
      assert.equal(a2StillActive.status, 200);

      const sameRes = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionA1Token}`,
        },
        body: JSON.stringify({
          currentPassword: 'InitialPassword1!',
          newPassword: 'InitialPassword1!',
        }),
      });
      assert.equal(sameRes.status, 400);

      const wrongAudit = await dbRef
        .select()
        .from(auditLogsRef)
        .where(eqRef(auditLogsRef.requestId, wrongReqId));
      assert.equal(wrongAudit.length, 0);
    });

    test('changes password keeping current session active by default, then revokes others on opt-in', async () => {
      const change1ReqId = `req-pw-1-${Date.now()}`;
      const change1 = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionA1Token}`,
          'X-Request-Id': change1ReqId,
        },
        body: JSON.stringify({
          currentPassword: 'InitialPassword1!',
          newPassword: 'UpdatedPassword2!',
        }),
      });
      assert.equal(change1.status, 200);
      const change1Body = (await change1.json()) as {
        revokedOtherSessionsCount: number;
        currentSessionPreserved: boolean;
      };
      assert.equal(change1Body.revokedOtherSessionsCount, 0);
      assert.equal(change1Body.currentSessionPreserved, true);

      // Both current and other session remain active by default.
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${sessionA1Token}` },
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${sessionA2Token}` },
          })
        ).status,
        200,
      );

      // Audit entry exists and contains zero secrets.
      const audit1 = await dbRef
        .select()
        .from(auditLogsRef)
        .where(eqRef(auditLogsRef.requestId, change1ReqId));
      assert.equal(audit1.length, 1);
      assert.equal(audit1[0].action, 'user.password_changed');
      assert.equal(audit1[0].actorUserId, userAId);
      assert.equal(JSON.stringify(audit1[0].metadata).includes('UpdatedPassword2!'), false);

      // Revoke single other session explicitly and verify audit row.
      const revReqId = `req-rev-single-${Date.now()}`;
      const revRes = await fetch(`${baseUrl}/api/auth/sessions/${sessionA2Id}`, {
        method: 'DELETE',
        headers: {
          Authorization: `Bearer ${sessionA1Token}`,
          'X-Request-Id': revReqId,
        },
      });
      assert.equal(revRes.status, 200);
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${sessionA2Token}` },
          })
        ).status,
        401,
      );
      const revAudit = await dbRef
        .select()
        .from(auditLogsRef)
        .where(eqRef(auditLogsRef.requestId, revReqId));
      assert.equal(revAudit.length, 1);
      assert.equal(revAudit[0].action, 'user.session_revoked');

      // Second password change with revokeOtherSessions: true revokes sessionA3, keeps sessionA1.
      const change2ReqId = `req-pw-2-${Date.now()}`;
      const change2 = await fetch(`${baseUrl}/api/auth/change-password`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${sessionA1Token}`,
          'X-Request-Id': change2ReqId,
        },
        body: JSON.stringify({
          currentPassword: 'UpdatedPassword2!',
          newPassword: 'FinalPassword3!',
          revokeOtherSessions: true,
        }),
      });
      assert.equal(change2.status, 200);
      const change2Body = (await change2.json()) as {
        revokedOtherSessionsCount: number;
        currentSessionPreserved: boolean;
      };
      assert.equal(change2Body.revokedOtherSessionsCount, 1);
      assert.equal(change2Body.currentSessionPreserved, true);
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${sessionA1Token}` },
          })
        ).status,
        200,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/me`, {
            headers: { Authorization: `Bearer ${sessionA3Token}` },
          })
        ).status,
        401,
      );

      // Verify old password fails and new password succeeds on login.
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: userAEmail, password: 'UpdatedPassword2!' }),
          })
        ).status,
        401,
      );
      assert.equal(
        (
          await fetch(`${baseUrl}/api/auth/login`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ email: userAEmail, password: 'FinalPassword3!' }),
          })
        ).status,
        200,
      );
    });
  },
);
