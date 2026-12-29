import type { AuditAction, UserRole } from '../types/api.ts';

export const ROLE_LABELS: Record<UserRole, string> = {
  student: 'Student',
  organizer: 'Organizer',
  faculty: 'Faculty',
  admin: 'Admin',
};

export const ROLE_OPTIONS: UserRole[] = ['student', 'organizer', 'faculty', 'admin'];

export const AUDIT_ACTION_LABELS: Record<AuditAction, string> = {
  'user.registered': 'User Registered',
  'user.login_succeeded': 'Sign-in Succeeded',
  'user.login_failed': 'Sign-in Failed',
  'user.logout': 'Signed Out',
  'user.profile_updated': 'Profile Updated',
  'user.password_changed': 'Password Changed',
  'user.session_revoked': 'Session Revoked',
  'admin.bootstrap_completed': 'Admin Bootstrap Completed',
  'admin.role_updated': 'Role Updated',
  'admin.user_deactivated': 'Account Deactivated',
  'admin.user_reactivated': 'Account Reactivated',
  'admin.sessions_revoked': 'Sessions Revoked (Admin)',
  'announcement.published': 'Announcement Published',
  'announcement.updated': 'Announcement Updated',
  'announcement.archived': 'Announcement Archived',
  'notice.published': 'Notice Published',
  'notice.updated': 'Notice Updated',
  'notice.archived': 'Notice Archived',
  'notice.deleted': 'Notice Deleted',
  'alert.broadcasted': 'Emergency Alert Broadcasted',
  'alert.resolved': 'Emergency Alert Resolved',
  'event.created': 'Event Created',
  'event.updated': 'Event Updated',
  'event.cancelled': 'Event Cancelled',
  'event.attendance_marked': 'Event Attendance Marked',
  'community.created': 'Community Created',
  'community.updated': 'Community Updated',
  'team.created': 'Project Team Created',
  'team.closed': 'Project Team Closed',
  'document.uploaded': 'Document Uploaded',
  'document.deleted': 'Document Deleted',
};

export const AUDIT_ACTION_OPTIONS: AuditAction[] = [
  'user.registered',
  'user.login_succeeded',
  'user.login_failed',
  'user.logout',
  'user.profile_updated',
  'user.password_changed',
  'user.session_revoked',
  'admin.bootstrap_completed',
  'admin.role_updated',
  'admin.user_deactivated',
  'admin.user_reactivated',
  'admin.sessions_revoked',
  'announcement.published',
  'announcement.updated',
  'announcement.archived',
  'notice.published',
  'notice.updated',
  'notice.archived',
  'notice.deleted',
  'alert.broadcasted',
  'alert.resolved',
  'event.created',
  'event.updated',
  'event.cancelled',
  'event.attendance_marked',
  'community.created',
  'community.updated',
  'team.created',
  'team.closed',
  'document.uploaded',
  'document.deleted',
];

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export function formatDateShort(iso: string | null | undefined): string {
  if (!iso) return '—';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function collapseWhitespace(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeInterestValue(value: string): string {
  return collapseWhitespace(value);
}

export function getInitials(fullName: string): string {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'U';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export function parseUserAgentLabel(userAgent: string | null): string {
  if (!userAgent) return 'HTTP client';
  const ua = userAgent.toLowerCase();
  let browser = 'Browser';
  if (ua.includes('edg/')) browser = 'Edge';
  else if (ua.includes('chrome/') && !ua.includes('edg/')) browser = 'Chrome';
  else if (ua.includes('firefox/')) browser = 'Firefox';
  else if (ua.includes('safari/') && !ua.includes('chrome/')) browser = 'Safari';
  else if (ua.includes('curl')) return 'cURL client';

  let os = '';
  if (ua.includes('mac os')) os = 'macOS';
  else if (ua.includes('windows')) os = 'Windows';
  else if (ua.includes('linux')) os = 'Linux';
  else if (ua.includes('iphone') || ua.includes('ipad')) os = 'iOS';
  else if (ua.includes('android')) os = 'Android';

  return os ? `${browser} on ${os}` : browser;
}
