import type { UserRole } from './userProjection.ts';

export interface PermissionSubject {
  id: number;
  role: UserRole;
  department: string | null;
  graduationYear: number | null;
}

export interface TargetScope {
  targetDepartment?: string | null;
  targetGraduationYear?: number | null;
  targetRole?: UserRole | null;
}

export interface AlertPolicyTarget {
  createdById: number;
  targetDepartment: string | null;
  targetGraduationYear?: number | null;
  targetRole?: UserRole | null;
}

export interface CommunityRoleContext {
  createdById: number;
  facultyAdvisorId: number | null;
  membershipRole?: 'member' | 'moderator' | 'lead' | null;
}

export interface TeamRoleContext {
  ownerId: number;
  facultyMentorId: number | null;
}

export const ALL_ROLES = ['student', 'organizer', 'faculty', 'admin'] as const;

export function normalizeDepartment(value: string | null | undefined): string | null {
  if (typeof value !== 'string') return null;
  const normalized = value.trim().replace(/\s+/g, ' ').toLowerCase();
  return normalized.length > 0 ? normalized : null;
}

export function isAdmin(subject: Pick<PermissionSubject, 'role'>): boolean {
  return subject.role === 'admin';
}

export function isFaculty(subject: Pick<PermissionSubject, 'role'>): boolean {
  return subject.role === 'faculty';
}

export function isOrganizer(subject: Pick<PermissionSubject, 'role'>): boolean {
  return subject.role === 'organizer';
}

export function isStudent(subject: Pick<PermissionSubject, 'role'>): boolean {
  return subject.role === 'student';
}

/**
 * Checks whether a user matches an announcement, smart notice, event, or document target scope.
 * Administrators bypass target scoping for campus oversight; faculty, organizers, and students
 * are strictly scoped to campus-wide items or exact normalized matches.
 */
export function matchesTargetScope(subject: PermissionSubject, target: TargetScope): boolean {
  if (isAdmin(subject)) return true;

  if (target.targetRole && target.targetRole !== subject.role) {
    return false;
  }

  const targetDept = normalizeDepartment(target.targetDepartment);
  if (targetDept !== null) {
    const userDept = normalizeDepartment(subject.department);
    if (!userDept || userDept !== targetDept) {
      return false;
    }
  }

  if (target.targetGraduationYear !== null && target.targetGraduationYear !== undefined) {
    if (subject.graduationYear === null || subject.graduationYear !== target.targetGraduationYear) {
      return false;
    }
  }

  return true;
}

// ---------------------------------------------------------------------------
// Announcements & Smart Notices
// ---------------------------------------------------------------------------

export function canPublishAnnouncementOrNotice(subject: Pick<PermissionSubject, 'role'>): boolean {
  return isFaculty(subject) || isAdmin(subject);
}

/**
 * Enforces strict fail-closed department scoping for smart notices:
 * - Admin: may publish campus-wide (null) or to any department.
 * - Faculty: must have an assigned department and may publish ONLY within that department.
 * - Student / Organizer: denied.
 */
export function canPublishNotice(
  subject: Pick<PermissionSubject, 'role' | 'department'>,
  requestedTargetDepartment: string | null | undefined,
):
  | { allowed: true; effectiveTargetDepartment: string | null }
  | { allowed: false; code: string; message: string } {
  const normalizedTarget = normalizeDepartment(requestedTargetDepartment);

  if (isAdmin(subject)) {
    const cleanTarget = requestedTargetDepartment?.trim() || null;
    return { allowed: true, effectiveTargetDepartment: cleanTarget };
  }

  if (isFaculty(subject)) {
    const facultyDeptRaw = subject.department?.trim() || '';
    const facultyDeptNorm = normalizeDepartment(facultyDeptRaw);

    if (!facultyDeptNorm) {
      return {
        allowed: false,
        code: 'DEPARTMENT_REQUIRED',
        message: 'Faculty accounts must have an assigned department before publishing notices.',
      };
    }

    if (normalizedTarget !== null && normalizedTarget !== facultyDeptNorm) {
      return {
        allowed: false,
        code: 'DEPARTMENT_SCOPE_VIOLATION',
        message: 'Faculty can only publish notices for their own department.',
      };
    }

    // Never allow faculty notices to default to campus-wide (null).
    return { allowed: true, effectiveTargetDepartment: facultyDeptRaw };
  }

  return {
    allowed: false,
    code: 'INSUFFICIENT_ROLE',
    message: 'Only administrators and authorized faculty may publish smart notices.',
  };
}

export function canManageAnnouncementOrNotice(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  authorId: number,
): boolean {
  if (isAdmin(subject)) return true;
  if (isFaculty(subject)) return authorId === subject.id;
  return false;
}

/**
 * Enforces strict fail-closed department scoping for announcements:
 * - Admin: may publish campus-wide (null) or to any department.
 * - Faculty: must have an assigned department and may publish ONLY within that department.
 * - Organizer / Student: denied (organizer permissions remain scoped to communities/events/docs).
 */
export function canPublishAnnouncement(
  subject: Pick<PermissionSubject, 'role' | 'department'>,
  requestedTargetDepartment: string | null | undefined,
):
  | { allowed: true; effectiveTargetDepartment: string | null }
  | { allowed: false; code: string; message: string } {
  const normalizedTarget = normalizeDepartment(requestedTargetDepartment);

  if (isAdmin(subject)) {
    const cleanTarget = requestedTargetDepartment?.trim() || null;
    return { allowed: true, effectiveTargetDepartment: cleanTarget };
  }

  if (isFaculty(subject)) {
    const facultyDeptRaw = subject.department?.trim() || '';
    const facultyDeptNorm = normalizeDepartment(facultyDeptRaw);

    if (!facultyDeptNorm) {
      return {
        allowed: false,
        code: 'DEPARTMENT_REQUIRED',
        message: 'Faculty accounts must have an assigned department before publishing announcements.',
      };
    }

    if (normalizedTarget !== null && normalizedTarget !== facultyDeptNorm) {
      return {
        allowed: false,
        code: 'DEPARTMENT_SCOPE_VIOLATION',
        message: 'Faculty can only publish announcements for their own department.',
      };
    }

    // Never allow faculty announcements to default to campus-wide (null).
    return { allowed: true, effectiveTargetDepartment: facultyDeptRaw };
  }

  return {
    allowed: false,
    code: 'INSUFFICIENT_ROLE',
    message: 'Only administrators and authorized faculty may publish announcements.',
  };
}

// ---------------------------------------------------------------------------
// Emergency Alerts (strict fail-closed faculty department policy)
// ---------------------------------------------------------------------------

export function canBroadcastEmergencyAlert(
  subject: Pick<PermissionSubject, 'role' | 'department'>,
  requestedTargetDepartment: string | null | undefined,
): { allowed: true; effectiveTargetDepartment: string | null } | { allowed: false; code: string; message: string } {
  const normalizedTarget = normalizeDepartment(requestedTargetDepartment);

  if (isAdmin(subject)) {
    // Administrators may broadcast campus-wide (null) or to any trimmed department.
    const cleanTarget = requestedTargetDepartment?.trim() || null;
    return { allowed: true, effectiveTargetDepartment: cleanTarget };
  }

  if (isFaculty(subject)) {
    const facultyDeptRaw = subject.department?.trim() || '';
    const facultyDeptNorm = normalizeDepartment(facultyDeptRaw);

    if (!facultyDeptNorm) {
      return {
        allowed: false,
        code: 'DEPARTMENT_REQUIRED',
        message: 'Faculty accounts must have an assigned department before broadcasting alerts.',
      };
    }

    if (normalizedTarget !== null && normalizedTarget !== facultyDeptNorm) {
      return {
        allowed: false,
        code: 'DEPARTMENT_SCOPE_VIOLATION',
        message: 'Faculty can only broadcast emergency alerts for their own department.',
      };
    }

    // Never allow faculty broadcasts to default to campus-wide (null).
    return { allowed: true, effectiveTargetDepartment: facultyDeptRaw };
  }

  return {
    allowed: false,
    code: 'INSUFFICIENT_ROLE',
    message: 'Only administrators and authorized faculty may broadcast emergency alerts.',
  };
}

export function canViewEmergencyAlert(
  subject: PermissionSubject,
  alert: AlertPolicyTarget,
): boolean {
  if (isAdmin(subject)) return true;
  if (alert.createdById === subject.id) return true;

  return matchesTargetScope(subject, {
    targetDepartment: alert.targetDepartment,
    targetGraduationYear: alert.targetGraduationYear ?? null,
    targetRole: alert.targetRole ?? null,
  });
}

export function canAcknowledgeEmergencyAlert(
  subject: PermissionSubject,
  alert: AlertPolicyTarget,
): boolean {
  // Students, organizers, faculty, and admins can acknowledge alerts targeted to them.
  return canViewEmergencyAlert(subject, alert);
}

export function canResolveEmergencyAlert(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  alert: Pick<AlertPolicyTarget, 'createdById'>,
): boolean {
  if (isAdmin(subject)) return true;
  if (isFaculty(subject)) return alert.createdById === subject.id;
  return false;
}

export function canViewAlertAcknowledgementRoster(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  alert: Pick<AlertPolicyTarget, 'createdById'>,
): boolean {
  if (isAdmin(subject)) return true;
  if (isFaculty(subject)) return alert.createdById === subject.id;
  return false;
}

// ---------------------------------------------------------------------------
// Communities (Clubs) & Events (Activities)
// ---------------------------------------------------------------------------

export function canCreateCommunity(subject: Pick<PermissionSubject, 'role'>): boolean {
  return isAdmin(subject) || isFaculty(subject) || isOrganizer(subject);
}

export function canManageCommunity(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  community: CommunityRoleContext,
): boolean {
  if (isAdmin(subject)) return true;
  if (community.facultyAdvisorId !== null && community.facultyAdvisorId === subject.id) return true;
  if (community.createdById === subject.id && (isFaculty(subject) || isOrganizer(subject))) {
    return true;
  }
  return community.membershipRole === 'lead';
}

export function canCreateEvent(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  community: CommunityRoleContext,
): boolean {
  if (isAdmin(subject)) return true;
  if (isFaculty(subject)) {
    return (
      community.facultyAdvisorId === subject.id ||
      community.createdById === subject.id ||
      community.membershipRole === 'lead' ||
      community.membershipRole === 'moderator'
    );
  }
  if (isOrganizer(subject)) {
    return (
      community.createdById === subject.id ||
      community.membershipRole === 'lead' ||
      community.membershipRole === 'moderator'
    );
  }
  return community.membershipRole === 'lead';
}

export function canManageEventAndAttendance(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  eventCreatorId: number,
  community: CommunityRoleContext,
): boolean {
  if (isAdmin(subject)) return true;
  if (eventCreatorId === subject.id) return true;
  return canManageCommunity(subject, community);
}

// ---------------------------------------------------------------------------
// Project Teams
// ---------------------------------------------------------------------------

export function canReviewTeamApplications(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  team: TeamRoleContext,
): boolean {
  if (isAdmin(subject)) return true;
  if (team.ownerId === subject.id) return true;
  if (team.facultyMentorId !== null && team.facultyMentorId === subject.id) return true;
  return false;
}

export function canManageProjectTeam(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  team: TeamRoleContext,
): boolean {
  return canReviewTeamApplications(subject, team);
}

// ---------------------------------------------------------------------------
// Documents (Uploads, Downloads & Deletion)
// ---------------------------------------------------------------------------

export function canUploadDocument(
  subject: Pick<PermissionSubject, 'role'>,
  hasLedCommunity: boolean,
): boolean {
  if (isAdmin(subject) || isFaculty(subject)) return true;
  if (isOrganizer(subject)) return hasLedCommunity;
  return false;
}

export function canDownloadDocument(
  subject: PermissionSubject,
  doc: TargetScope & {
    uploadedById: number;
    isCommunityMember?: boolean;
    isFacultyAdvisor?: boolean;
    communityId?: number | null;
  },
): boolean {
  if (isAdmin(subject)) return true;
  if (doc.targetRole === 'admin') return false;
  if (doc.uploadedById === subject.id) return true;

  // Enforce explicit role targeting for all non-admins (including faculty).
  if (doc.targetRole && doc.targetRole !== subject.role) {
    return false;
  }

  // Community-scoped documents are restricted to members and the community's faculty advisor.
  if (doc.communityId !== null && doc.communityId !== undefined) {
    if (doc.isCommunityMember) return true;
    if (isFaculty(subject) && doc.isFacultyAdvisor) return true;
    return false;
  }

  // General/departmental documents enforce department, graduation year, and role scoping.
  return matchesTargetScope(subject, doc);
}

export function canDeleteDocument(
  subject: Pick<PermissionSubject, 'id' | 'role'>,
  uploadedById: number,
): boolean {
  if (isAdmin(subject)) return true;
  return uploadedById === subject.id;
}

// ---------------------------------------------------------------------------
// Dashboard Home Routing
// ---------------------------------------------------------------------------

export type DashboardKind = 'student' | 'organizer' | 'faculty' | 'admin';

/**
 * Enforces explicit role boundaries for dashboard endpoints:
 * - student dashboard: student, organizer (legacy default home), admin
 * - organizer dashboard: organizer, admin (distinct from student access)
 * - faculty dashboard: faculty, admin
 * - admin dashboard: admin only
 */
export function canAccessDashboard(
  role: UserRole,
  dashboard: DashboardKind,
): boolean {
  switch (dashboard) {
    case 'student':
      return role === 'student' || role === 'organizer' || role === 'admin';
    case 'organizer':
      return role === 'organizer' || role === 'admin';
    case 'faculty':
      return role === 'faculty' || role === 'admin';
    case 'admin':
      return role === 'admin';
    default:
      return false;
  }
}

/**
 * Resolves the effective department scope for the faculty dashboard.
 * Faculty members are strictly locked to their assigned department and denied cross-dept requests.
 * Administrators may optionally inspect a specific department or view campus-wide (null).
 */
export function resolveFacultyDashboardDepartment(
  subject: Pick<PermissionSubject, 'role' | 'department'>,
  requestedDepartment: string | null | undefined,
):
  | { allowed: true; effectiveDepartment: string | null; departmentAssigned: boolean }
  | { allowed: false; code: string; message: string } {
  const reqNorm = normalizeDepartment(requestedDepartment);

  if (isAdmin(subject)) {
    const clean = requestedDepartment?.trim() || null;
    return { allowed: true, effectiveDepartment: clean, departmentAssigned: clean !== null };
  }

  if (isFaculty(subject)) {
    const facultyDeptRaw = subject.department?.trim() || '';
    const facultyDeptNorm = normalizeDepartment(facultyDeptRaw);

    if (reqNorm !== null && (!facultyDeptNorm || reqNorm !== facultyDeptNorm)) {
      return {
        allowed: false,
        code: 'DEPARTMENT_SCOPE_VIOLATION',
        message: 'Faculty can only view dashboard data for their own department.',
      };
    }

    return {
      allowed: true,
      effectiveDepartment: facultyDeptNorm ? facultyDeptRaw : null,
      departmentAssigned: facultyDeptNorm !== null,
    };
  }

  return {
    allowed: false,
    code: 'INSUFFICIENT_ROLE',
    message: 'Only faculty and administrators may access the faculty dashboard.',
  };
}

export function getDefaultDashboardPathForRole(role: UserRole): string {
  switch (role) {
    case 'admin':
      return '/dashboard/admin';
    case 'faculty':
      return '/dashboard/faculty';
    case 'organizer':
    case 'student':
    default:
      return '/dashboard/student';
  }
}
