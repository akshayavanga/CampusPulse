import type {
  AccessCheckResponse,
  ActiveSessionInfo,
  AdminRevokeSessionsResponse,
  AdminStatusUpdateResponse,
  AdminUserDetailResponse,
  AdminUsersListParams,
  AdminUsersListResponse,
  ApiErrorBody,
  ActiveAlertsBannerResponse,
  AlertAckStatus,
  AlertComplianceResponse,
  AlertSeverity,
  AlertsListResponse,
  AdminDashboardResponse,
  AnnouncementItem,
  AnnouncementsListResponse,
  AuditLogDetailResponse,
  AuditLogsListParams,
  AuditLogsListResponse,
  AuthSessionResponse,
  AuthUser,
  BootstrapStatusResponse,
  ChangePasswordPayload,
  ChangePasswordResponse,
  CreateAlertPayload,
  CreateAnnouncementPayload,
  CreateNoticePayload,
  EmergencyAlertItem,
  FacultyDashboardResponse,
  HealthCheckResponse,
  MeResponse,
  NoticePriority,
  NoticesListResponse,
  NotificationType,
  NotificationsListResponse,
  OrganizerDashboardResponse,
  ProfileResponse,
  ProfileUpdatePayload,
  ProfileUpdateResponse,
  RevokeOtherSessionsResponse,
  SchemaOverviewResponse,
  SmartNoticeItem,
  StudentDashboardResponse,
  UpdateAnnouncementPayload,
  UpdateNoticePayload,
  UserNotificationItem,
  UserRole,
} from '../types/api.ts';

const API_BASE = '/api';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code?: string;
  public readonly fieldErrors: Record<string, string>;

  constructor(
    message: string,
    status: number,
    code?: string,
    fieldErrors: Record<string, string> = {},
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.fieldErrors = fieldErrors;
  }
}

async function parseErrorResponse(response: Response, fallback: string): Promise<ApiClientError> {
  let message = fallback;
  let code: string | undefined;
  const fieldErrors: Record<string, string> = {};

  try {
    const body = (await response.json()) as ApiErrorBody;
    if (body.error?.message) {
      message = body.error.message;
    }
    code = body.error?.code;
    const sections = ['body', 'query', 'params'] as const;
    for (const section of sections) {
      const issues = body.error?.details?.[section];
      if (Array.isArray(issues)) {
        for (const issue of issues) {
          if (issue.path && !fieldErrors[issue.path]) {
            fieldErrors[issue.path] = issue.message;
          }
        }
      }
    }
  } catch {
    // Keep fallback error message
  }

  return new ApiClientError(message, response.status, code, fieldErrors);
}

async function requestJson<T>(
  path: string,
  options: RequestInit & { token?: string | null } = {},
  fallbackError = 'Request failed.',
): Promise<T> {
  const { token, headers: rawHeaders, ...rest } = options;
  const headers = new Headers(rawHeaders);
  if (!headers.has('Accept')) {
    headers.set('Accept', 'application/json');
  }
  if (typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }

  const response = await fetch(`${API_BASE}${path}`, {
    ...rest,
    headers,
  });

  if (!response.ok) {
    throw await parseErrorResponse(response, fallbackError);
  }

  return (await response.json()) as T;
}

export async function fetchHealthCheck(): Promise<HealthCheckResponse> {
  const response = await fetch(`${API_BASE}/health`, {
    method: 'GET',
    headers: { Accept: 'application/json' },
  });

  const payload = (await response.json()) as HealthCheckResponse;
  if (!payload || !payload.api || !payload.database) {
    throw new ApiClientError('Unexpected health check response format.', response.status);
  }
  return payload;
}

export async function fetchDbHealth(token: string): Promise<HealthCheckResponse['database']> {
  return requestJson<HealthCheckResponse['database']>(
    '/health/db',
    { method: 'GET', token },
    'Unable to load database health diagnostics.',
  );
}

export async function fetchSchemaOverview(token: string): Promise<SchemaOverviewResponse> {
  return requestJson<SchemaOverviewResponse>(
    '/health/schema',
    { method: 'GET', token },
    'Unable to load PostgreSQL schema overview.',
  );
}

export async function registerStudentAccount(payload: {
  fullName: string;
  email: string;
  password: string;
  department?: string;
  graduationYear?: string;
}): Promise<AuthSessionResponse> {
  const body: Record<string, unknown> = {
    fullName: payload.fullName,
    email: payload.email,
    password: payload.password,
  };
  if (payload.department?.trim()) {
    body['department'] = payload.department.trim();
  }
  if (payload.graduationYear?.trim()) {
    body['graduationYear'] = Number(payload.graduationYear.trim());
  }

  return requestJson<AuthSessionResponse>(
    '/auth/register',
    { method: 'POST', body: JSON.stringify(body) },
    'Registration failed.',
  );
}

export async function loginWithCredentials(payload: {
  email: string;
  password: string;
}): Promise<AuthSessionResponse> {
  return requestJson<AuthSessionResponse>(
    '/auth/login',
    { method: 'POST', body: JSON.stringify(payload) },
    'Login failed.',
  );
}

export async function fetchCurrentUser(token: string): Promise<MeResponse> {
  return requestJson<MeResponse>(
    '/auth/me',
    { method: 'GET', token },
    'Unable to verify active session.',
  );
}

export async function logoutSession(token: string): Promise<void> {
  await requestJson<{ message: string }>(
    '/auth/logout',
    { method: 'POST', token },
    'Failed to sign out.',
  );
}

export async function fetchActiveSessions(token: string): Promise<ActiveSessionInfo[]> {
  const data = await requestJson<{ sessions: ActiveSessionInfo[] }>(
    '/auth/sessions',
    { method: 'GET', token },
    'Unable to load active sessions.',
  );
  return data.sessions;
}

export async function revokeSessionById(token: string, sessionId: number): Promise<void> {
  await requestJson<{ message: string }>(
    `/auth/sessions/${sessionId}`,
    { method: 'DELETE', token },
    'Unable to revoke session.',
  );
}

export async function fetchBootstrapStatus(): Promise<BootstrapStatusResponse> {
  return requestJson<BootstrapStatusResponse>(
    '/auth/bootstrap-status',
    { method: 'GET' },
    'Unable to check admin bootstrap status.',
  );
}

export async function submitAdminBootstrap(
  payload: { fullName: string; email: string; password: string; department?: string },
  bootstrapKey: string,
): Promise<AuthSessionResponse> {
  const body: Record<string, unknown> = {
    fullName: payload.fullName,
    email: payload.email,
    password: payload.password,
  };
  if (payload.department?.trim()) {
    body['department'] = payload.department.trim();
  }

  return requestJson<AuthSessionResponse>(
    '/auth/bootstrap-admin',
    {
      method: 'POST',
      body: JSON.stringify(body),
      headers: { 'X-Admin-Bootstrap-Key': bootstrapKey },
    },
    'Admin bootstrap failed.',
  );
}

export async function testRoleScope(
  token: string,
  scope: 'student' | 'faculty' | 'admin',
): Promise<{ status: number; ok: boolean; message: string }> {
  const response = await fetch(`${API_BASE}/access/${scope}`, {
    method: 'GET',
    headers: {
      Accept: 'application/json',
      Authorization: `Bearer ${token}`,
    },
  });

  if (response.ok) {
    const data = (await response.json()) as AccessCheckResponse;
    return { status: response.status, ok: true, message: data.message };
  }

  const err = await parseErrorResponse(response, 'Access denied.');
  return { status: err.status, ok: false, message: err.message };
}

export async function fetchAdminUsers(token: string): Promise<AuthUser[]> {
  const data = await requestJson<AdminUsersListResponse>(
    '/admin/users',
    { method: 'GET', token },
    'Unable to load users.',
  );
  return data.users;
}

export async function fetchAdminUsersPaginated(
  token: string,
  params: AdminUsersListParams = {},
): Promise<AdminUsersListResponse> {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.role) query.set('role', params.role);
  if (typeof params.isActive === 'boolean') query.set('isActive', String(params.isActive));
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();

  return requestJson<AdminUsersListResponse>(
    `/admin/users${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load users.',
  );
}

export async function fetchAdminUserDetail(
  token: string,
  userId: number,
): Promise<AdminUserDetailResponse> {
  return requestJson<AdminUserDetailResponse>(
    `/admin/users/${userId}`,
    { method: 'GET', token },
    'Unable to load user details.',
  );
}

export async function updateAdminUserRole(
  token: string,
  userId: number,
  role: UserRole,
): Promise<AuthUser> {
  const data = await requestJson<{ user: AuthUser }>(
    `/admin/users/${userId}/role`,
    { method: 'PATCH', token, body: JSON.stringify({ role }) },
    'Unable to update user role.',
  );
  return data.user;
}

export async function updateAdminUserStatus(
  token: string,
  userId: number,
  isActive: boolean,
): Promise<AdminStatusUpdateResponse> {
  return requestJson<AdminStatusUpdateResponse>(
    `/admin/users/${userId}/status`,
    { method: 'PATCH', token, body: JSON.stringify({ isActive }) },
    'Unable to update account status.',
  );
}

export async function revokeAdminUserSessions(
  token: string,
  userId: number,
): Promise<AdminRevokeSessionsResponse> {
  return requestJson<AdminRevokeSessionsResponse>(
    `/admin/users/${userId}/revoke-sessions`,
    { method: 'POST', token },
    'Unable to revoke user sessions.',
  );
}

export async function fetchOwnProfile(token: string): Promise<ProfileResponse> {
  return requestJson<ProfileResponse>(
    '/users/me',
    { method: 'GET', token },
    'Unable to load your profile.',
  );
}

export async function updateOwnProfile(
  token: string,
  payload: ProfileUpdatePayload,
): Promise<ProfileUpdateResponse> {
  return requestJson<ProfileUpdateResponse>(
    '/users/me',
    { method: 'PATCH', token, body: JSON.stringify(payload) },
    'Unable to update your profile.',
  );
}

export async function changeOwnPassword(
  token: string,
  payload: ChangePasswordPayload,
): Promise<ChangePasswordResponse> {
  return requestJson<ChangePasswordResponse>(
    '/auth/change-password',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to change your password.',
  );
}

export async function revokeOtherSessions(token: string): Promise<RevokeOtherSessionsResponse> {
  return requestJson<RevokeOtherSessionsResponse>(
    '/auth/sessions/revoke-others',
    { method: 'POST', token },
    'Unable to revoke other sessions.',
  );
}

export async function fetchAdminAuditLogs(
  token: string,
  params: AuditLogsListParams = {},
): Promise<AuditLogsListResponse> {
  const query = new URLSearchParams();
  if (params.action) query.set('action', params.action);
  if (params.actorUserId) query.set('actorUserId', String(params.actorUserId));
  if (params.targetUserId) query.set('targetUserId', String(params.targetUserId));
  if (params.from?.trim()) query.set('from', params.from.trim());
  if (params.to?.trim()) query.set('to', params.to.trim());
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();

  return requestJson<AuditLogsListResponse>(
    `/admin/audit-logs${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load audit logs.',
  );
}

export async function fetchAdminAuditLogById(
  token: string,
  logId: number,
): Promise<AuditLogDetailResponse> {
  return requestJson<AuditLogDetailResponse>(
    `/admin/audit-logs/${logId}`,
    { method: 'GET', token },
    'Unable to load audit log entry.',
  );
}

// ---------------------------------------------------------------------------
// Phase 2B-2: Emergency Alerts, Smart Notices & Notifications
// ---------------------------------------------------------------------------

export async function fetchActiveAlertsBanner(
  token: string,
  signal?: AbortSignal,
): Promise<ActiveAlertsBannerResponse> {
  return requestJson<ActiveAlertsBannerResponse>(
    '/alerts/active',
    { method: 'GET', token, signal },
    'Unable to check active emergency alerts.',
  );
}

export async function fetchAlerts(
  token: string,
  params: { status?: 'active' | 'resolved' | 'all'; severity?: AlertSeverity; page?: number; pageSize?: number } = {},
): Promise<AlertsListResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.severity) query.set('severity', params.severity);
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<AlertsListResponse>(
    `/alerts${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load emergency alerts.',
  );
}

export async function createEmergencyAlert(
  token: string,
  payload: CreateAlertPayload,
): Promise<{ alert: EmergencyAlertItem; notifiedCount: number }> {
  return requestJson<{ alert: EmergencyAlertItem; notifiedCount: number }>(
    '/alerts',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to broadcast emergency alert.',
  );
}

export async function acknowledgeEmergencyAlert(
  token: string,
  alertId: number,
  payload: { status: AlertAckStatus; note?: string | null },
): Promise<{ alertId: number; acknowledgement: { status: AlertAckStatus; note: string | null; acknowledgedAt: string } }> {
  return requestJson(
    `/alerts/${alertId}/acknowledge`,
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to acknowledge emergency alert.',
  );
}

export async function resolveEmergencyAlert(
  token: string,
  alertId: number,
  resolutionNote?: string | null,
): Promise<{ alert: EmergencyAlertItem }> {
  return requestJson<{ alert: EmergencyAlertItem }>(
    `/alerts/${alertId}/resolve`,
    { method: 'POST', token, body: JSON.stringify({ resolutionNote: resolutionNote ?? null }) },
    'Unable to resolve emergency alert.',
  );
}

export async function fetchAlertCompliance(
  token: string,
  alertId: number,
  params: { page?: number; pageSize?: number } = {},
): Promise<AlertComplianceResponse> {
  const query = new URLSearchParams();
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<AlertComplianceResponse>(
    `/alerts/${alertId}/compliance${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load alert compliance roster.',
  );
}

export async function fetchNotices(
  token: string,
  params: {
    status?: 'active' | 'expired' | 'archived' | 'all';
    priority?: NoticePriority;
    pinnedOnly?: boolean;
    search?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<NoticesListResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.priority) query.set('priority', params.priority);
  if (params.pinnedOnly) query.set('pinnedOnly', 'true');
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<NoticesListResponse>(
    `/notices${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load smart notices.',
  );
}

export async function createSmartNotice(
  token: string,
  payload: CreateNoticePayload,
): Promise<{ notice: SmartNoticeItem; notifiedCount: number }> {
  return requestJson<{ notice: SmartNoticeItem; notifiedCount: number }>(
    '/notices',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to publish notice.',
  );
}

export async function updateSmartNotice(
  token: string,
  noticeId: number,
  payload: UpdateNoticePayload,
): Promise<{ notice: SmartNoticeItem }> {
  return requestJson<{ notice: SmartNoticeItem }>(
    `/notices/${noticeId}`,
    { method: 'PATCH', token, body: JSON.stringify(payload) },
    'Unable to update notice.',
  );
}

export async function archiveSmartNotice(
  token: string,
  noticeId: number,
): Promise<{ notice: SmartNoticeItem }> {
  return requestJson<{ notice: SmartNoticeItem }>(
    `/notices/${noticeId}/archive`,
    { method: 'POST', token },
    'Unable to archive notice.',
  );
}

export async function deleteSmartNotice(
  token: string,
  noticeId: number,
): Promise<{ deletedId: number }> {
  return requestJson<{ deletedId: number }>(
    `/notices/${noticeId}`,
    { method: 'DELETE', token },
    'Unable to delete notice.',
  );
}

export async function acknowledgeSmartNotice(
  token: string,
  noticeId: number,
): Promise<{ noticeId: number; acknowledgedAt: string }> {
  return requestJson<{ noticeId: number; acknowledgedAt: string }>(
    `/notices/${noticeId}/acknowledge`,
    { method: 'POST', token },
    'Unable to acknowledge notice.',
  );
}

export async function fetchUnreadNotificationCount(
  token: string,
  signal?: AbortSignal,
): Promise<{ unreadCount: number }> {
  return requestJson<{ unreadCount: number }>(
    '/notifications/unread-count',
    { method: 'GET', token, signal },
    'Unable to load unread notification count.',
  );
}

export async function fetchNotifications(
  token: string,
  params: {
    status?: 'active' | 'archived' | 'all';
    unreadOnly?: boolean;
    type?: NotificationType;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<NotificationsListResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.unreadOnly) query.set('unreadOnly', 'true');
  if (params.type) query.set('type', params.type);
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<NotificationsListResponse>(
    `/notifications${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load notifications.',
  );
}

export async function markNotificationAsRead(
  token: string,
  notificationId: number,
): Promise<{ notification: UserNotificationItem; unreadCount: number }> {
  return requestJson<{ notification: UserNotificationItem; unreadCount: number }>(
    `/notifications/${notificationId}/read`,
    { method: 'PATCH', token },
    'Unable to mark notification as read.',
  );
}

export async function markAllNotificationsAsRead(
  token: string,
): Promise<{ updatedCount: number; unreadCount: number }> {
  return requestJson<{ updatedCount: number; unreadCount: number }>(
    '/notifications/read-all',
    { method: 'POST', token },
    'Unable to mark all notifications as read.',
  );
}

export async function setNotificationArchiveState(
  token: string,
  notificationId: number,
  archived: boolean,
): Promise<{ notification: UserNotificationItem; unreadCount: number }> {
  return requestJson<{ notification: UserNotificationItem; unreadCount: number }>(
    `/notifications/${notificationId}/archive`,
    { method: 'PATCH', token, body: JSON.stringify({ archived }) },
    'Unable to update notification archive state.',
  );
}

// ---------------------------------------------------------------------------
// Phase 2B-3: Announcements & Role Dashboards
// ---------------------------------------------------------------------------

export async function fetchAnnouncements(
  token: string,
  params: {
    status?: 'active' | 'archived' | 'all';
    category?: string;
    pinnedOnly?: boolean;
    unreadOnly?: boolean;
    search?: string;
    page?: number;
    pageSize?: number;
  } = {},
): Promise<AnnouncementsListResponse> {
  const query = new URLSearchParams();
  if (params.status) query.set('status', params.status);
  if (params.category?.trim()) query.set('category', params.category.trim().toLowerCase());
  if (params.pinnedOnly) query.set('pinnedOnly', 'true');
  if (params.unreadOnly) query.set('unreadOnly', 'true');
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<AnnouncementsListResponse>(
    `/announcements${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load announcements.',
  );
}

export async function fetchAnnouncementById(
  token: string,
  announcementId: number,
): Promise<{ announcement: AnnouncementItem }> {
  return requestJson<{ announcement: AnnouncementItem }>(
    `/announcements/${announcementId}`,
    { method: 'GET', token },
    'Unable to load announcement details.',
  );
}

export async function createAnnouncement(
  token: string,
  payload: CreateAnnouncementPayload,
): Promise<{ announcement: AnnouncementItem; notifiedCount: number }> {
  return requestJson<{ announcement: AnnouncementItem; notifiedCount: number }>(
    '/announcements',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to publish announcement.',
  );
}

export async function updateAnnouncement(
  token: string,
  announcementId: number,
  payload: UpdateAnnouncementPayload,
): Promise<{ announcement: AnnouncementItem }> {
  return requestJson<{ announcement: AnnouncementItem }>(
    `/announcements/${announcementId}`,
    { method: 'PATCH', token, body: JSON.stringify(payload) },
    'Unable to update announcement.',
  );
}

export async function archiveAnnouncement(
  token: string,
  announcementId: number,
): Promise<{ announcement: AnnouncementItem }> {
  return requestJson<{ announcement: AnnouncementItem }>(
    `/announcements/${announcementId}/archive`,
    { method: 'POST', token },
    'Unable to archive announcement.',
  );
}

export async function markAnnouncementAsRead(
  token: string,
  announcementId: number,
): Promise<{ announcementId: number; readAt: string; alreadyRead: boolean }> {
  return requestJson<{ announcementId: number; readAt: string; alreadyRead: boolean }>(
    `/announcements/${announcementId}/read`,
    { method: 'POST', token },
    'Unable to mark announcement as read.',
  );
}

export async function fetchStudentDashboard(token: string): Promise<StudentDashboardResponse> {
  return requestJson<StudentDashboardResponse>(
    '/dashboards/student',
    { method: 'GET', token },
    'Unable to load student dashboard.',
  );
}

export async function fetchOrganizerDashboard(token: string): Promise<OrganizerDashboardResponse> {
  return requestJson<OrganizerDashboardResponse>(
    '/dashboards/organizer',
    { method: 'GET', token },
    'Unable to load organizer dashboard.',
  );
}

export async function fetchFacultyDashboard(
  token: string,
  department?: string,
): Promise<FacultyDashboardResponse> {
  const query = new URLSearchParams();
  if (department?.trim()) query.set('department', department.trim());
  const qs = query.toString();
  return requestJson<FacultyDashboardResponse>(
    `/dashboards/faculty${qs ? `?${qs}` : ''}`,
    { method: 'GET', token },
    'Unable to load faculty dashboard.',
  );
}

export async function fetchAdminDashboard(token: string): Promise<AdminDashboardResponse> {
  return requestJson<AdminDashboardResponse>(
    '/dashboards/admin',
    { method: 'GET', token },
    'Unable to load administrator dashboard.',
  );
}

// ---------------------------------------------------------------------------
// Phase 2C: Communities (Clubs), Approval & Posts
// ---------------------------------------------------------------------------

export type CommunityApprovalStatus = 'pending' | 'approved' | 'rejected';
export type MembershipRole = 'member' | 'moderator' | 'lead';

export interface CommunityItem {
  id: number;
  slug: string;
  name: string;
  nameTe: string | null;
  description: string;
  descriptionTe: string | null;
  category: string;
  isPublic: boolean;
  isActive: boolean;
  approvalStatus: CommunityApprovalStatus;
  reviewNote: string | null;
  reviewedAt: string | null;
  createdById: number;
  facultyAdvisorId: number | null;
  memberCount: number;
  myRole: MembershipRole | null;
  isMember: boolean;
  canManage: boolean;
  canReview: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface CommunityPostItem {
  id: number;
  communityId: number;
  authorId: number;
  author: { id: number; fullName: string; role: UserRole } | null;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  isPinned: boolean;
  createdAt: string;
  updatedAt: string;
  canManage: boolean;
}

export interface CommunityMemberItem {
  userId: number;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  accountRole: UserRole;
  clubRole: MembershipRole;
  joinedAt: string;
}

export async function fetchCommunities(
  token: string,
  params: {
    search?: string;
    category?: string;
    approvalStatus?: 'pending' | 'approved' | 'rejected' | 'all';
    mineOnly?: boolean;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const query = new URLSearchParams();
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.category?.trim()) query.set('category', params.category.trim());
  if (params.approvalStatus) query.set('approvalStatus', params.approvalStatus);
  if (params.mineOnly) query.set('mineOnly', 'true');
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<{
    communities: CommunityItem[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/communities${qs ? `?${qs}` : ''}`, { method: 'GET', token }, 'Unable to load communities.');
}

export async function createCommunity(
  token: string,
  payload: {
    name: string;
    nameTe?: string | null;
    description?: string;
    descriptionTe?: string | null;
    category: string;
    isPublic?: boolean;
  },
) {
  return requestJson<{ community: CommunityItem }>(
    '/communities',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to create club.',
  );
}

export async function reviewCommunity(
  token: string,
  communityId: number,
  payload: { decision: 'approved' | 'rejected'; reviewNote?: string | null },
) {
  return requestJson<{ community: CommunityItem }>(
    `/communities/${communityId}/review`,
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to review club proposal.',
  );
}

export async function joinCommunity(token: string, communityId: number) {
  return requestJson<{ communityId: number; role: MembershipRole; memberCount: number }>(
    `/communities/${communityId}/join`,
    { method: 'POST', token },
    'Unable to join club.',
  );
}

export async function leaveCommunity(token: string, communityId: number) {
  return requestJson<{ communityId: number; left: boolean; memberCount: number }>(
    `/communities/${communityId}/leave`,
    { method: 'DELETE', token },
    'Unable to leave club.',
  );
}

export async function fetchCommunityMembers(token: string, communityId: number) {
  return requestJson<{ canManage: boolean; members: CommunityMemberItem[] }>(
    `/communities/${communityId}/members`,
    { method: 'GET', token },
    'Unable to load club members.',
  );
}

export async function updateCommunityMemberRole(
  token: string,
  communityId: number,
  userId: number,
  role: MembershipRole,
) {
  return requestJson<{ communityId: number; userId: number; clubRole: MembershipRole }>(
    `/communities/${communityId}/members/${userId}`,
    { method: 'PATCH', token, body: JSON.stringify({ role }) },
    'Unable to update member role.',
  );
}

export async function removeCommunityMember(
  token: string,
  communityId: number,
  userId: number,
) {
  return requestJson<{ communityId: number; userId: number; removed: boolean }>(
    `/communities/${communityId}/members/${userId}`,
    { method: 'DELETE', token },
    'Unable to remove member.',
  );
}

export async function fetchCommunityPosts(token: string, communityId: number) {
  return requestJson<{ posts: CommunityPostItem[]; canPost: boolean }>(
    `/communities/${communityId}/posts`,
    { method: 'GET', token },
    'Unable to load club posts.',
  );
}

export async function createCommunityPost(
  token: string,
  communityId: number,
  payload: { title: string; titleTe?: string | null; body: string; bodyTe?: string | null; isPinned?: boolean },
) {
  return requestJson<{ post: CommunityPostItem }>(
    `/communities/${communityId}/posts`,
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to publish club post.',
  );
}

export async function archiveCommunityPost(token: string, communityId: number, postId: number) {
  return requestJson<{ archivedId: number }>(
    `/communities/${communityId}/posts/${postId}`,
    { method: 'DELETE', token },
    'Unable to remove club post.',
  );
}

// ---------------------------------------------------------------------------
// Phase 2C: Events, Registration, Attendance & CSV Export
// ---------------------------------------------------------------------------

export type ActivityStatus = 'draft' | 'published' | 'cancelled' | 'completed';
export type RegistrationStatus = 'registered' | 'waitlisted' | 'cancelled' | 'attended';

export interface EventItem {
  id: number;
  communityId: number;
  community: { id: number; name: string; nameTe: string | null; slug: string };
  createdById: number;
  title: string;
  titleTe: string | null;
  description: string;
  descriptionTe: string | null;
  location: string;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  startsAt: string;
  endsAt: string;
  capacity: number | null;
  status: ActivityStatus;
  registeredCount: number;
  waitlistedCount: number;
  attendedCount: number;
  myRegistrationStatus: RegistrationStatus | null;
  canManage: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface EventParticipantItem {
  registrationId: number;
  userId: number;
  fullName: string;
  email: string;
  studentId: string | null;
  department: string | null;
  graduationYear: number | null;
  status: RegistrationStatus;
  registeredAt: string;
  attendanceMarkedAt: string | null;
}

export async function fetchEvents(
  token: string,
  params: {
    communityId?: number;
    status?: 'upcoming' | 'past' | 'draft' | 'cancelled' | 'all';
    search?: string;
    registeredOnly?: boolean;
    managedOnly?: boolean;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const query = new URLSearchParams();
  if (params.communityId) query.set('communityId', String(params.communityId));
  if (params.status) query.set('status', params.status);
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.registeredOnly) query.set('registeredOnly', 'true');
  if (params.managedOnly) query.set('managedOnly', 'true');
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<{
    events: EventItem[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/events${qs ? `?${qs}` : ''}`, { method: 'GET', token }, 'Unable to load events.');
}

export async function createEvent(
  token: string,
  payload: {
    communityId: number;
    title: string;
    titleTe?: string | null;
    description?: string;
    descriptionTe?: string | null;
    location: string;
    targetDepartment?: string | null;
    targetGraduationYear?: number | null;
    startsAt: string;
    endsAt: string;
    capacity?: number | null;
    status?: 'draft' | 'published';
  },
) {
  return requestJson<{ event: EventItem }>(
    '/events',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to create event.',
  );
}

export async function updateEvent(
  token: string,
  eventId: number,
  payload: Partial<{
    title: string;
    location: string;
    status: ActivityStatus;
    capacity: number | null;
  }>,
) {
  return requestJson<{ event: EventItem }>(
    `/events/${eventId}`,
    { method: 'PATCH', token, body: JSON.stringify(payload) },
    'Unable to update event.',
  );
}

export async function registerForEvent(token: string, eventId: number) {
  return requestJson<{
    activityId: number;
    status: RegistrationStatus;
    registeredCount: number;
    waitlistedCount: number;
  }>(`/events/${eventId}/register`, { method: 'POST', token }, 'Unable to register for event.');
}

export async function cancelEventRegistration(token: string, eventId: number) {
  return requestJson<{ activityId: number; status: 'cancelled'; promotedUserId: number | null }>(
    `/events/${eventId}/register`,
    { method: 'DELETE', token },
    'Unable to cancel registration.',
  );
}

export async function fetchEventRegistrations(token: string, eventId: number) {
  return requestJson<{
    event: { id: number; title: string; communityName: string; capacity: number | null; status: ActivityStatus };
    registrations: EventParticipantItem[];
  }>(`/events/${eventId}/registrations`, { method: 'GET', token }, 'Unable to load participants.');
}

export async function markEventAttendance(
  token: string,
  eventId: number,
  userId: number,
  status: 'attended' | 'registered',
) {
  return requestJson<{
    activityId: number;
    userId: number;
    status: RegistrationStatus;
    attendanceMarkedAt: string | null;
  }>(
    `/events/${eventId}/registrations/${userId}/attendance`,
    { method: 'PATCH', token, body: JSON.stringify({ status }) },
    'Unable to update attendance.',
  );
}

export async function downloadEventRegistrationsCsv(token: string, eventId: number): Promise<void> {
  const response = await fetch(`${API_BASE}/events/${eventId}/registrations/export`, {
    method: 'GET',
    headers: { Authorization: `Bearer ${token}` },
  });
  if (!response.ok) {
    throw await parseErrorResponse(response, 'Unable to export CSV.');
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename="([^"]+)"/.exec(disposition);
  const filename = match?.[1] ?? `event-${eventId}-registrations.csv`;
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

// ---------------------------------------------------------------------------
// Phase 2C: Project Teams Discovery & Recruitment
// ---------------------------------------------------------------------------

export type TeamStatus = 'recruiting' | 'full' | 'closed';
export type TeamApplicationStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn';

export interface TeamItem {
  id: number;
  ownerId: number;
  ownerName: string;
  ownerDepartment: string | null;
  title: string;
  description: string;
  requiredSkills: string[];
  department: string | null;
  graduationYear: number | null;
  maxMembers: number;
  memberCount: number;
  status: TeamStatus;
  myRole: 'lead' | 'member' | null;
  myApplicationStatus: TeamApplicationStatus | null;
  pendingApplicationsCount: number | null;
  canManage: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface MyTeamApplicationItem {
  id: number;
  teamId: number;
  teamTitle: string;
  teamStatus: TeamStatus;
  message: string;
  skills: string[];
  status: TeamApplicationStatus;
  createdAt: string;
  reviewedAt: string | null;
}

export async function fetchTeams(
  token: string,
  params: {
    scope?: 'discover' | 'mine' | 'applications';
    status?: 'recruiting' | 'full' | 'closed' | 'all';
    skill?: string;
    search?: string;
    page?: number;
    pageSize?: number;
  } = {},
) {
  const query = new URLSearchParams();
  if (params.scope) query.set('scope', params.scope);
  if (params.status) query.set('status', params.status);
  if (params.skill?.trim()) query.set('skill', params.skill.trim());
  if (params.search?.trim()) query.set('search', params.search.trim());
  if (params.page) query.set('page', String(params.page));
  if (params.pageSize) query.set('pageSize', String(params.pageSize));
  const qs = query.toString();
  return requestJson<{
    teams: TeamItem[];
    applications: MyTeamApplicationItem[];
    pagination: { page: number; pageSize: number; total: number; totalPages: number };
  }>(`/teams${qs ? `?${qs}` : ''}`, { method: 'GET', token }, 'Unable to load teams.');
}

export async function fetchTeamDetail(token: string, teamId: number) {
  return requestJson<{
    team: Omit<TeamItem, 'ownerName' | 'ownerDepartment' | 'myRole' | 'myApplicationStatus' | 'pendingApplicationsCount'>;
    members: Array<{
      userId: number;
      fullName: string;
      department: string | null;
      graduationYear: number | null;
      role: 'lead' | 'member';
      joinedAt: string;
    }>;
    applications: Array<{
      id: number;
      applicantId: number;
      fullName: string;
      department: string | null;
      graduationYear: number | null;
      message: string;
      skills: string[];
      status: TeamApplicationStatus;
      createdAt: string;
      reviewedAt: string | null;
    }>;
  }>(`/teams/${teamId}`, { method: 'GET', token }, 'Unable to load team details.');
}

export async function createTeam(
  token: string,
  payload: {
    title: string;
    description: string;
    requiredSkills: string[];
    department?: string | null;
    graduationYear?: number | null;
    maxMembers?: number;
  },
) {
  return requestJson<{ team: TeamItem }>(
    '/teams',
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to create team.',
  );
}

export async function applyToTeam(
  token: string,
  teamId: number,
  payload: { message: string; skills: string[] },
) {
  return requestJson<{ application: { id: number; teamId: number; status: TeamApplicationStatus; createdAt: string } }>(
    `/teams/${teamId}/apply`,
    { method: 'POST', token, body: JSON.stringify(payload) },
    'Unable to submit application.',
  );
}

export async function withdrawTeamApplication(token: string, teamId: number) {
  return requestJson<{ id: number; teamId: number; status: TeamApplicationStatus }>(
    `/teams/${teamId}/applications/me`,
    { method: 'DELETE', token },
    'Unable to withdraw application.',
  );
}

export async function reviewTeamApplication(
  token: string,
  teamId: number,
  applicationId: number,
  decision: 'accepted' | 'rejected',
) {
  return requestJson<{
    applicationId: number;
    teamId: number;
    status: TeamApplicationStatus;
    teamStatus: TeamStatus;
  }>(
    `/teams/${teamId}/applications/${applicationId}`,
    { method: 'PATCH', token, body: JSON.stringify({ decision }) },
    'Unable to review application.',
  );
}

export async function updateTeamStatus(token: string, teamId: number, status: TeamStatus) {
  return requestJson<{ team: TeamItem }>(
    `/teams/${teamId}`,
    { method: 'PATCH', token, body: JSON.stringify({ status }) },
    'Unable to update team.',
  );
}
