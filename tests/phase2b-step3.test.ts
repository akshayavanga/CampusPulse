import assert from 'node:assert/strict';
import { describe, test } from 'node:test';
import { validateRequest } from '../server/middleware/validateRequest.ts';
import {
  computeCapacityUtilizationPercent,
  evaluateAnnouncementReadEligibility,
  isAnnouncementVisibleToSubject,
} from '../server/services/communicationRules.ts';
import {
  canAccessDashboard,
  canManageAnnouncementOrNotice,
  canPublishAnnouncement,
  resolveFacultyDashboardDepartment,
  type PermissionSubject,
} from '../server/services/permissions.ts';
import {
  createAnnouncementSchema,
  facultyDashboardQuerySchema,
  listAnnouncementsQuerySchema,
  updateAnnouncementSchema,
} from '../server/validators/announcement.validators.ts';
import { idParamSchema } from '../server/validators/auth.validators.ts';
import { sanitizeNotificationLinkPath } from '../server/validators/communication.validators.ts';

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

describe('Phase 2B-3 — Announcements & role dashboards (unit)', () => {
  test('createAnnouncementSchema validates EN/TE bounds, normalizes category, and rejects unsupported/extra fields', () => {
    const parsed = createAnnouncementSchema.parse({
      title: '  Mid-Semester Lab Schedule  ',
      titleTe: '  మిడ్-సెమిస్టర్ ల్యాబ్ షెడ్యూల్  ',
      body: '  Updated lab timings for CSE third year.  ',
      bodyTe: '  సిఎస్ఈ మూడవ సంవత్సరం ల్యాబ్ సమయాలు.  ',
      category: '  Academics  ',
      targetDepartment: '  CSE  ',
      targetGraduationYear: 2026,
      isPinned: true,
    });

    assert.equal(parsed.title, 'Mid-Semester Lab Schedule');
    assert.equal(parsed.titleTe, 'మిడ్-సెమిస్టర్ ల్యాబ్ షెడ్యూల్');
    assert.equal(parsed.category, 'academics');
    assert.equal(parsed.targetDepartment, 'CSE');
    assert.equal(parsed.targetGraduationYear, 2026);
    assert.equal(parsed.isPinned, true);

    // Defaults and blank optional normalization
    const defaults = createAnnouncementSchema.parse({
      title: 'Library Extended Hours',
      body: 'Central library stays open until 10 PM.',
      titleTe: '   ',
      targetDepartment: '',
    });
    assert.equal(defaults.category, 'general');
    assert.equal(defaults.titleTe, null);
    assert.equal(defaults.targetDepartment, null);
    assert.equal(defaults.targetGraduationYear, null);
    assert.equal(defaults.isPinned, false);

    // Reject fields absent from the existing announcements schema rather than silently dropping them
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: 'Unsupported Role',
        body: 'Valid body content here.',
        targetRole: 'student',
      }).success,
      false,
    );
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: 'Unsupported Expiry',
        body: 'Valid body content here.',
        expiresAt: '2027-01-01T00:00:00.000Z',
      }).success,
      false,
    );
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: 'Injected Author',
        body: 'Valid body content here.',
        authorId: 99,
      }).success,
      false,
    );
    // Reject invalid bounds
    assert.equal(
      createAnnouncementSchema.safeParse({ title: 'Hi', body: 'Valid body content.' }).success,
      false,
    );
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: 'Valid Title',
        body: 'Valid body content.',
        targetGraduationYear: 1899,
      }).success,
      false,
    );
    assert.equal(
      createAnnouncementSchema.safeParse({
        title: 'Valid Title',
        body: 'Valid body content.',
        publishedAt: 'not-a-date',
      }).success,
      false,
    );
  });

  test('updateAnnouncementSchema rejects empty patches and accepts partial updates including null clears', () => {
    assert.equal(updateAnnouncementSchema.safeParse({}).success, false);
    assert.equal(updateAnnouncementSchema.safeParse({ unknown: true }).success, false);
    assert.equal(updateAnnouncementSchema.safeParse({ targetRole: 'admin' }).success, false);

    const patch = updateAnnouncementSchema.parse({
      category: '  Exam  ',
      targetDepartment: '  ',
      targetGraduationYear: null,
      isPinned: true,
    });
    assert.equal(patch.category, 'exam');
    assert.equal(patch.targetDepartment, null);
    assert.equal(patch.targetGraduationYear, null);
    assert.equal(patch.isPinned, true);
  });

  test('listAnnouncementsQuerySchema and facultyDashboardQuerySchema validate filters strictly', () => {
    const defaults = listAnnouncementsQuerySchema.parse({});
    assert.equal(defaults.status, 'active');
    assert.equal(defaults.pinnedOnly, false);
    assert.equal(defaults.unreadOnly, false);
    assert.equal(defaults.page, 1);
    assert.equal(defaults.pageSize, 20);

    const filtered = listAnnouncementsQuerySchema.parse({
      status: 'archived',
      category: '  Events ',
      pinnedOnly: 'true',
      unreadOnly: 'true',
      search: '  hackathon  ',
      page: '2',
      pageSize: '50',
    });
    assert.equal(filtered.status, 'archived');
    assert.equal(filtered.category, 'events');
    assert.equal(filtered.pinnedOnly, true);
    assert.equal(filtered.unreadOnly, true);
    assert.equal(filtered.search, 'hackathon');
    assert.equal(filtered.page, 2);
    assert.equal(filtered.pageSize, 50);

    assert.equal(listAnnouncementsQuerySchema.safeParse({ status: 'deleted' }).success, false);
    assert.equal(listAnnouncementsQuerySchema.safeParse({ pageSize: '51' }).success, false);
    assert.equal(listAnnouncementsQuerySchema.safeParse({ extra: '1' }).success, false);

    assert.deepEqual(facultyDashboardQuerySchema.parse({ department: '  CSE  ' }), {
      department: 'CSE',
    });
    assert.deepEqual(facultyDashboardQuerySchema.parse({ department: '   ' }), {
      department: undefined,
    });
    assert.equal(facultyDashboardQuerySchema.safeParse({ other: 'x' }).success, false);
  });

  test('canPublishAnnouncement and canManageAnnouncementOrNotice enforce role and fail-closed faculty department scoping', () => {
    // Admin: campus-wide or specific department
    assert.deepEqual(canPublishAnnouncement(ADMIN, null), {
      allowed: true,
      effectiveTargetDepartment: null,
    });
    assert.deepEqual(canPublishAnnouncement(ADMIN, '  ECE  '), {
      allowed: true,
      effectiveTargetDepartment: 'ECE',
    });

    // Faculty with assigned department: null pins to own department, matching allowed, cross-dept blocked
    assert.deepEqual(canPublishAnnouncement(FACULTY_CSE, null), {
      allowed: true,
      effectiveTargetDepartment: 'CSE',
    });
    assert.deepEqual(canPublishAnnouncement(FACULTY_CSE, '  cse '), {
      allowed: true,
      effectiveTargetDepartment: 'CSE',
    });
    const crossDept = canPublishAnnouncement(FACULTY_CSE, 'ECE');
    assert.equal(crossDept.allowed, false);
    if (!crossDept.allowed) {
      assert.equal(crossDept.code, 'DEPARTMENT_SCOPE_VIOLATION');
    }

    // Faculty without department: fail closed
    const noDept = canPublishAnnouncement(FACULTY_NO_DEPT, null);
    assert.equal(noDept.allowed, false);
    if (!noDept.allowed) {
      assert.equal(noDept.code, 'DEPARTMENT_REQUIRED');
    }

    // Organizer and student cannot publish announcements
    const orgRes = canPublishAnnouncement(ORGANIZER_CSE, 'CSE');
    assert.equal(orgRes.allowed, false);
    if (!orgRes.allowed) assert.equal(orgRes.code, 'INSUFFICIENT_ROLE');

    const studentRes = canPublishAnnouncement(STUDENT_CSE_2026, 'CSE');
    assert.equal(studentRes.allowed, false);
    if (!studentRes.allowed) assert.equal(studentRes.code, 'INSUFFICIENT_ROLE');

    // Management ownership checks
    assert.equal(canManageAnnouncementOrNotice(ADMIN, FACULTY_CSE.id), true);
    assert.equal(canManageAnnouncementOrNotice(FACULTY_CSE, FACULTY_CSE.id), true);
    assert.equal(canManageAnnouncementOrNotice(FACULTY_ECE, FACULTY_CSE.id), false);
    assert.equal(canManageAnnouncementOrNotice(ORGANIZER_CSE, ORGANIZER_CSE.id), false);
    assert.equal(canManageAnnouncementOrNotice(STUDENT_CSE_2026, STUDENT_CSE_2026.id), false);
  });

  test('isAnnouncementVisibleToSubject blocks future-scheduled and out-of-scope announcements while preserving author/admin access', () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const futureDeptAnnouncement = {
      authorId: FACULTY_CSE.id,
      targetDepartment: 'CSE',
      targetGraduationYear: 2026,
      publishedAt: new Date('2026-12-29T00:00:00.000Z'),
    };
    const activeDeptAnnouncement = {
      ...futureDeptAnnouncement,
      publishedAt: new Date('2026-12-28T08:00:00.000Z'),
    };
    const campusWideAnnouncement = {
      authorId: ADMIN.id,
      targetDepartment: null,
      targetGraduationYear: null,
      publishedAt: new Date('2026-12-28T08:00:00.000Z'),
    };

    // Future announcement hidden from targeted users, visible to author and admin
    assert.equal(isAnnouncementVisibleToSubject(STUDENT_CSE_2026, futureDeptAnnouncement, now), false);
    assert.equal(isAnnouncementVisibleToSubject(ORGANIZER_CSE, futureDeptAnnouncement, now), false);
    assert.equal(isAnnouncementVisibleToSubject(FACULTY_ECE, futureDeptAnnouncement, now), false);
    assert.equal(isAnnouncementVisibleToSubject(FACULTY_CSE, futureDeptAnnouncement, now), true);
    assert.equal(isAnnouncementVisibleToSubject(ADMIN, futureDeptAnnouncement, now), true);

    // Active targeted announcement enforces dept + graduation year
    assert.equal(isAnnouncementVisibleToSubject(STUDENT_CSE_2026, activeDeptAnnouncement, now), true);
    assert.equal(isAnnouncementVisibleToSubject(ORGANIZER_CSE, activeDeptAnnouncement, now), true);
    assert.equal(isAnnouncementVisibleToSubject(STUDENT_CSE_2027, activeDeptAnnouncement, now), false);
    assert.equal(isAnnouncementVisibleToSubject(STUDENT_ECE_2026, activeDeptAnnouncement, now), false);
    assert.equal(isAnnouncementVisibleToSubject(FACULTY_ECE, activeDeptAnnouncement, now), false);
    assert.equal(isAnnouncementVisibleToSubject(ADMIN, activeDeptAnnouncement, now), true);

    // Campus-wide published announcement visible to all 4 roles
    for (const user of [STUDENT_CSE_2026, ORGANIZER_CSE, FACULTY_ECE, FACULTY_NO_DEPT, ADMIN]) {
      assert.equal(isAnnouncementVisibleToSubject(user, campusWideAnnouncement, now), true);
    }
  });

  test('evaluateAnnouncementReadEligibility enforces scope, archive, and future-publication rules', () => {
    const now = new Date('2026-12-28T12:00:00.000Z');
    const base = {
      authorId: FACULTY_CSE.id,
      targetDepartment: 'CSE',
      targetGraduationYear: 2026,
      publishedAt: new Date('2026-12-28T08:00:00.000Z'),
      archivedAt: null as Date | null,
    };

    assert.deepEqual(evaluateAnnouncementReadEligibility(STUDENT_CSE_2026, base, now), {
      allowed: true,
    });
    assert.deepEqual(evaluateAnnouncementReadEligibility(ORGANIZER_CSE, base, now), {
      allowed: true,
    });

    // Out-of-scope returns 404 to prevent IDOR enumeration
    const wrongDept = evaluateAnnouncementReadEligibility(STUDENT_ECE_2026, base, now);
    assert.equal(wrongDept.allowed, false);
    if (!wrongDept.allowed) {
      assert.equal(wrongDept.statusCode, 404);
      assert.equal(wrongDept.code, 'ANNOUNCEMENT_NOT_FOUND');
    }

    // Archived returns 409
    const archived = evaluateAnnouncementReadEligibility(
      STUDENT_CSE_2026,
      { ...base, archivedAt: new Date('2026-12-28T10:00:00.000Z') },
      now,
    );
    assert.equal(archived.allowed, false);
    if (!archived.allowed) {
      assert.equal(archived.statusCode, 409);
      assert.equal(archived.code, 'ANNOUNCEMENT_ARCHIVED');
    }

    // Author/admin cannot mark future-scheduled announcements as read before publication
    const future = { ...base, publishedAt: new Date('2026-12-29T00:00:00.000Z') };
    const earlyAuthor = evaluateAnnouncementReadEligibility(FACULTY_CSE, future, now);
    assert.equal(earlyAuthor.allowed, false);
    if (!earlyAuthor.allowed) {
      assert.equal(earlyAuthor.statusCode, 409);
      assert.equal(earlyAuthor.code, 'ANNOUNCEMENT_NOT_PUBLISHED');
    }
    const earlyStudent = evaluateAnnouncementReadEligibility(STUDENT_CSE_2026, future, now);
    assert.equal(earlyStudent.allowed, false);
    if (!earlyStudent.allowed) {
      assert.equal(earlyStudent.statusCode, 404);
    }
  });

  test('canAccessDashboard preserves distinct role boundaries for student, organizer, faculty, and admin', () => {
    // Student
    assert.equal(canAccessDashboard('student', 'student'), true);
    assert.equal(canAccessDashboard('student', 'organizer'), false);
    assert.equal(canAccessDashboard('student', 'faculty'), false);
    assert.equal(canAccessDashboard('student', 'admin'), false);

    // Organizer: distinct access to organizer dashboard + legacy student dashboard home
    assert.equal(canAccessDashboard('organizer', 'student'), true);
    assert.equal(canAccessDashboard('organizer', 'organizer'), true);
    assert.equal(canAccessDashboard('organizer', 'faculty'), false);
    assert.equal(canAccessDashboard('organizer', 'admin'), false);

    // Faculty
    assert.equal(canAccessDashboard('faculty', 'student'), false);
    assert.equal(canAccessDashboard('faculty', 'organizer'), false);
    assert.equal(canAccessDashboard('faculty', 'faculty'), true);
    assert.equal(canAccessDashboard('faculty', 'admin'), false);

    // Admin
    assert.equal(canAccessDashboard('admin', 'student'), true);
    assert.equal(canAccessDashboard('admin', 'organizer'), true);
    assert.equal(canAccessDashboard('admin', 'faculty'), true);
    assert.equal(canAccessDashboard('admin', 'admin'), true);
  });

  test('resolveFacultyDashboardDepartment locks faculty to own department and allows admin scoping', () => {
    assert.deepEqual(resolveFacultyDashboardDepartment(FACULTY_CSE, undefined), {
      allowed: true,
      effectiveDepartment: 'CSE',
      departmentAssigned: true,
    });
    assert.deepEqual(resolveFacultyDashboardDepartment(FACULTY_CSE, '  cse '), {
      allowed: true,
      effectiveDepartment: 'CSE',
      departmentAssigned: true,
    });

    const crossDept = resolveFacultyDashboardDepartment(FACULTY_CSE, 'ECE');
    assert.equal(crossDept.allowed, false);
    if (!crossDept.allowed) assert.equal(crossDept.code, 'DEPARTMENT_SCOPE_VIOLATION');

    const noDeptRequested = resolveFacultyDashboardDepartment(FACULTY_NO_DEPT, 'CSE');
    assert.equal(noDeptRequested.allowed, false);
    if (!noDeptRequested.allowed) assert.equal(noDeptRequested.code, 'DEPARTMENT_SCOPE_VIOLATION');

    assert.deepEqual(resolveFacultyDashboardDepartment(FACULTY_NO_DEPT, undefined), {
      allowed: true,
      effectiveDepartment: null,
      departmentAssigned: false,
    });

    // Admin may view campus-wide or filter by department
    assert.deepEqual(resolveFacultyDashboardDepartment(ADMIN, undefined), {
      allowed: true,
      effectiveDepartment: null,
      departmentAssigned: false,
    });
    assert.deepEqual(resolveFacultyDashboardDepartment(ADMIN, '  ECE '), {
      allowed: true,
      effectiveDepartment: 'ECE',
      departmentAssigned: true,
    });

    // Student and organizer denied
    assert.equal(resolveFacultyDashboardDepartment(STUDENT_CSE_2026, undefined).allowed, false);
    assert.equal(resolveFacultyDashboardDepartment(ORGANIZER_CSE, undefined).allowed, false);
  });

  test('validateRequest rejects invalid announcement IDs and bodies with 400 and preserves safe notification link paths', () => {
    const invokeMiddleware = (
      middleware: ReturnType<typeof validateRequest>,
      input: { params?: Record<string, unknown>; body?: unknown; query?: Record<string, unknown> },
    ) => {
      let statusCode: number | null = null;
      let payload: unknown = null;
      let nextCalled = false;
      const req = {
        params: input.params ?? {},
        body: input.body ?? {},
        query: input.query ?? {},
      } as unknown as Parameters<typeof middleware>[0];
      const res = {
        locals: {},
        status(code: number) {
          statusCode = code;
          return res;
        },
        json(body: unknown) {
          payload = body;
          return res;
        },
      } as unknown as Parameters<typeof middleware>[1];
      middleware(req, res, () => {
        nextCalled = true;
      });
      return { statusCode, payload, nextCalled };
    };

    const badId = invokeMiddleware(validateRequest({ params: idParamSchema }), {
      params: { id: 'not-a-number' },
    });
    assert.equal(badId.nextCalled, false);
    assert.equal(badId.statusCode, 400);

    const zeroId = invokeMiddleware(validateRequest({ params: idParamSchema }), {
      params: { id: '0' },
    });
    assert.equal(zeroId.nextCalled, false);
    assert.equal(zeroId.statusCode, 400);

    const badBody = invokeMiddleware(validateRequest({ body: createAnnouncementSchema }), {
      body: { title: 'Valid Title', body: 'Valid body text.', targetRole: 'admin' },
    });
    assert.equal(badBody.nextCalled, false);
    assert.equal(badBody.statusCode, 400);

    const goodBody = invokeMiddleware(validateRequest({ body: createAnnouncementSchema }), {
      body: { title: 'Valid Title', body: 'Valid body text.' },
    });
    assert.equal(goodBody.nextCalled, true);
    assert.equal(goodBody.statusCode, null);

    // Notification links generated for announcements pass sanitizer while malicious ones are blocked
    assert.equal(sanitizeNotificationLinkPath('/announcements?id=42'), '/announcements?id=42');
    assert.equal(sanitizeNotificationLinkPath('//evil.example/announcements'), null);
    assert.equal(sanitizeNotificationLinkPath('javascript:alert(1)'), null);
  });

  test('computeCapacityUtilizationPercent avoids misleading or fabricated ratios', () => {
    assert.equal(computeCapacityUtilizationPercent(30, 100, false), 30);
    assert.equal(computeCapacityUtilizationPercent(120, 100, false), 100);
    assert.equal(computeCapacityUtilizationPercent(10, 0, false), null);
    assert.equal(computeCapacityUtilizationPercent(10, 100, true), null);
    assert.equal(computeCapacityUtilizationPercent(-5, 100, false), 0);
  });

  test('unit suite never initializes global._postgresPool', () => {
    const globalState = globalThis as { _postgresPool?: unknown };
    assert.equal(globalState._postgresPool, undefined);
  });
});
