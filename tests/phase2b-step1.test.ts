import test from 'node:test';
import assert from 'node:assert/strict';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  ALL_ROLES,
  canAcknowledgeEmergencyAlert,
  canBroadcastEmergencyAlert,
  canCreateCommunity,
  canCreateEvent,
  canDeleteDocument,
  canDownloadDocument,
  canManageAnnouncementOrNotice,
  canManageCommunity,
  canManageEventAndAttendance,
  canManageProjectTeam,
  canPublishAnnouncementOrNotice,
  canResolveEmergencyAlert,
  canReviewTeamApplications,
  canUploadDocument,
  canViewAlertAcknowledgementRoster,
  canViewEmergencyAlert,
  getDefaultDashboardPathForRole,
  matchesTargetScope,
  normalizeDepartment,
  type PermissionSubject,
} from '../server/services/permissions.ts';
import { LanguageToggle } from '../src/components/layout/LanguageToggle.tsx';
import { I18nProvider } from '../src/i18n/I18nContext.tsx';
import { en } from '../src/i18n/en.ts';
import { te } from '../src/i18n/te.ts';
import { isValidLocale, localizedField } from '../src/i18n/types.ts';

function collectKeys(obj: Record<string, unknown>, prefix = ''): string[] {
  const keys: string[] = [];
  for (const [k, v] of Object.entries(obj)) {
    const path = prefix ? `${prefix}.${k}` : k;
    if (v && typeof v === 'object' && !Array.isArray(v)) {
      keys.push(...collectKeys(v as Record<string, unknown>, path));
    } else {
      keys.push(path);
    }
  }
  return keys.sort();
}

const admin: PermissionSubject = { id: 1, role: 'admin', department: null, graduationYear: null };
const facultyCse: PermissionSubject = { id: 2, role: 'faculty', department: '  Computer   Science ', graduationYear: null };
const facultyEce: PermissionSubject = { id: 3, role: 'faculty', department: 'ECE', graduationYear: null };
const facultyNoDept: PermissionSubject = { id: 4, role: 'faculty', department: null, graduationYear: null };
const organizerCse: PermissionSubject = { id: 5, role: 'organizer', department: 'Computer Science', graduationYear: 2026 };
const studentCse: PermissionSubject = { id: 6, role: 'student', department: 'computer science', graduationYear: 2026 };
const studentEce: PermissionSubject = { id: 7, role: 'student', department: 'ECE', graduationYear: 2027 };

test('i18n dictionaries have identical keys and non-empty strings', () => {
  const enKeys = collectKeys(en as unknown as Record<string, unknown>);
  const teKeys = collectKeys(te as unknown as Record<string, unknown>);
  assert.deepEqual(teKeys, enKeys);

  for (const key of enKeys) {
    const parts = key.split('.');
    const enVal = parts.reduce<unknown>((acc, p) => (acc as Record<string, unknown>)[p], en);
    const teVal = parts.reduce<unknown>((acc, p) => (acc as Record<string, unknown>)[p], te);
    assert.equal(typeof enVal, 'string');
    assert.equal(typeof teVal, 'string');
    assert.ok((enVal as string).trim().length > 0, `Empty EN value for ${key}`);
    assert.ok((teVal as string).trim().length > 0, `Empty TE value for ${key}`);
  }
});

test('localizedField falls back to English and validates locales strictly', () => {
  assert.equal(isValidLocale('en'), true);
  assert.equal(isValidLocale('te'), true);
  assert.equal(isValidLocale('fr'), false);
  assert.equal(isValidLocale(null), false);

  assert.equal(localizedField('en', 'Hello', 'నమస్కారం'), 'Hello');
  assert.equal(localizedField('te', 'Hello', 'నమస్కారం'), 'నమస్కారం');
  assert.equal(localizedField('te', 'Hello', null), 'Hello');
  assert.equal(localizedField('te', 'Hello', '   '), 'Hello');
});

test('normalizeDepartment collapses case and whitespace', () => {
  assert.equal(normalizeDepartment('  Computer   Science '), 'computer science');
  assert.equal(normalizeDepartment('   '), null);
  assert.equal(normalizeDepartment(null), null);
});

test('ALL_ROLES preserves student, organizer, faculty, and admin explicitly', () => {
  assert.deepEqual(ALL_ROLES, ['student', 'organizer', 'faculty', 'admin']);
  assert.equal(getDefaultDashboardPathForRole('admin'), '/dashboard/admin');
  assert.equal(getDefaultDashboardPathForRole('faculty'), '/dashboard/faculty');
  assert.equal(getDefaultDashboardPathForRole('organizer'), '/dashboard/student');
  assert.equal(getDefaultDashboardPathForRole('student'), '/dashboard/student');
});

test('emergency alert broadcast policy fails closed for faculty without department', () => {
  assert.deepEqual(canBroadcastEmergencyAlert(admin, null), {
    allowed: true,
    effectiveTargetDepartment: null,
  });
  assert.deepEqual(canBroadcastEmergencyAlert(admin, ' ECE '), {
    allowed: true,
    effectiveTargetDepartment: 'ECE',
  });

  const noDeptRes = canBroadcastEmergencyAlert(facultyNoDept, null);
  assert.equal(noDeptRes.allowed, false);
  if (!noDeptRes.allowed) assert.equal(noDeptRes.code, 'DEPARTMENT_REQUIRED');

  const crossDeptRes = canBroadcastEmergencyAlert(facultyCse, 'ECE');
  assert.equal(crossDeptRes.allowed, false);
  if (!crossDeptRes.allowed) assert.equal(crossDeptRes.code, 'DEPARTMENT_SCOPE_VIOLATION');

  const facultyNullTarget = canBroadcastEmergencyAlert(facultyCse, null);
  assert.equal(facultyNullTarget.allowed, true);
  if (facultyNullTarget.allowed) {
    assert.equal(facultyNullTarget.effectiveTargetDepartment, 'Computer   Science');
  }

  for (const subject of [organizerCse, studentCse]) {
    const res = canBroadcastEmergencyAlert(subject, 'Computer Science');
    assert.equal(res.allowed, false);
    if (!res.allowed) assert.equal(res.code, 'INSUFFICIENT_ROLE');
  }
});

test('emergency alert view, acknowledge, resolve, and roster policies', () => {
  const cseAlert = { createdById: facultyCse.id, targetDepartment: 'Computer Science' };
  const campusAlert = { createdById: admin.id, targetDepartment: null };

  assert.equal(canViewEmergencyAlert(studentCse, cseAlert), true);
  assert.equal(canAcknowledgeEmergencyAlert(studentCse, cseAlert), true);
  assert.equal(canViewEmergencyAlert(organizerCse, cseAlert), true);
  assert.equal(canViewEmergencyAlert(studentEce, cseAlert), false);
  assert.equal(canAcknowledgeEmergencyAlert(studentEce, cseAlert), false);
  assert.equal(canViewEmergencyAlert(studentEce, campusAlert), true);
  assert.equal(canViewEmergencyAlert(admin, cseAlert), true);

  assert.equal(canResolveEmergencyAlert(admin, cseAlert), true);
  assert.equal(canResolveEmergencyAlert(facultyCse, cseAlert), true);
  assert.equal(canResolveEmergencyAlert(facultyEce, cseAlert), false);
  assert.equal(canResolveEmergencyAlert(organizerCse, cseAlert), false);
  assert.equal(canResolveEmergencyAlert(studentCse, cseAlert), false);

  assert.equal(canViewAlertAcknowledgementRoster(admin, cseAlert), true);
  assert.equal(canViewAlertAcknowledgementRoster(facultyCse, cseAlert), true);
  assert.equal(canViewAlertAcknowledgementRoster(facultyEce, cseAlert), false);
  assert.equal(canViewAlertAcknowledgementRoster(organizerCse, cseAlert), false);
  assert.equal(canViewAlertAcknowledgementRoster(studentCse, cseAlert), false);
});

test('announcements, notices, communities, events, teams, and documents preserve organizer role', () => {
  assert.equal(canPublishAnnouncementOrNotice(admin), true);
  assert.equal(canPublishAnnouncementOrNotice(facultyCse), true);
  assert.equal(canPublishAnnouncementOrNotice(organizerCse), false);
  assert.equal(canPublishAnnouncementOrNotice(studentCse), false);
  assert.equal(canManageAnnouncementOrNotice(facultyCse, facultyCse.id), true);
  assert.equal(canManageAnnouncementOrNotice(facultyEce, facultyCse.id), false);

  assert.equal(canCreateCommunity(admin), true);
  assert.equal(canCreateCommunity(facultyCse), true);
  assert.equal(canCreateCommunity(organizerCse), true);
  assert.equal(canCreateCommunity(studentCse), false);

  const club = { createdById: organizerCse.id, facultyAdvisorId: facultyCse.id, membershipRole: null };
  assert.equal(canManageCommunity(organizerCse, club), true);
  assert.equal(canManageCommunity(facultyCse, club), true);
  assert.equal(canManageCommunity(studentCse, club), false);
  assert.equal(canCreateEvent(organizerCse, club), true);
  assert.equal(canCreateEvent(studentCse, club), false);

  const team = { ownerId: studentCse.id, facultyMentorId: facultyCse.id };
  assert.equal(canReviewTeamApplications(studentCse, team), true);
  assert.equal(canReviewTeamApplications(facultyCse, team), true);
  assert.equal(canReviewTeamApplications(admin, team), true);
  assert.equal(canReviewTeamApplications(studentEce, team), false);

  assert.equal(canUploadDocument(organizerCse, true), true);
  assert.equal(canUploadDocument(organizerCse, false), false);
  assert.equal(canUploadDocument(studentCse, true), false);

  assert.equal(
    matchesTargetScope(studentCse, { targetDepartment: 'Computer Science', targetGraduationYear: 2026 }),
    true,
  );
  assert.equal(
    matchesTargetScope(studentCse, { targetDepartment: 'Computer Science', targetGraduationYear: 2027 }),
    false,
  );

  assert.equal(
    canDownloadDocument(facultyCse, { uploadedById: admin.id, targetRole: 'admin' }),
    false,
  );
  assert.equal(
    canDownloadDocument(admin, { uploadedById: admin.id, targetRole: 'admin' }),
    true,
  );
  assert.equal(
    canDownloadDocument(facultyCse, { uploadedById: admin.id, targetDepartment: 'ECE' }),
    false,
  );
});

test('canCreateEvent restricts non-member faculty, organizers, and students', () => {
  const club = { createdById: organizerCse.id, facultyAdvisorId: facultyCse.id, membershipRole: null };

  assert.equal(canCreateEvent(admin, club), true);
  assert.equal(canCreateEvent(facultyCse, club), true);
  assert.equal(canCreateEvent(organizerCse, club), true);

  // Unrelated faculty, organizers, and students cannot create events in unrelated communities.
  assert.equal(canCreateEvent(facultyEce, club), false);
  assert.equal(canCreateEvent(facultyNoDept, club), false);
  assert.equal(canCreateEvent(studentCse, club), false);

  const memberOnlyFaculty = { ...club, facultyAdvisorId: null, membershipRole: 'member' as const };
  assert.equal(canCreateEvent(facultyEce, memberOnlyFaculty), false);
  assert.equal(canCreateEvent(facultyEce, { ...club, facultyAdvisorId: null, membershipRole: 'moderator' as const }), true);
  assert.equal(canCreateEvent(facultyEce, { ...club, facultyAdvisorId: null, createdById: facultyEce.id }), true);

  const unrelatedOrganizer = { createdById: facultyCse.id, facultyAdvisorId: null, membershipRole: null };
  assert.equal(canCreateEvent(organizerCse, unrelatedOrganizer), false);
  assert.equal(canCreateEvent(organizerCse, { ...unrelatedOrganizer, membershipRole: 'member' as const }), false);
  assert.equal(canCreateEvent(organizerCse, { ...unrelatedOrganizer, membershipRole: 'moderator' as const }), true);
  assert.equal(canCreateEvent(studentCse, { ...unrelatedOrganizer, membershipRole: 'member' as const }), false);
  assert.equal(canCreateEvent(studentCse, { ...unrelatedOrganizer, membershipRole: 'lead' as const }), true);
});

test('canManageEventAndAttendance, canManageProjectTeam, and canDeleteDocument enforce ownership', () => {
  const club = { createdById: organizerCse.id, facultyAdvisorId: facultyCse.id, membershipRole: null };
  assert.equal(canManageEventAndAttendance(admin, organizerCse.id, club), true);
  assert.equal(canManageEventAndAttendance(organizerCse, organizerCse.id, club), true);
  assert.equal(canManageEventAndAttendance(facultyCse, organizerCse.id, club), true);
  assert.equal(canManageEventAndAttendance(studentCse, studentCse.id, club), true);
  assert.equal(canManageEventAndAttendance(facultyEce, organizerCse.id, club), false);
  assert.equal(canManageEventAndAttendance(studentEce, organizerCse.id, club), false);
  assert.equal(canManageEventAndAttendance(studentCse, organizerCse.id, { ...club, membershipRole: 'lead' as const }), true);

  const team = { ownerId: studentCse.id, facultyMentorId: facultyCse.id };
  assert.equal(canManageProjectTeam(admin, team), true);
  assert.equal(canManageProjectTeam(studentCse, team), true);
  assert.equal(canManageProjectTeam(facultyCse, team), true);
  assert.equal(canManageProjectTeam(facultyEce, team), false);
  assert.equal(canManageProjectTeam(organizerCse, team), false);
  assert.equal(canManageProjectTeam(studentEce, team), false);

  assert.equal(canDeleteDocument(admin, facultyCse.id), true);
  assert.equal(canDeleteDocument(facultyCse, facultyCse.id), true);
  assert.equal(canDeleteDocument(facultyEce, facultyCse.id), false);
  assert.equal(canDeleteDocument(organizerCse, facultyCse.id), false);
  assert.equal(canDeleteDocument(studentCse, facultyCse.id), false);
});

test('document target_role and faculty department/community scoping fail closed', () => {
  // Admin-only document blocked for faculty, organizer, and student (even if community member).
  const adminOnlyClubDoc = {
    uploadedById: admin.id,
    targetRole: 'admin' as const,
    communityId: 42,
    isCommunityMember: true,
    isFacultyAdvisor: true,
  };
  assert.equal(canDownloadDocument(admin, adminOnlyClubDoc), true);
  assert.equal(canDownloadDocument(facultyCse, adminOnlyClubDoc), false);
  assert.equal(canDownloadDocument(organizerCse, adminOnlyClubDoc), false);
  assert.equal(canDownloadDocument(studentCse, adminOnlyClubDoc), false);

  // Role-targeted general documents enforce exact role for all non-admins.
  const facultyOnlyDoc = { uploadedById: admin.id, targetRole: 'faculty' as const, targetDepartment: 'Computer Science' };
  assert.equal(canDownloadDocument(facultyCse, facultyOnlyDoc), true);
  assert.equal(canDownloadDocument(facultyEce, facultyOnlyDoc), false);
  assert.equal(canDownloadDocument(facultyNoDept, facultyOnlyDoc), false);
  assert.equal(canDownloadDocument(studentCse, facultyOnlyDoc), false);
  assert.equal(canDownloadDocument(organizerCse, facultyOnlyDoc), false);

  const studentOnlyDoc = { uploadedById: admin.id, targetRole: 'student' as const };
  assert.equal(canDownloadDocument(studentCse, studentOnlyDoc), true);
  assert.equal(canDownloadDocument(facultyCse, studentOnlyDoc), false);
  assert.equal(canDownloadDocument(organizerCse, studentOnlyDoc), false);

  // General campus-wide and same-department documents work for faculty; cross-dept and null-dept fail closed.
  assert.equal(canDownloadDocument(facultyCse, { uploadedById: admin.id }), true);
  assert.equal(canDownloadDocument(facultyCse, { uploadedById: admin.id, targetDepartment: 'Computer Science' }), true);
  assert.equal(canDownloadDocument(facultyNoDept, { uploadedById: admin.id, targetDepartment: 'Computer Science' }), false);
  assert.equal(canDownloadDocument(facultyCse, { uploadedById: facultyEce.id, targetDepartment: 'ECE' }), false);
  assert.equal(canDownloadDocument(facultyEce, { uploadedById: facultyEce.id, targetDepartment: 'Computer Science' }), true);

  // Community-scoped documents require membership or faculty advisor status.
  const clubDoc = { uploadedById: organizerCse.id, communityId: 10, isCommunityMember: false, isFacultyAdvisor: false };
  assert.equal(canDownloadDocument(facultyEce, clubDoc), false);
  assert.equal(canDownloadDocument(studentCse, clubDoc), false);
  assert.equal(canDownloadDocument(facultyCse, { ...clubDoc, isFacultyAdvisor: true }), true);
  assert.equal(canDownloadDocument(studentCse, { ...clubDoc, isCommunityMember: true }), true);
});

test('admin-only document restriction cannot be bypassed by uploader status or role demotion', () => {
  // Faculty, organizer, and student uploaders are denied their own admin-only documents.
  assert.equal(
    canDownloadDocument(facultyCse, { uploadedById: facultyCse.id, targetRole: 'admin' }),
    false,
  );
  assert.equal(
    canDownloadDocument(organizerCse, { uploadedById: organizerCse.id, targetRole: 'admin' }),
    false,
  );
  assert.equal(
    canDownloadDocument(studentCse, { uploadedById: studentCse.id, targetRole: 'admin' }),
    false,
  );

  // Demoted former admin (same user ID, now non-admin role) loses access to admin-only doc they uploaded.
  const formerAdminDoc = { uploadedById: 99, targetRole: 'admin' as const };
  const activeAdmin: PermissionSubject = { id: 99, role: 'admin', department: null, graduationYear: null };
  const demotedFaculty: PermissionSubject = { id: 99, role: 'faculty', department: 'Computer Science', graduationYear: null };
  const demotedOrganizer: PermissionSubject = { id: 99, role: 'organizer', department: 'Computer Science', graduationYear: 2026 };
  const demotedStudent: PermissionSubject = { id: 99, role: 'student', department: 'Computer Science', graduationYear: 2026 };
  assert.equal(canDownloadDocument(activeAdmin, formerAdminDoc), true);
  assert.equal(canDownloadDocument(demotedFaculty, formerAdminDoc), false);
  assert.equal(canDownloadDocument(demotedOrganizer, formerAdminDoc), false);
  assert.equal(canDownloadDocument(demotedStudent, formerAdminDoc), false);

  // Admin can download admin-only documents regardless of uploader.
  assert.equal(
    canDownloadDocument(admin, { uploadedById: facultyCse.id, targetRole: 'admin' }),
    true,
  );

  // Non-admin uploader retains access to non-admin documents they uploaded (e.g., student-targeted syllabus).
  assert.equal(
    canDownloadDocument(facultyCse, { uploadedById: facultyCse.id, targetRole: 'student' }),
    true,
  );
});

test('LanguageToggle renders accessible EN and Telugu controls with a single label', () => {
  const html = renderToStaticMarkup(createElement(I18nProvider, null, createElement(LanguageToggle)));
  const labelOccurrences = html.split(en.language.label).length - 1;
  assert.ok(html.includes('role="group"'));
  assert.ok(html.includes('aria-pressed="true"'));
  assert.ok(html.includes('aria-pressed="false"'));
  assert.ok(html.includes(en.language.english));
  assert.ok(html.includes(en.language.telugu));
  // Appears once inside aria-label and once as the visible text span.
  assert.equal(labelOccurrences, 2);
});
