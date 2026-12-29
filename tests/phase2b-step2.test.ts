import assert from 'node:assert/strict';
import type { Server } from 'node:http';
import { after, before, describe, test } from 'node:test';
import { isPendingMigration0003Error } from '../server/middleware/errorHandler.ts';
import {
  alertBroadcastRateLimiter,
  communicationMutationRateLimiter,
  loginRateLimiter,
  resetRateLimiters,
} from '../server/middleware/rateLimit.ts';
import {
  calculateComplianceMetrics,
  getDefinedChangedFields,
  isNoticeVisibleToSubject,
} from '../server/services/communicationRules.ts';
import {
  canAcknowledgeEmergencyAlert,
  canBroadcastEmergencyAlert,
  canPublishNotice,
  canResolveEmergencyAlert,
  canViewAlertAcknowledgementRoster,
  canViewEmergencyAlert,
  type PermissionSubject,
} from '../server/services/permissions.ts';
import {
  acknowledgeAlertSchema,
  alertComplianceQuerySchema,
  alertSeveritySchema,
  archiveNotificationSchema,
  createAlertSchema,
  createNoticeSchema,
  listAlertsQuerySchema,
  listNoticesQuerySchema,
  listNotificationsQuerySchema,
  resolveAlertSchema,
  sanitizeNotificationLinkPath,
  updateNoticeSchema,
} from '../server/validators/communication.validators.ts';
import {
  COMMUNICATIONS_MAX_BACKOFF_MS,
  COMMUNICATIONS_MIGRATION_BACKOFF_BASE_MS,
  COMMUNICATIONS_POLL_INTERVAL_MS,
  computeNextPollDelayMs,
} from '../src/hooks/useCommunicationsPolling.ts';
import {
  bindRuntimeEnvToIsolatedTestDb,
  getIsolatedTestDbReadiness,
  verifyConnectedTestDatabaseIdentity,
} from './helpers/testDb.ts';

const ADMIN: PermissionSubject = {
  id: 1,
  role: 'admin',
  department: null,
  graduationYear: null,
};

const FACULTY_CSE: PermissionSubject = {
  id: 2,
  role: 'faculty',
  department: 'CSE',
  graduationYear: null,
};

const FACULTY_ECE: PermissionSubject = {
  id: 3,
  role: 'faculty',
  department: 'ECE',
  graduationYear: null,
};

const FACULTY_NO_DEPT: PermissionSubject = {
  id: 4,
  role: 'faculty',
  department: null,
  graduationYear: null,
};

const ORGANIZER_CSE: PermissionSubject = {
  id: 5,
  role: 'organizer',
  department: 'CSE',
  graduationYear: 2026,
};

const STUDENT_CSE_2026: PermissionSubject = {
  id: 6,
  role: 'student',
  department: 'CSE',
  graduationYear: 2026,
};

const STUDENT_CSE_2027: PermissionSubject = {
  id: 7,
  role: 'student',
  department: 'CSE',
  graduationYear: 2027,
};

const STUDENT_ECE_2026: PermissionSubject = {
  id: 8,
  role: 'student',
  department: 'ECE',
  graduationYear: 2026,
};

describe('Phase 2B-2 — Communication validators, sanitizer, and permissions (unit)', () => {
  test('alertSeveritySchema and createAlertSchema enforce the 4 approved severities and strict fields', () => {
    assert.deepEqual(alertSeveritySchema.options, ['low', 'medium', 'high', 'critical']);

    for (const severity of ['low', 'medium', 'high', 'critical'] as const) {
      const parsed = createAlertSchema.parse({
        title: '  Lab Evacuation  ',
        message: '  Please evacuate Block B immediately.  ',
        severity,
        targetDepartment: '  CSE  ',
        targetGraduationYear: 2026,
        targetRole: 'student',
      });
      assert.equal(parsed.severity, severity);
      assert.equal(parsed.title, 'Lab Evacuation');
      assert.equal(parsed.message, 'Please evacuate Block B immediately.');
      assert.equal(parsed.targetDepartment, 'CSE');
      assert.equal(parsed.targetGraduationYear, 2026);
      assert.equal(parsed.targetRole, 'student');
    }

    // Default severity is medium; blank optional strings normalize to null.
    const defaults = createAlertSchema.parse({
      title: 'Water Maintenance',
      message: 'Water supply paused from 2 PM to 4 PM.',
      titleTe: '   ',
      targetDepartment: ' ',
    });
    assert.equal(defaults.severity, 'medium');
    assert.equal(defaults.titleTe, null);
    assert.equal(defaults.targetDepartment, null);
    assert.equal(defaults.targetGraduationYear, null);
    assert.equal(defaults.targetRole, null);

    // Reject legacy severity values and unknown keys.
    assert.equal(
      createAlertSchema.safeParse({
        title: 'Old Severity',
        message: 'Should fail validation.',
        severity: 'advisory',
      }).success,
      false,
    );
    assert.equal(
      createAlertSchema.safeParse({
        title: 'Old Severity',
        message: 'Should fail validation.',
        severity: 'warning',
      }).success,
      false,
    );
    assert.equal(
      createAlertSchema.safeParse({
        title: 'Extra Field',
        message: 'Should fail strict validation.',
        severity: 'high',
        createdById: 99,
      }).success,
      false,
    );
    assert.equal(
      createAlertSchema.safeParse({
        title: 'Bad Year',
        message: 'Should fail year bounds.',
        targetGraduationYear: 1800,
      }).success,
      false,
    );
  });

  test('acknowledgeAlertSchema, resolveAlertSchema, and alert query schemas validate bounds', () => {
    assert.deepEqual(acknowledgeAlertSchema.parse({}), { status: 'acknowledged', note: null });
    assert.deepEqual(acknowledgeAlertSchema.parse({ status: 'safe', note: '  At hostel  ' }), {
      status: 'safe',
      note: 'At hostel',
    });
    assert.deepEqual(acknowledgeAlertSchema.parse({ status: 'need_help' }), {
      status: 'need_help',
      note: null,
    });
    assert.equal(acknowledgeAlertSchema.safeParse({ status: 'ignored' }).success, false);
    assert.equal(
      acknowledgeAlertSchema.safeParse({ status: 'safe', userId: 1 }).success,
      false,
    );

    assert.deepEqual(resolveAlertSchema.parse({}), { resolutionNote: null });
    assert.equal(resolveAlertSchema.safeParse({ extra: true }).success, false);

    const listDefaults = listAlertsQuerySchema.parse({});
    assert.equal(listDefaults.status, 'active');
    assert.equal(listDefaults.page, 1);
    assert.equal(listDefaults.pageSize, 20);
    assert.equal(listAlertsQuerySchema.safeParse({ pageSize: '51' }).success, false);
    assert.equal(listAlertsQuerySchema.safeParse({ severity: 'advisory' }).success, false);

    const compDefaults = alertComplianceQuerySchema.parse({});
    assert.equal(compDefaults.page, 1);
    assert.equal(compDefaults.pageSize, 50);
    assert.equal(alertComplianceQuerySchema.safeParse({ pageSize: '101' }).success, false);
  });

  test('createNoticeSchema validates expiry ordering, defaults, and strict fields', () => {
    const start = '2026-12-28T10:00:00.000Z';
    const validEnd = '2027-01-05T10:00:00.000Z';
    const parsed = createNoticeSchema.parse({
      title: '  Mid-Semester Timetable  ',
      body: '  Updated exam hall seating plan attached.  ',
      startsAt: start,
      expiresAt: validEnd,
      requiresAcknowledgement: true,
    });
    assert.equal(parsed.priority, 'normal');
    assert.equal(parsed.isPinned, false);
    assert.equal(parsed.requiresAcknowledgement, true);
    assert.equal(parsed.targetDepartment, null);
    assert.equal(parsed.targetGraduationYear, null);
    assert.equal(parsed.targetRole, null);

    // expiresAt <= startsAt must fail.
    assert.equal(
      createNoticeSchema.safeParse({
        title: 'Invalid Window',
        body: 'Expires before start.',
        startsAt: start,
        expiresAt: start,
      }).success,
      false,
    );
    assert.equal(
      createNoticeSchema.safeParse({
        title: 'Invalid Window',
        body: 'Expires before start.',
        startsAt: start,
        expiresAt: '2026-12-27T10:00:00.000Z',
      }).success,
      false,
    );
    // Unknown field rejected by .strict()
    assert.equal(
      createNoticeSchema.safeParse({
        title: 'Injected',
        body: 'Should fail strict mode.',
        expiresAt: validEnd,
        authorId: 1,
      }).success,
      false,
    );
    // Invalid date string rejected
    assert.equal(
      createNoticeSchema.safeParse({
        title: 'Bad Date',
        body: 'Should fail ISO check.',
        expiresAt: 'not-a-date',
      }).success,
      false,
    );
  });

  test('updateNoticeSchema rejects empty patches and accepts partial updates including null clears', () => {
    assert.equal(updateNoticeSchema.safeParse({}).success, false);
    assert.equal(updateNoticeSchema.safeParse({ unknownField: true }).success, false);

    const patch = updateNoticeSchema.parse({
      isPinned: true,
      targetDepartment: '  ',
      targetGraduationYear: null,
      targetRole: 'faculty',
    });
    assert.equal(patch.isPinned, true);
    assert.equal(patch.targetDepartment, null);
    assert.equal(patch.targetGraduationYear, null);
    assert.equal(patch.targetRole, 'faculty');
  });

  test('listNoticesQuerySchema, listNotificationsQuerySchema, and archiveNotificationSchema validate cleanly', () => {
    const noticeQ = listNoticesQuerySchema.parse({ pinnedOnly: 'true', search: '  exam  ' });
    assert.equal(noticeQ.status, 'active');
    assert.equal(noticeQ.pinnedOnly, true);
    assert.equal(noticeQ.search, 'exam');
    assert.equal(listNoticesQuerySchema.safeParse({ status: 'deleted' }).success, false);

    const notifQ = listNotificationsQuerySchema.parse({ unreadOnly: 'true', type: 'emergency_alert' });
    assert.equal(notifQ.status, 'active');
    assert.equal(notifQ.unreadOnly, true);
    assert.equal(notifQ.type, 'emergency_alert');
    assert.equal(listNotificationsQuerySchema.safeParse({ type: 'unknown' }).success, false);

    assert.deepEqual(archiveNotificationSchema.parse({}), { archived: true });
    assert.deepEqual(archiveNotificationSchema.parse({ archived: false }), { archived: false });
    assert.equal(archiveNotificationSchema.safeParse({ archived: 'yes' }).success, false);
  });

  test('sanitizeNotificationLinkPath permits safe internal routes and rejects open-redirect vectors', () => {
    assert.equal(sanitizeNotificationLinkPath('/alerts'), '/alerts');
    assert.equal(sanitizeNotificationLinkPath('  /notices?id=12  '), '/notices?id=12');
    assert.equal(sanitizeNotificationLinkPath('//evil.example/phish'), null);
    assert.equal(sanitizeNotificationLinkPath('/\\evil.example'), null);
    assert.equal(sanitizeNotificationLinkPath('https://evil.example/alerts'), null);
    assert.equal(sanitizeNotificationLinkPath('javascript:alert(1)'), null);
    assert.equal(sanitizeNotificationLinkPath('/alerts\r\nSet-Cookie: a=b'), null);
    assert.equal(sanitizeNotificationLinkPath('/' + 'a'.repeat(255)), null);
    assert.equal(sanitizeNotificationLinkPath('   '), null);
    assert.equal(sanitizeNotificationLinkPath(null), null);
  });

  test('canPublishNotice enforces fail-closed faculty department scoping and role restrictions', () => {
    // Admin: campus-wide or specific department
    assert.deepEqual(canPublishNotice(ADMIN, null), {
      allowed: true,
      effectiveTargetDepartment: null,
    });
    assert.deepEqual(canPublishNotice(ADMIN, '  ECE  '), {
      allowed: true,
      effectiveTargetDepartment: 'ECE',
    });

    // Faculty with assigned department: null pins to own department, matching allowed, cross-dept blocked
    assert.deepEqual(canPublishNotice(FACULTY_CSE, null), {
      allowed: true,
      effectiveTargetDepartment: 'CSE',
    });
    assert.deepEqual(canPublishNotice(FACULTY_CSE, '  cse '), {
      allowed: true,
      effectiveTargetDepartment: 'CSE',
    });
    const crossDept = canPublishNotice(FACULTY_CSE, 'ECE');
    assert.equal(crossDept.allowed, false);
    if (!crossDept.allowed) {
      assert.equal(crossDept.code, 'DEPARTMENT_SCOPE_VIOLATION');
    }

    // Faculty without department: fail closed
    const noDept = canPublishNotice(FACULTY_NO_DEPT, null);
    assert.equal(noDept.allowed, false);
    if (!noDept.allowed) {
      assert.equal(noDept.code, 'DEPARTMENT_REQUIRED');
    }

    // Student & organizer: denied
    const studentRes = canPublishNotice(STUDENT_CSE_2026, 'CSE');
    assert.equal(studentRes.allowed, false);
    if (!studentRes.allowed) assert.equal(studentRes.code, 'INSUFFICIENT_ROLE');

    const orgRes = canPublishNotice(ORGANIZER_CSE, 'CSE');
    assert.equal(orgRes.allowed, false);
    if (!orgRes.allowed) assert.equal(orgRes.code, 'INSUFFICIENT_ROLE');

    // Sanity parity with canBroadcastEmergencyAlert
    assert.equal(canBroadcastEmergencyAlert(FACULTY_NO_DEPT, null).allowed, false);
  });

  test('canViewEmergencyAlert and canAcknowledgeEmergencyAlert enforce dept, graduation year, and role scoping', () => {
    const targetedAlert = {
      createdById: FACULTY_CSE.id,
      targetDepartment: 'CSE',
      targetGraduationYear: 2026,
      targetRole: 'student' as const,
    };

    // Matching student can view and acknowledge
    assert.equal(canViewEmergencyAlert(STUDENT_CSE_2026, targetedAlert), true);
    assert.equal(canAcknowledgeEmergencyAlert(STUDENT_CSE_2026, targetedAlert), true);

    // Admin and exact author always allowed
    assert.equal(canViewEmergencyAlert(ADMIN, targetedAlert), true);
    assert.equal(canViewEmergencyAlert(FACULTY_CSE, targetedAlert), true);

    // Wrong graduation year, wrong department, wrong role all denied
    assert.equal(canViewEmergencyAlert(STUDENT_CSE_2027, targetedAlert), false);
    assert.equal(canAcknowledgeEmergencyAlert(STUDENT_CSE_2027, targetedAlert), false);
    assert.equal(canViewEmergencyAlert(STUDENT_ECE_2026, targetedAlert), false);
    assert.equal(canViewEmergencyAlert(ORGANIZER_CSE, targetedAlert), false);
    assert.equal(canViewEmergencyAlert(FACULTY_ECE, targetedAlert), false);

    // Roster privacy and resolution authority
    assert.equal(canViewAlertAcknowledgementRoster(ADMIN, targetedAlert), true);
    assert.equal(canViewAlertAcknowledgementRoster(FACULTY_CSE, targetedAlert), true);
    assert.equal(canViewAlertAcknowledgementRoster(FACULTY_ECE, targetedAlert), false);
    assert.equal(canViewAlertAcknowledgementRoster(ORGANIZER_CSE, targetedAlert), false);
    assert.equal(canViewAlertAcknowledgementRoster(STUDENT_CSE_2026, targetedAlert), false);

    assert.equal(canResolveEmergencyAlert(ADMIN, targetedAlert), true);
    assert.equal(canResolveEmergencyAlert(FACULTY_CSE, targetedAlert), true);
    assert.equal(canResolveEmergencyAlert(FACULTY_ECE, targetedAlert), false);
    assert.equal(canResolveEmergencyAlert(ORGANIZER_CSE, targetedAlert), false);
    assert.equal(canResolveEmergencyAlert(STUDENT_CSE_2026, targetedAlert), false);
  });

  test('isNoticeVisibleToSubject blocks future-scheduled notices for targeted users while preserving author and admin access', () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const futureNotice = {
      authorId: FACULTY_CSE.id,
      targetDepartment: 'CSE',
      targetGraduationYear: 2026,
      targetRole: 'student' as const,
      startsAt: new Date('2026-12-29T00:00:00.000Z'),
    };
    const activeNotice = {
      ...futureNotice,
      startsAt: new Date('2026-12-28T10:00:00.000Z'),
    };

    // Future notice hidden from non-author/non-admin even if target matches
    assert.equal(isNoticeVisibleToSubject(STUDENT_CSE_2026, futureNotice, now), false);
    assert.equal(isNoticeVisibleToSubject(ORGANIZER_CSE, futureNotice, now), false);
    assert.equal(isNoticeVisibleToSubject(FACULTY_ECE, futureNotice, now), false);

    // Author and admin retain access to future-scheduled notices
    assert.equal(isNoticeVisibleToSubject(FACULTY_CSE, futureNotice, now), true);
    assert.equal(isNoticeVisibleToSubject(ADMIN, futureNotice, now), true);

    // Active notice respects targeting rules
    assert.equal(isNoticeVisibleToSubject(STUDENT_CSE_2026, activeNotice, now), true);
    assert.equal(isNoticeVisibleToSubject(STUDENT_CSE_2027, activeNotice, now), false);
    assert.equal(isNoticeVisibleToSubject(STUDENT_ECE_2026, activeNotice, now), false);
    assert.equal(isNoticeVisibleToSubject(ORGANIZER_CSE, activeNotice, now), false);
  });

  test('getDefinedChangedFields excludes undefined keys while preserving null, false, and 0', () => {
    const fields = getDefinedChangedFields({
      title: 'Updated Title',
      titleTe: null,
      isPinned: false,
      targetGraduationYear: 0,
      body: undefined,
      targetRole: undefined,
    });
    assert.deepEqual(fields, ['title', 'titleTe', 'isPinned', 'targetGraduationYear']);
  });

  test('calculateComplianceMetrics clamps acknowledged totals to eligible targets and handles zero targets', () => {
    const clamped = calculateComplianceMetrics(5, {
      safeCount: 4,
      needHelpCount: 3,
      acknowledgedCount: 1,
    });
    assert.equal(clamped.totalTargeted, 5);
    assert.equal(clamped.acknowledgedTotal, 5);
    assert.equal(clamped.pendingCount, 0);
    assert.equal(clamped.complianceRate, 100);

    const normal = calculateComplianceMetrics(10, {
      safeCount: 3,
      needHelpCount: 1,
      acknowledgedCount: 2,
    });
    assert.equal(normal.acknowledgedTotal, 6);
    assert.equal(normal.pendingCount, 4);
    assert.equal(normal.complianceRate, 60);

    const zero = calculateComplianceMetrics(0, {
      safeCount: 2,
      needHelpCount: 0,
      acknowledgedCount: 0,
    });
    assert.equal(zero.totalTargeted, 0);
    assert.equal(zero.acknowledgedTotal, 0);
    assert.equal(zero.pendingCount, 0);
    assert.equal(zero.complianceRate, 100);

    const negativeBounds = calculateComplianceMetrics(-3, {
      safeCount: -1,
      needHelpCount: -2,
      acknowledgedCount: -4,
    });
    assert.equal(negativeBounds.totalTargeted, 0);
    assert.equal(negativeBounds.acknowledgedTotal, 0);
    assert.equal(negativeBounds.safeCount, 0);
    assert.equal(negativeBounds.pendingCount, 0);
  });

  test('isPendingMigration0003Error matches only Phase 2B tables, columns, and enums', () => {
    assert.equal(
      isPendingMigration0003Error('42P01', new Error('relation "emergency_alerts" does not exist')),
      true,
    );
    assert.equal(
      isPendingMigration0003Error('42P01', { cause: new Error('relation "document_blobs" does not exist') }),
      true,
    );
    assert.equal(
      isPendingMigration0003Error('42P01', new Error('relation "users" does not exist')),
      false,
    );
    assert.equal(
      isPendingMigration0003Error('42P01', new Error('relation "typo_table" does not exist')),
      false,
    );

    assert.equal(
      isPendingMigration0003Error('42703', new Error('column "title_te" does not exist')),
      true,
    );
    assert.equal(
      isPendingMigration0003Error('42703', new Error('column registrations.updated_at does not exist')),
      true,
    );
    assert.equal(
      isPendingMigration0003Error('42703', new Error('column "updated_at" of relation "registrations" does not exist')),
      true,
    );
    assert.equal(
      isPendingMigration0003Error('42703', new Error('column "updated_at" of relation "users" does not exist')),
      false,
    );
    assert.equal(
      isPendingMigration0003Error('42703', new Error('column "typo_col" does not exist')),
      false,
    );

    assert.equal(
      isPendingMigration0003Error('42704', new Error('type "alert_severity" does not exist')),
      true,
    );
    assert.equal(
      isPendingMigration0003Error('42704', new Error('type "unknown_enum" does not exist')),
      false,
    );
    assert.equal(isPendingMigration0003Error(null, new Error('relation "emergency_alerts" does not exist')), false);
  });

  test('computeNextPollDelayMs applies bounded backoff and stops on unauthorized', () => {
    assert.equal(computeNextPollDelayMs('ok', 0), COMMUNICATIONS_POLL_INTERVAL_MS);
    assert.equal(computeNextPollDelayMs('unauthorized', 1), null);

    assert.equal(computeNextPollDelayMs('migration_pending', 1), COMMUNICATIONS_MIGRATION_BACKOFF_BASE_MS);
    assert.equal(computeNextPollDelayMs('migration_pending', 2), 120_000);
    assert.equal(computeNextPollDelayMs('migration_pending', 3), 240_000);
    assert.equal(computeNextPollDelayMs('migration_pending', 4), COMMUNICATIONS_MAX_BACKOFF_MS);
    assert.equal(computeNextPollDelayMs('migration_pending', 10), COMMUNICATIONS_MAX_BACKOFF_MS);

    assert.equal(computeNextPollDelayMs('transient_error', 1), 20_000);
    assert.equal(computeNextPollDelayMs('transient_error', 2), 40_000);
    assert.equal(computeNextPollDelayMs('transient_error', 3), 80_000);
    assert.equal(computeNextPollDelayMs('transient_error', 4), 160_000);
    assert.equal(computeNextPollDelayMs('transient_error', 5), COMMUNICATIONS_MAX_BACKOFF_MS);
  });

  test('alert and communication rate limiters emit domain-specific 429 messages', () => {
    resetRateLimiters();
    try {
      const invoke = (
        limiter: typeof alertBroadcastRateLimiter,
        userId: number,
      ): { status: number | null; message: string | null } => {
        let statusCode: number | null = null;
        let errorMessage: string | null = null;
        const req = {
          ip: '127.0.0.1',
          socket: { remoteAddress: '127.0.0.1' },
          body: {},
          auth: { user: { id: userId } },
        } as unknown as Parameters<typeof alertBroadcastRateLimiter>[0];
        const res = {
          setHeader() {
            return res;
          },
          status(code: number) {
            statusCode = code;
            return res;
          },
          json(body: { error?: { message?: string } }) {
            errorMessage = body?.error?.message ?? null;
            return res;
          },
        } as unknown as Parameters<typeof alertBroadcastRateLimiter>[1];
        limiter(req, res, () => {});
        return { status: statusCode, message: errorMessage };
      };

      for (let i = 0; i < 15; i += 1) {
        assert.equal(invoke(alertBroadcastRateLimiter, 101).status, null);
      }
      const alertBlocked = invoke(alertBroadcastRateLimiter, 101);
      assert.equal(alertBlocked.status, 429);
      assert.equal(alertBlocked.message, 'Too many emergency alert broadcasts. Please wait before trying again.');
      assert.equal(alertBlocked.message?.includes('authentication'), false);

      for (let i = 0; i < 40; i += 1) {
        assert.equal(invoke(communicationMutationRateLimiter, 102).status, null);
      }
      const commBlocked = invoke(communicationMutationRateLimiter, 102);
      assert.equal(commBlocked.status, 429);
      assert.equal(commBlocked.message, 'Too many communication requests. Please wait before trying again.');
      assert.equal(commBlocked.message?.includes('authentication'), false);

      for (let i = 0; i < 10; i += 1) {
        assert.equal(invoke(loginRateLimiter, 103).status, null);
      }
      const authBlocked = invoke(loginRateLimiter, 103);
      assert.equal(authBlocked.status, 429);
      assert.equal(authBlocked.message, 'Too many authentication attempts. Please try again later.');
    } finally {
      resetRateLimiters();
    }
  });

  test('unit suite never initializes global._postgresPool', () => {
    const globalState = globalThis as { _postgresPool?: unknown };
    assert.equal(globalState._postgresPool, undefined);
  });
});

const readiness = getIsolatedTestDbReadiness();

describe(
  'Phase 2B-2 — Communication routes & DB integration (isolated test DB + migration 0003 required)',
  { skip: !readiness.ready ? readiness.reason : false },
  () => {
    let server: Server;
    let baseUrl = '';
    let poolRef: typeof import('../src/db/index.ts')['pool'];

    before(async () => {
      const cfg = bindRuntimeEnvToIsolatedTestDb();
      const dbMod = await import('../src/db/index.ts');
      const { createApp } = await import('../server/app.ts');

      poolRef = dbMod.pool;
      await verifyConnectedTestDatabaseIdentity(poolRef, cfg);

      const app = createApp();
      await new Promise<void>((resolve) => {
        server = app.listen(0, '127.0.0.1', () => resolve());
      });
      const addr = server.address();
      if (!addr || typeof addr === 'string') {
        throw new Error('Failed to resolve ephemeral server address.');
      }
      baseUrl = `http://127.0.0.1:${addr.port}`;
    });

    after(async () => {
      await new Promise<void>((resolve, reject) => {
        server.close((err) => (err ? reject(err) : resolve()));
      });
      await poolRef.end();
    });

    test('unauthenticated requests to alerts, notices, and notifications return 401 with no-store headers', async () => {
      for (const route of ['/api/alerts', '/api/notices', '/api/notifications']) {
        const res = await fetch(`${baseUrl}${route}`);
        assert.equal(res.status, 401, `Expected 401 on ${route}`);
        assert.equal(res.headers.get('cache-control'), 'no-store');
        assert.equal(res.headers.get('pragma'), 'no-cache');
      }
    });
  },
);
