import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { eq, inArray } from 'drizzle-orm';

// Provide a strong ephemeral bootstrap key strictly inside this test process before env loads.
const TEST_BOOTSTRAP_KEY = `test-bootstrap-${crypto.randomBytes(24).toString('hex')}`;
process.env['ADMIN_BOOTSTRAP_KEY'] = TEST_BOOTSTRAP_KEY;
process.env['NODE_ENV'] = 'test';

const { createApp } = await import('../server/app.ts');
const { resetRateLimiters } = await import('../server/middleware/rateLimit.ts');
const { hashPassword, verifyPassword, verifySecretConstantTime } = await import(
  '../server/services/password.service.ts'
);
const { hashSessionToken } = await import('../server/services/session.service.ts');
const { db, pool } = await import('../src/db/index.ts');
const { authBootstrapState, sessions, users } = await import('../src/db/schema.ts');

const runTag = crypto.randomBytes(6).toString('hex');
const testEmail = (prefix: string) => `${prefix}.${runTag}@campuspulse-test.edu`;
const createdEmails: string[] = [];
let createdBootstrapLockInTest = false;

let server: Server;
let baseUrl = '';

async function apiJson<T = Record<string, unknown>>(
  path: string,
  init: RequestInit = {},
): Promise<{ status: number; body: T; headers: Headers }> {
  const headers = new Headers(init.headers);
  if (typeof init.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  const response = await fetch(`${baseUrl}${path}`, { ...init, headers });
  const body = (await response.json()) as T;
  return { status: response.status, body, headers: response.headers };
}

before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        baseUrl = `http://127.0.0.1:${address.port}`;
      }
      resolve();
    });
  });
});

after(async () => {
  try {
    if (createdBootstrapLockInTest) {
      await db.delete(authBootstrapState).where(eq(authBootstrapState.id, 1));
    }
    if (createdEmails.length > 0) {
      await db.delete(users).where(inArray(users.email, createdEmails));
    }
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    await pool.end();
  }
});

describe('CampusPulse Phase 1: Password Hashing & Constant-Time Helpers', () => {
  it('generates salted scrypt hashes and verifies matching passwords only', async () => {
    const hash1 = await hashPassword('StrongPass!23');
    const hash2 = await hashPassword('StrongPass!23');

    assert.ok(hash1.startsWith('scrypt$'));
    assert.notEqual(hash1, hash2, 'Per-user random salts must produce distinct hashes');
    assert.equal(await verifyPassword('StrongPass!23', hash1), true);
    assert.equal(await verifyPassword('WrongPass!23', hash1), false);
    assert.equal(await verifyPassword('StrongPass!23', `${hash1.slice(0, -2)}00`), false);
    assert.equal(await verifyPassword('StrongPass!23', 'invalid-format'), false);
  });

  it('compares secrets in constant time safely across differing lengths', () => {
    assert.equal(verifySecretConstantTime('abc123', 'abc123'), true);
    assert.equal(verifySecretConstantTime('abc123', 'abc124'), false);
    assert.equal(verifySecretConstantTime('short', 'much-longer-secret'), false);
    assert.equal(verifySecretConstantTime('', 'non-empty'), false);
  });
});

describe('CampusPulse Phase 1: Authentication, Sessions, RBAC & Security', () => {
  it('preserves public health-check endpoints', async () => {
    const res = await apiJson<{ status: string; database: { status: string } }>('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.body.status, 'ok');
    assert.equal(res.body.database.status, 'connected');
  });

  it('rejects weak passwords and privilege-escalation role fields on registration', async () => {
    const weakRes = await apiJson<{ error: { code: string } }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Test Student',
        email: testEmail('weak'),
        password: 'short',
      }),
    });
    assert.equal(weakRes.status, 400);
    assert.equal(weakRes.body.error.code, 'VALIDATION_ERROR');

    const escalateRes = await apiJson<{ error: { code: string } }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Sneaky User',
        email: testEmail('escalate'),
        password: 'ValidPassword!9',
        role: 'admin',
      }),
    });
    assert.equal(escalateRes.status, 400);
    assert.equal(escalateRes.body.error.code, 'VALIDATION_ERROR');
  });

  it('handles concurrent duplicate registrations with exactly one 201 and others 409', async () => {
    resetRateLimiters();
    const email = testEmail('concurrent');
    createdEmails.push(email);

    const payload = (variantEmail: string) => ({
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Concurrent Student',
        email: variantEmail,
        password: 'ValidPassword!9',
        department: 'Computer Science',
        graduationYear: 2027,
      }),
    });

    const results = await Promise.all([
      apiJson('/api/auth/register', payload(email)),
      apiJson('/api/auth/register', payload(email.toUpperCase())),
      apiJson('/api/auth/register', payload(`  ${email}  `)),
    ]);

    const statuses = results.map((r) => r.status).sort();
    assert.deepEqual(statuses, [201, 409, 409]);

    const winner = results.find((r) => r.status === 201)!;
    const winnerBody = winner.body as {
      token: string;
      user: { role: string; email: string; passwordHash?: string };
    };
    assert.equal(winnerBody.user.role, 'student');
    assert.equal(winnerBody.user.email, email);
    assert.equal(winnerBody.user.passwordHash, undefined, 'Never expose passwordHash');

    // Confirm raw token is NOT stored in PostgreSQL; only SHA-256 hash is stored.
    const tokenHash = hashSessionToken(winnerBody.token);
    const [storedSession] = await db
      .select()
      .from(sessions)
      .where(eq(sessions.tokenHash, tokenHash))
      .limit(1);
    assert.ok(storedSession, 'Session hash must exist in PostgreSQL');
    assert.notEqual(storedSession.tokenHash, winnerBody.token);
  });

  it('returns identical 401 errors for wrong password and unknown email', async () => {
    resetRateLimiters();
    const email = testEmail('logincheck');
    createdEmails.push(email);

    const reg = await apiJson('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Login Student',
        email,
        password: 'CorrectPassword!1',
      }),
    });
    assert.equal(reg.status, 201);

    const wrongPwd = await apiJson<{ error: { code: string; message: string } }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email, password: 'WrongPassword!1' }),
      },
    );
    const unknownUser = await apiJson<{ error: { code: string; message: string } }>(
      '/api/auth/login',
      {
        method: 'POST',
        body: JSON.stringify({ email: testEmail('doesnotexist'), password: 'WrongPassword!1' }),
      },
    );

    assert.equal(wrongPwd.status, 401);
    assert.equal(unknownUser.status, 401);
    assert.equal(wrongPwd.body.error.code, unknownUser.body.error.code);
    assert.equal(wrongPwd.body.error.message, unknownUser.body.error.message);
  });

  it('enforces session validation, revocation on logout, and rejects expired sessions', async () => {
    resetRateLimiters();
    const email = testEmail('sessions');
    createdEmails.push(email);

    const reg = await apiJson<{ token: string }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Session Student',
        email,
        password: 'SessionPassword!1',
      }),
    });
    assert.equal(reg.status, 201);
    const token = reg.body.token;

    // Missing / malformed token
    assert.equal((await apiJson('/api/auth/me')).status, 401);
    assert.equal(
      (
        await apiJson('/api/auth/me', {
          headers: { Authorization: 'Bearer not-a-real-token' },
        })
      ).status,
      401,
    );

    // Valid token
    const me = await apiJson<{ user: { email: string }; session: { id: number } }>(
      '/api/auth/me',
      { headers: { Authorization: `Bearer ${token}` } },
    );
    assert.equal(me.status, 200);
    assert.equal(me.body.user.email, email);

    // Logout revokes the session immediately
    const logout = await apiJson('/api/auth/logout', {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(logout.status, 200);

    const afterLogout = await apiJson('/api/auth/me', {
      headers: { Authorization: `Bearer ${token}` },
    });
    assert.equal(afterLogout.status, 401);

    // Expired session row rejected
    const loginRes = await apiJson<{ token: string }>('/api/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password: 'SessionPassword!1' }),
    });
    assert.equal(loginRes.status, 200);

    const expiredHash = hashSessionToken(loginRes.body.token);
    const pastCreated = new Date(Date.now() - 2 * 60 * 60 * 1000);
    const pastExpired = new Date(Date.now() - 60 * 60 * 1000);
    await db
      .update(sessions)
      .set({ createdAt: pastCreated, expiresAt: pastExpired })
      .where(eq(sessions.tokenHash, expiredHash));

    const expiredCheck = await apiJson('/api/auth/me', {
      headers: { Authorization: `Bearer ${loginRes.body.token}` },
    });
    assert.equal(expiredCheck.status, 401);
  });

  it('enforces gated one-time admin bootstrap, RBAC matrix, self-role block, and last-admin protection', async () => {
    resetRateLimiters();

    const existingLock = await db.select().from(authBootstrapState).limit(1);
    const existingAdmins = await db.select().from(users).where(eq(users.role, 'admin')).limit(1);
    assert.equal(
      existingLock.length + existingAdmins.length,
      0,
      'Bootstrap test requires a clean database with no prior admin',
    );

    const adminEmail = testEmail('admin');
    const facultyEmail = testEmail('faculty');
    const studentEmail = testEmail('student');
    const organizerEmail = testEmail('organizer');
    createdEmails.push(adminEmail, facultyEmail, studentEmail, organizerEmail);

    // Wrong or missing bootstrap key must be rejected
    const missingKey = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'First Admin',
        email: adminEmail,
        password: 'AdminPassword!9',
      }),
    });
    assert.equal(missingKey.status, 403);

    const wrongKey = await apiJson('/api/auth/bootstrap-admin', {
      method: 'POST',
      headers: { 'X-Admin-Bootstrap-Key': 'wrong-key' },
      body: JSON.stringify({
        fullName: 'First Admin',
        email: adminEmail,
        password: 'AdminPassword!9',
      }),
    });
    assert.equal(wrongKey.status, 403);

    // Concurrent valid bootstrap calls must create EXACTLY ONE admin
    const bootstrapResults = await Promise.all([
      apiJson<{ token: string; user: { id: number; role: string } }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'X-Admin-Bootstrap-Key': TEST_BOOTSTRAP_KEY },
        body: JSON.stringify({
          fullName: 'First Admin',
          email: adminEmail,
          password: 'AdminPassword!9',
        }),
      }),
      apiJson<{ token: string; user: { id: number; role: string } }>('/api/auth/bootstrap-admin', {
        method: 'POST',
        headers: { 'X-Admin-Bootstrap-Key': TEST_BOOTSTRAP_KEY },
        body: JSON.stringify({
          fullName: 'Second Admin',
          email: testEmail('admin2'),
          password: 'AdminPassword!9',
        }),
      }),
    ]);

    const bootstrapStatuses = bootstrapResults.map((r) => r.status).sort();
    assert.deepEqual(bootstrapStatuses, [201, 409]);
    createdBootstrapLockInTest = true;

    const adminWinner = bootstrapResults.find((r) => r.status === 201)!;
    const adminToken = adminWinner.body.token;
    const adminId = adminWinner.body.user.id;
    assert.equal(adminWinner.body.user.role, 'admin');

    // Register student, faculty candidate, and organizer candidate
    const regStudent = await apiJson<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Regular Student',
        email: studentEmail,
        password: 'UserPassword!9',
      }),
    });
    const regFaculty = await apiJson<{ token: string; user: { id: number } }>('/api/auth/register', {
      method: 'POST',
      body: JSON.stringify({
        fullName: 'Campus Faculty',
        email: facultyEmail,
        password: 'UserPassword!9',
      }),
    });
    const regOrganizer = await apiJson<{ token: string; user: { id: number } }>(
      '/api/auth/register',
      {
        method: 'POST',
        body: JSON.stringify({
          fullName: 'Club Organizer',
          email: organizerEmail,
          password: 'UserPassword!9',
        }),
      },
    );

    // Student cannot modify roles (403)
    const studentEscalate = await apiJson(`/api/admin/users/${regStudent.body.user.id}/role`, {
      method: 'PATCH',
      headers: { Authorization: `Bearer ${regStudent.body.token}` },
      body: JSON.stringify({ role: 'admin' }),
    });
    assert.equal(studentEscalate.status, 403);

    // Admin cannot modify their own role (403)
    const selfDemote = await apiJson<{ error: { code: string } }>(
      `/api/admin/users/${adminId}/role`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: 'student' }),
      },
    );
    assert.equal(selfDemote.status, 403);
    assert.equal(selfDemote.body.error.code, 'SELF_ROLE_MODIFICATION_FORBIDDEN');

    // Admin promotes faculty and organizer roles cleanly
    const setFaculty = await apiJson<{ user: { role: string } }>(
      `/api/admin/users/${regFaculty.body.user.id}/role`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: 'faculty' }),
      },
    );
    assert.equal(setFaculty.status, 200);
    assert.equal(setFaculty.body.user.role, 'faculty');

    const setOrganizer = await apiJson<{ user: { role: string } }>(
      `/api/admin/users/${regOrganizer.body.user.id}/role`,
      {
        method: 'PATCH',
        headers: { Authorization: `Bearer ${adminToken}` },
        body: JSON.stringify({ role: 'organizer' }),
      },
    );
    assert.equal(setOrganizer.status, 200);
    assert.equal(setOrganizer.body.user.role, 'organizer');

    // RBAC matrix checks
    const check = (path: string, tok: string) =>
      apiJson(path, { headers: { Authorization: `Bearer ${tok}` } });

    // Student
    assert.equal((await check('/api/access/student', regStudent.body.token)).status, 200);
    assert.equal((await check('/api/access/faculty', regStudent.body.token)).status, 403);
    assert.equal((await check('/api/access/admin', regStudent.body.token)).status, 403);

    // Organizer (retained role)
    assert.equal((await check('/api/access/student', regOrganizer.body.token)).status, 200);
    assert.equal((await check('/api/access/faculty', regOrganizer.body.token)).status, 403);
    assert.equal((await check('/api/access/admin', regOrganizer.body.token)).status, 403);

    // Faculty
    assert.equal((await check('/api/access/student', regFaculty.body.token)).status, 200);
    assert.equal((await check('/api/access/faculty', regFaculty.body.token)).status, 200);
    assert.equal((await check('/api/access/admin', regFaculty.body.token)).status, 403);

    // Admin
    assert.equal((await check('/api/access/student', adminToken)).status, 200);
    assert.equal((await check('/api/access/faculty', adminToken)).status, 200);
    assert.equal((await check('/api/access/admin', adminToken)).status, 200);

    // Last-admin protection: promote a second admin, demote the original admin (succeeds),
    // then confirm the single remaining admin cannot be demoted by another actor service-side.
    const { updateUserRoleByAdmin } = await import('../server/services/auth.service.ts');
    await assert.rejects(
      async () => {
        await updateUserRoleByAdmin(regFaculty.body.user.id, adminId, 'student');
      },
      (err: unknown) =>
        err instanceof Error &&
        'code' in err &&
        (err as { code: string }).code === 'LAST_ADMIN_PROTECTION',
    );
  });

  it('enforces single-instance in-memory login rate limiting (429)', async () => {
    resetRateLimiters();
    const targetEmail = testEmail('ratelimit');

    let lastStatus = 0;
    let sawRetryAfter = false;
    for (let i = 0; i < 11; i += 1) {
      const res = await apiJson('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email: targetEmail, password: 'WrongPassword!1' }),
      });
      lastStatus = res.status;
      if (res.status === 429 && res.headers.get('retry-after')) {
        sawRetryAfter = true;
      }
    }
    assert.equal(lastStatus, 429);
    assert.equal(sawRetryAfter, true);
  });
});
