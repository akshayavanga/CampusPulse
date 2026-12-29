export interface ApiHealthInfo {
  status: 'ok';
  service: string;
  environment: string;
  nodeVersion: string;
  uptimeSeconds: number;
  timestamp: string;
  databaseConfigured: boolean;
}

export interface DatabaseHealthInfo {
  status: 'connected' | 'unconfigured' | 'error';
  engine: 'postgresql';
  latencyMs: number | null;
  databaseName: string | null;
  serverVersion: string | null;
  checkedAt: string;
  error?: string;
}

export interface HealthCheckResponse {
  status: 'ok' | 'degraded';
  api: ApiHealthInfo;
  database: DatabaseHealthInfo;
}

export interface SchemaColumnInfo {
  name: string;
  dataType: string;
  isNullable: boolean;
}

export interface SchemaConstraintInfo {
  name: string;
  type: string;
}

export interface SchemaTableSummary {
  tableName: string;
  columns: SchemaColumnInfo[];
  constraints: SchemaConstraintInfo[];
  indexes: string[];
}

export interface SchemaOverviewResponse {
  schema: string;
  tableCount: number;
  tables: SchemaTableSummary[];
  checkedAt: string;
}

export type UserRole = 'student' | 'organizer' | 'faculty' | 'admin';

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

export interface AuthSessionResponse {
  token: string;
  expiresAt: string;
  user: AuthUser;
}

export interface MeResponse {
  user: AuthUser;
  session: {
    id: number;
    expiresAt: string;
  };
}

export interface ActiveSessionInfo {
  id: number;
  userAgent: string | null;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  isCurrent: boolean;
}

export interface BootstrapStatusResponse {
  completed: boolean;
  keyConfigured: boolean;
}

export interface AccessCheckResponse {
  scope: 'student' | 'faculty' | 'admin';
  authorized: boolean;
  role: UserRole | null;
  message: string;
}

export interface FieldValidationDetail {
  path: string;
  message: string;
}

export interface ApiErrorBody {
  error?: {
    code?: string;
    message?: string;
    details?: Record<string, FieldValidationDetail[]>;
    retryAfterSeconds?: number;
  };
}

export interface SafeProfile {
  id: number;
  email: string;
  fullName: string;
  department: string | null;
  graduationYear: number | null;
  bio: string;
  interests: string[];
  role: UserRole;
  isActive: boolean;
  lastLoginAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface ProfileUpdatePayload {
  fullName?: string;
  department?: string | null;
  graduationYear?: number | null;
  bio?: string;
  interests?: string[];
}

export interface ProfileResponse {
  profile: SafeProfile;
}

export interface ProfileUpdateResponse {
  profile: SafeProfile;
  changedFields: string[];
  updated: boolean;
}

export interface ChangePasswordPayload {
  currentPassword: string;
  newPassword: string;
  revokeOtherSessions?: boolean;
}

export interface ChangePasswordResponse {
  message: string;
  revokedOtherSessionsCount: number;
  currentSessionPreserved: boolean;
}

export interface RevokeOtherSessionsResponse {
  message: string;
  revokedCount: number;
  currentSessionPreserved: boolean;
}

export interface PaginationMeta {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
}

export interface AdminUsersListParams {
  search?: string;
  role?: UserRole;
  isActive?: boolean;
  page?: number;
  pageSize?: number;
}

export interface AdminUsersListResponse {
  users: AuthUser[];
  pagination: PaginationMeta;
}

export interface AdminUserDetail extends SafeProfile {
  activeSessionCount: number;
}

export interface AdminUserDetailResponse {
  user: AdminUserDetail;
}

export interface AdminStatusUpdateResponse {
  user: AuthUser;
  changed: boolean;
  revokedSessionsCount: number;
}

export interface AdminRevokeSessionsResponse {
  userId: number;
  revokedSessionsCount: number;
  currentSessionPreserved: boolean;
}

export type AuditAction =
  | 'user.registered'
  | 'user.login_succeeded'
  | 'user.login_failed'
  | 'user.logout'
  | 'user.profile_updated'
  | 'user.password_changed'
  | 'user.session_revoked'
  | 'admin.bootstrap_completed'
  | 'admin.role_updated'
  | 'admin.user_deactivated'
  | 'admin.user_reactivated'
  | 'admin.sessions_revoked'
  | 'announcement.published'
  | 'announcement.updated'
  | 'announcement.archived'
  | 'notice.published'
  | 'notice.updated'
  | 'notice.archived'
  | 'notice.deleted'
  | 'alert.broadcasted'
  | 'alert.resolved'
  | 'event.created'
  | 'event.updated'
  | 'event.cancelled'
  | 'event.attendance_marked'
  | 'community.created'
  | 'community.updated'
  | 'team.created'
  | 'team.closed'
  | 'document.uploaded'
  | 'document.deleted';

export interface AuditActorSummary {
  id: number;
  fullName: string;
  role: UserRole;
}

export interface PublicAuditLogEntry {
  id: number;
  actorUserId: number | null;
  targetUserId: number | null;
  actor: AuditActorSummary | null;
  target: AuditActorSummary | null;
  action: AuditAction;
  resourceType: string;
  resourceId: string | null;
  requestId: string | null;
  ipAddress: string | null;
  metadata: Record<string, unknown>;
  createdAt: string;
}

export interface AuditLogsListParams {
  action?: AuditAction;
  actorUserId?: number;
  targetUserId?: number;
  from?: string;
  to?: string;
  page?: number;
  pageSize?: number;
}

export interface AuditLogsListResponse {
  logs: PublicAuditLogEntry[];
  pagination: PaginationMeta;
}

export interface AuditLogDetailResponse {
  log: PublicAuditLogEntry;
}

// ---------------------------------------------------------------------------
// Phase 2B-2: Emergency Alerts, Smart Notices & Notifications
// ---------------------------------------------------------------------------

export type AlertSeverity = 'low' | 'medium' | 'high' | 'critical';
export type AlertStatus = 'active' | 'resolved';
export type AlertAckStatus = 'acknowledged' | 'safe' | 'need_help';

export interface AlertComplianceSummary {
  totalTargeted: number;
  acknowledgedTotal: number;
  safeCount: number;
  needHelpCount: number;
  acknowledgedCount: number;
  pendingCount: number;
  complianceRate: number;
}

export interface EmergencyAlertItem {
  id: number;
  createdById: number;
  author: AuditActorSummary | null;
  resolvedBy: AuditActorSummary | null;
  title: string;
  titleTe: string | null;
  message: string;
  messageTe: string | null;
  instructions: string | null;
  instructionsTe: string | null;
  severity: AlertSeverity;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
  status: AlertStatus;
  resolvedAt: string | null;
  resolutionNote: string | null;
  createdAt: string;
  updatedAt: string;
  myAcknowledgement: {
    status: AlertAckStatus;
    note: string | null;
    acknowledgedAt: string;
  } | null;
  canResolve: boolean;
  canViewCompliance: boolean;
  complianceSummary: AlertComplianceSummary | null;
}

export interface AlertComplianceRosterEntry {
  userId: number;
  fullName: string;
  role: UserRole;
  department: string | null;
  graduationYear: number | null;
  status: AlertAckStatus;
  note: string | null;
  acknowledgedAt: string;
}

export interface AlertsListResponse {
  alerts: EmergencyAlertItem[];
  pagination: PaginationMeta;
}

export interface ActiveAlertsBannerResponse {
  alerts: EmergencyAlertItem[];
  totalActive: number;
}

export interface CreateAlertPayload {
  title: string;
  titleTe?: string | null;
  message: string;
  messageTe?: string | null;
  instructions?: string | null;
  instructionsTe?: string | null;
  severity: AlertSeverity;
  targetDepartment?: string | null;
  targetGraduationYear?: number | null;
  targetRole?: UserRole | null;
}

export interface AlertComplianceResponse {
  alertId: number;
  summary: AlertComplianceSummary;
  roster: AlertComplianceRosterEntry[];
  pagination: PaginationMeta;
}

export type NoticePriority = 'low' | 'normal' | 'high' | 'urgent';

export interface SmartNoticeItem {
  id: number;
  authorId: number;
  author: AuditActorSummary | null;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  priority: NoticePriority;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  targetRole: UserRole | null;
  isPinned: boolean;
  requiresAcknowledgement: boolean;
  startsAt: string;
  expiresAt: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isExpired: boolean;
  isAcknowledged: boolean;
  acknowledgedAt: string | null;
  acknowledgementCount: number | null;
  canManage: boolean;
}

export interface NoticesListResponse {
  notices: SmartNoticeItem[];
  pagination: PaginationMeta;
}

export interface CreateNoticePayload {
  title: string;
  titleTe?: string | null;
  body: string;
  bodyTe?: string | null;
  priority: NoticePriority;
  targetDepartment?: string | null;
  targetGraduationYear?: number | null;
  targetRole?: UserRole | null;
  isPinned?: boolean;
  requiresAcknowledgement?: boolean;
  startsAt?: string;
  expiresAt: string;
}

export type UpdateNoticePayload = Partial<CreateNoticePayload>;

export type NotificationType =
  | 'emergency_alert'
  | 'notice'
  | 'announcement'
  | 'event'
  | 'team'
  | 'document'
  | 'system';

export interface UserNotificationItem {
  id: number;
  type: NotificationType;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  linkPath: string | null;
  sourceType: string | null;
  sourceId: string | null;
  readAt: string | null;
  archivedAt: string | null;
  createdAt: string;
}

export interface NotificationsListResponse {
  notifications: UserNotificationItem[];
  unreadCount: number;
  pagination: PaginationMeta;
}

// ---------------------------------------------------------------------------
// Phase 2B-3: Announcements & Role Dashboards
// ---------------------------------------------------------------------------

export interface AnnouncementItem {
  id: number;
  authorId: number;
  author: AuditActorSummary | null;
  title: string;
  titleTe: string | null;
  body: string;
  bodyTe: string | null;
  category: string;
  targetDepartment: string | null;
  targetGraduationYear: number | null;
  isPinned: boolean;
  publishedAt: string;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
  isRead: boolean;
  readAt: string | null;
  readCount: number | null;
  canManage: boolean;
}

export interface AnnouncementsListResponse {
  announcements: AnnouncementItem[];
  pagination: PaginationMeta;
}

export interface CreateAnnouncementPayload {
  title: string;
  titleTe?: string | null;
  body: string;
  bodyTe?: string | null;
  category?: string;
  targetDepartment?: string | null;
  targetGraduationYear?: number | null;
  isPinned?: boolean;
  publishedAt?: string;
}

export type UpdateAnnouncementPayload = Partial<CreateAnnouncementPayload>;

export interface DashboardEventCommunity {
  id: number;
  slug?: string;
  name: string;
  nameTe: string | null;
}

export type RegistrationStatus = 'registered' | 'waitlisted' | 'cancelled' | 'attended';
export type ActivityStatus = 'draft' | 'published' | 'cancelled' | 'completed';

export interface StudentDashboardResponse {
  dashboard: 'student';
  role: UserRole;
  profile: {
    id: number;
    department: string | null;
    graduationYear: number | null;
  };
  unreadAnnouncementsCount: number;
  unreadNotificationsCount: number;
  activeAlertsCount: number;
  upcomingEventsCount: number;
  announcements: AnnouncementItem[];
  notices: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    priority: NoticePriority;
    isPinned: boolean;
    requiresAcknowledgement: boolean;
    targetDepartment: string | null;
    startsAt: string;
    expiresAt: string;
    isAcknowledged: boolean;
    acknowledgedAt: string | null;
  }>;
  activeAlerts: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    message: string;
    messageTe: string | null;
    severity: AlertSeverity;
    targetDepartment: string | null;
    createdAt: string;
  }>;
  upcomingEvents: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    location: string;
    startsAt: string;
    endsAt: string;
    capacity: number | null;
    registeredCount: number;
    registrationStatus: RegistrationStatus | null;
    community: DashboardEventCommunity & { slug: string };
  }>;
  pendingAcknowledgements: {
    noticesCount: number;
    alertsCount: number;
    totalCount: number;
    notices: Array<{
      id: number;
      title: string;
      titleTe: string | null;
      priority: NoticePriority;
      targetDepartment: string | null;
      expiresAt: string;
    }>;
    alerts: Array<{
      id: number;
      title: string;
      titleTe: string | null;
      severity: AlertSeverity;
      targetDepartment: string | null;
      createdAt: string;
    }>;
  };
  recentNotifications: Array<{
    id: number;
    type: NotificationType;
    title: string;
    titleTe: string | null;
    body: string;
    bodyTe: string | null;
    linkPath: string | null;
    sourceType: string | null;
    sourceId: string | null;
    readAt: string | null;
    createdAt: string;
  }>;
  moduleAvailability: {
    announcements: string;
    notices: string;
    alerts: string;
    notifications: string;
    events: string;
  };
}

export interface OrganizerDashboardResponse {
  dashboard: 'organizer';
  role: UserRole;
  profile: {
    id: number;
    department: string | null;
    graduationYear: number | null;
  };
  managedCommunitiesSummary: {
    totalManaged: number;
    totalMembers: number;
    communities: Array<{
      id: number;
      slug: string;
      name: string;
      nameTe: string | null;
      category: string;
      isPublic: boolean;
      memberCount: number;
      managementRole: string;
    }>;
  };
  eventsSummary: {
    totalEvents: number;
    draftEvents: number;
    publishedEvents: number;
    upcomingEvents: number;
    cancelledEvents: number;
    completedEvents: number;
  };
  registrationsSummary: {
    totalRegistered: number;
    totalWaitlisted: number;
    totalAttended: number;
    totalCapacity: number | null;
    capacityUtilizationPercent: number | null;
  };
  managedEvents: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    location: string;
    status: ActivityStatus;
    startsAt: string;
    endsAt: string;
    capacity: number | null;
    registeredCount: number;
    waitlistedCount: number;
    attendedCount: number;
    community: (DashboardEventCommunity & { slug: string }) | null;
  }>;
  pendingActions: {
    draftEventsCount: number;
    upcomingEventsNeedingAttendanceCount: number;
    pendingNoticesToAcknowledgeCount: number;
    pendingAlertsToAcknowledgeCount: number;
    unreadAnnouncementsCount: number;
    teamApplicationsPending: number | null;
  };
  announcements: AnnouncementItem[];
  activeAlertsCount: number;
  unreadNotificationsCount: number;
  moduleAvailability: {
    announcements: string;
    notices: string;
    alerts: string;
    notifications: string;
    communitiesAndEvents: string;
    projectTeams: string;
  };
}

export interface FacultyDashboardResponse {
  dashboard: 'faculty';
  role: UserRole;
  department: string | null;
  departmentAssigned: boolean;
  summary: {
    totalDepartmentAnnouncements: number;
    authoredAnnouncementsCount: number;
    activeDepartmentNoticesCount: number;
    authoredNoticesCount: number;
    activeDepartmentAlertsCount: number;
    authoredAlertsCount: number;
    upcomingActivitiesCount: number;
  };
  announcements: AnnouncementItem[];
  notices: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    priority: NoticePriority;
    isPinned: boolean;
    requiresAcknowledgement: boolean;
    targetDepartment: string | null;
    targetRole: UserRole | null;
    startsAt: string;
    expiresAt: string;
  }>;
  activeAlerts: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    severity: AlertSeverity;
    targetDepartment: string | null;
    targetRole: UserRole | null;
    createdAt: string;
  }>;
  upcomingActivities: Array<{
    id: number;
    title: string;
    titleTe: string | null;
    location: string;
    startsAt: string;
    endsAt: string;
    capacity: number | null;
    targetDepartment: string | null;
    registeredCount: number;
    community: DashboardEventCommunity;
  }>;
  acknowledgementSummaries: {
    notices: Array<{
      id: number;
      title: string;
      titleTe: string | null;
      priority: NoticePriority;
      expiresAt: string;
      acknowledgedCount: number;
      totalEligible: number;
      pendingCount: number;
      complianceRate: number;
    }>;
    alerts: Array<
      AlertComplianceSummary & {
        id: number;
        title: string;
        titleTe: string | null;
        severity: AlertSeverity;
        createdAt: string;
      }
    >;
  };
  unreadNotificationsCount: number;
  moduleAvailability: {
    announcements: string;
    notices: string;
    alerts: string;
    notifications: string;
    activities: string;
  };
}

export interface AdminDashboardResponse {
  dashboard: 'admin';
  role: UserRole;
  usersSummary: {
    total: number;
    active: number;
    inactive: number;
    byRole: Record<UserRole, number>;
  };
  announcementsSummary: {
    total: number;
    active: number;
    archived: number;
    pinned: number;
  };
  noticesSummary: {
    total: number;
    active: number;
    expired: number;
    archived: number;
    requiresAcknowledgementActive: number;
  };
  alertsSummary: {
    activeCount: number;
    resolvedCount: number;
    criticalActiveCount: number;
    highActiveCount: number;
    activeAlerts: Array<{
      id: number;
      title: string;
      titleTe: string | null;
      severity: AlertSeverity;
      targetDepartment: string | null;
      createdAt: string;
      complianceSummary: AlertComplianceSummary;
    }>;
  };
  communitiesSummary: {
    total: number;
    active: number;
    inactive: number;
    publicCount: number;
  };
  eventsSummary: {
    total: number;
    draft: number;
    published: number;
    upcoming: number;
    cancelled: number;
    completed: number;
    totalRegistrations: number;
    totalAttended: number;
  };
  recentAdministrativeActivity: Array<{
    id: number;
    action: AuditAction;
    resourceType: string;
    resourceId: string | null;
    targetUserId: number | null;
    actor: AuditActorSummary | null;
    metadata: Record<string, unknown>;
    createdAt: string;
  }>;
  unreadNotificationsCount: number;
  unimplementedModules: readonly string[];
}
