import { relations, sql } from 'drizzle-orm';
import {
  boolean,
  check,
  customType,
  foreignKey,
  index,
  integer,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';

// Binary bytea column type for PostgreSQL document_blobs storage (strict 5 MB limit).
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return 'bytea';
  },
});

// Retain existing 'organizer' role and add 'faculty' without destroying existing role values.
export const userRoleEnum = pgEnum('user_role', ['student', 'organizer', 'admin', 'faculty']);

export const membershipRoleEnum = pgEnum('membership_role', ['member', 'moderator', 'lead']);

export const activityStatusEnum = pgEnum('activity_status', [
  'draft',
  'published',
  'cancelled',
  'completed',
]);

export const registrationStatusEnum = pgEnum('registration_status', [
  'registered',
  'waitlisted',
  'cancelled',
  'attended',
]);

export const auditActionEnum = pgEnum('audit_action', [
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
  'community.approved',
  'community.rejected',
  'team.created',
  'team.closed',
  'document.uploaded',
  'document.deleted',
]);

export const communityApprovalStatusEnum = pgEnum('community_approval_status', [
  'pending',
  'approved',
  'rejected',
]);

// Phase 2B additive enums (9 new enums)
export const noticePriorityEnum = pgEnum('notice_priority', ['low', 'normal', 'high', 'urgent']);

export const alertSeverityEnum = pgEnum('alert_severity', ['low', 'medium', 'high', 'critical']);

export const alertStatusEnum = pgEnum('alert_status', ['active', 'resolved']);

export const alertAckStatusEnum = pgEnum('alert_ack_status', [
  'acknowledged',
  'safe',
  'need_help',
]);

export const teamStatusEnum = pgEnum('team_status', ['recruiting', 'full', 'closed']);

export const teamMemberRoleEnum = pgEnum('team_member_role', ['lead', 'member']);

export const teamApplicationStatusEnum = pgEnum('team_application_status', [
  'pending',
  'accepted',
  'rejected',
  'withdrawn',
]);

export const documentCategoryEnum = pgEnum('document_category', [
  'syllabus',
  'circular',
  'form',
  'event_material',
  'club_resource',
  'project_guide',
  'other',
]);

export const notificationTypeEnum = pgEnum('notification_type', [
  'emergency_alert',
  'notice',
  'announcement',
  'event',
  'team',
  'document',
  'system',
]);

export const users = pgTable(
  'users',
  {
    id: serial('id').primaryKey(),
    email: text('email').notNull().unique(),
    fullName: text('full_name').notNull(),
    department: text('department'),
    graduationYear: integer('graduation_year'),
    bio: text('bio').notNull().default(''),
    studentId: text('student_id'),
    interests: text('interests')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    passwordHash: text('password_hash').notNull(),
    role: userRoleEnum('role').notNull().default('student'),
    isActive: boolean('is_active').notNull().default(true),
    lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_users_role').on(table.role),
    index('idx_users_department').on(table.department),
    uniqueIndex('uq_users_email_lower').on(sql`lower(${table.email})`),
    uniqueIndex('uq_users_student_id_lower')
      .on(sql`lower(${table.studentId})`)
      .where(sql`${table.studentId} IS NOT NULL`),
    check(
      'chk_users_email_normalized',
      sql`${table.email} = lower(btrim(${table.email})) AND char_length(${table.email}) BETWEEN 3 AND 254`,
    ),
    check('chk_users_full_name_length', sql`char_length(btrim(${table.fullName})) >= 2`),
    check(
      'chk_users_department_length',
      sql`${table.department} IS NULL OR (${table.department} = btrim(${table.department}) AND char_length(${table.department}) BETWEEN 1 AND 100)`,
    ),
    check(
      'chk_users_graduation_year_range',
      sql`${table.graduationYear} IS NULL OR (${table.graduationYear} >= 1950 AND ${table.graduationYear} <= 2100)`,
    ),
    check('chk_users_bio_length', sql`char_length(${table.bio}) <= 500`),
    check(
      'chk_users_student_id_normalized',
      sql`${table.studentId} IS NULL OR (${table.studentId} = upper(btrim(${table.studentId})) AND char_length(${table.studentId}) BETWEEN 2 AND 40 AND ${table.studentId} !~ '\\s{2,}')`,
    ),
    check(
      'chk_users_interests_limit',
      sql`coalesce(array_length(${table.interests}, 1), 0) <= 15`,
    ),
  ],
);

export const sessions = pgTable(
  'sessions',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    // Stores SHA-256 hex digest of the opaque 256-bit Bearer token (never the raw token).
    tokenHash: text('token_hash').notNull().unique(),
    userAgent: text('user_agent'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    revokedAt: timestamp('revoked_at', { withTimezone: true }),
  },
  (table) => [
    index('idx_sessions_user_id').on(table.userId),
    index('idx_sessions_user_expires').on(table.userId, table.expiresAt),
    check('chk_sessions_expiry_after_creation', sql`${table.expiresAt} > ${table.createdAt}`),
    check(
      'chk_sessions_user_agent_length',
      sql`${table.userAgent} IS NULL OR char_length(${table.userAgent}) <= 255`,
    ),
  ],
);

export const authBootstrapState = pgTable(
  'auth_bootstrap_state',
  {
    // Singleton lock row (id = 1) guaranteeing permanent one-time admin bootstrap.
    id: integer('id').primaryKey(),
    completedAt: timestamp('completed_at', { withTimezone: true }).notNull().defaultNow(),
    adminUserId: integer('admin_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
  },
  (table) => [check('chk_auth_bootstrap_singleton', sql`${table.id} = 1`)],
);

export const communities = pgTable(
  'communities',
  {
    id: serial('id').primaryKey(),
    slug: text('slug').notNull().unique(),
    name: text('name').notNull(),
    nameTe: text('name_te'),
    description: text('description').notNull().default(''),
    descriptionTe: text('description_te'),
    category: text('category').notNull(),
    isPublic: boolean('is_public').notNull().default(true),
    isActive: boolean('is_active').notNull().default(true),
    createdById: integer('created_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    facultyAdvisorId: integer('faculty_advisor_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    approvalStatus: communityApprovalStatusEnum('approval_status').notNull().default('approved'),
    reviewedById: integer('reviewed_by_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    reviewNote: text('review_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_communities_category').on(table.category),
    index('idx_communities_created_by').on(table.createdById),
    index('idx_communities_approval_status').on(table.approvalStatus, table.isActive),
    index('idx_communities_faculty_advisor')
      .on(table.facultyAdvisorId)
      .where(sql`${table.facultyAdvisorId} IS NOT NULL`),
    check(
      'chk_communities_slug_format',
      sql`${table.slug} = lower(btrim(${table.slug})) AND char_length(${table.slug}) BETWEEN 2 AND 80 AND ${table.slug} ~ '^[a-z0-9]+(?:-[a-z0-9]+)*$'`,
    ),
    check(
      'chk_communities_text_bounds',
      sql`${table.name} = btrim(${table.name}) AND char_length(${table.name}) BETWEEN 2 AND 120 AND ${table.category} = btrim(${table.category}) AND char_length(${table.category}) BETWEEN 2 AND 60 AND char_length(${table.description}) <= 2000`,
    ),
    check(
      'chk_communities_te_bounds',
      sql`(${table.nameTe} IS NULL OR char_length(${table.nameTe}) <= 160) AND (${table.descriptionTe} IS NULL OR char_length(${table.descriptionTe}) <= 2500)`,
    ),
    check(
      'chk_communities_review_note_length',
      sql`${table.reviewNote} IS NULL OR char_length(${table.reviewNote}) <= 500`,
    ),
  ],
);

export const communityPosts = pgTable(
  'community_posts',
  {
    id: serial('id').primaryKey(),
    communityId: integer('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    authorId: integer('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    titleTe: text('title_te'),
    body: text('body').notNull(),
    bodyTe: text('body_te'),
    isPinned: boolean('is_pinned').notNull().default(false),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_community_posts_community_feed').on(
      table.communityId,
      table.archivedAt,
      table.isPinned.desc(),
      table.createdAt.desc(),
    ),
    check(
      'chk_community_posts_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 3 AND 160 AND (${table.titleTe} IS NULL OR char_length(${table.titleTe}) <= 220) AND char_length(btrim(${table.body})) BETWEEN 5 AND 5000 AND (${table.bodyTe} IS NULL OR char_length(${table.bodyTe}) <= 6000)`,
    ),
  ],
);

export const memberships = pgTable(
  'memberships',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    communityId: integer('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    role: membershipRoleEnum('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_memberships_user_community').on(table.userId, table.communityId),
    index('idx_memberships_community').on(table.communityId),
  ],
);

export const activities = pgTable(
  'activities',
  {
    id: serial('id').primaryKey(),
    communityId: integer('community_id')
      .notNull()
      .references(() => communities.id, { onDelete: 'cascade' }),
    createdById: integer('created_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    titleTe: text('title_te'),
    description: text('description').notNull().default(''),
    descriptionTe: text('description_te'),
    location: text('location').notNull(),
    targetDepartment: text('target_department'),
    targetGraduationYear: integer('target_graduation_year'),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull(),
    endsAt: timestamp('ends_at', { withTimezone: true }).notNull(),
    capacity: integer('capacity'),
    status: activityStatusEnum('status').notNull().default('draft'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_activities_community_status').on(table.communityId, table.status),
    index('idx_activities_starts_at').on(table.startsAt),
    index('idx_activities_target_dept_year').on(
      sql`lower(${table.targetDepartment})`,
      table.targetGraduationYear,
    ),
    check('chk_activities_time_range', sql`${table.endsAt} > ${table.startsAt}`),
    check(
      'chk_activities_capacity_positive',
      sql`${table.capacity} IS NULL OR ${table.capacity} > 0`,
    ),
    check(
      'chk_activities_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 2 AND 160 AND ${table.location} = btrim(${table.location}) AND char_length(${table.location}) BETWEEN 2 AND 160 AND char_length(${table.description}) <= 5000`,
    ),
    check(
      'chk_activities_te_and_target_bounds',
      sql`(${table.titleTe} IS NULL OR char_length(${table.titleTe}) <= 200) AND (${table.descriptionTe} IS NULL OR char_length(${table.descriptionTe}) <= 6000) AND (${table.targetDepartment} IS NULL OR (${table.targetDepartment} = btrim(${table.targetDepartment}) AND char_length(${table.targetDepartment}) BETWEEN 1 AND 100)) AND (${table.targetGraduationYear} IS NULL OR (${table.targetGraduationYear} >= 1950 AND ${table.targetGraduationYear} <= 2100))`,
    ),
  ],
);

export const registrations = pgTable(
  'registrations',
  {
    id: serial('id').primaryKey(),
    activityId: integer('activity_id')
      .notNull()
      .references(() => activities.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: registrationStatusEnum('status').notNull().default('registered'),
    registeredAt: timestamp('registered_at', { withTimezone: true }).notNull().defaultNow(),
    attendanceMarkedAt: timestamp('attendance_marked_at', { withTimezone: true }),
    attendanceMarkedById: integer('attendance_marked_by_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_registrations_activity_user').on(table.activityId, table.userId),
    index('idx_registrations_activity_status').on(table.activityId, table.status),
    index('idx_registrations_user').on(table.userId),
  ],
);

// Append-only audit trail. Immutability is enforced in PostgreSQL by owner-owned
// BEFORE UPDATE/DELETE and BEFORE TRUNCATE triggers (campuspulse_phase2a_prevent_audit_mutation).
export const auditLogs = pgTable(
  'audit_logs',
  {
    id: serial('id').primaryKey(),
    actorUserId: integer('actor_user_id'),
    targetUserId: integer('target_user_id'),
    action: auditActionEnum('action').notNull(),
    resourceType: text('resource_type').notNull(),
    resourceId: text('resource_id'),
    requestId: text('request_id'),
    ipAddress: text('ip_address'),
    metadata: jsonb('metadata')
      .$type<Record<string, unknown>>()
      .notNull()
      .default(sql`'{}'::jsonb`),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    foreignKey({
      name: 'audit_logs_actor_user_id_fkey',
      columns: [table.actorUserId],
      foreignColumns: [users.id],
    }).onDelete('restrict'),
    foreignKey({
      name: 'audit_logs_target_user_id_fkey',
      columns: [table.targetUserId],
      foreignColumns: [users.id],
    }).onDelete('restrict'),
    index('idx_audit_logs_created_at').on(table.createdAt.desc()),
    index('idx_audit_logs_action_created').on(table.action, table.createdAt.desc()),
    index('idx_audit_logs_actor').on(table.actorUserId, table.createdAt.desc()),
    index('idx_audit_logs_target').on(table.targetUserId, table.createdAt.desc()),
    check(
      'chk_audit_logs_resource_type_bounds',
      sql`${table.resourceType} = btrim(${table.resourceType}) AND char_length(${table.resourceType}) BETWEEN 2 AND 60`,
    ),
    check(
      'chk_audit_logs_resource_id_length',
      sql`${table.resourceId} IS NULL OR char_length(${table.resourceId}) <= 100`,
    ),
    check(
      'chk_audit_logs_request_id_length',
      sql`${table.requestId} IS NULL OR char_length(${table.requestId}) <= 64`,
    ),
    check(
      'chk_audit_logs_ip_address_length',
      sql`${table.ipAddress} IS NULL OR char_length(${table.ipAddress}) <= 64`,
    ),
    check('chk_audit_logs_metadata_object', sql`jsonb_typeof(${table.metadata}) = 'object'`),
  ],
);

// Tracks explicitly applied versioned SQL migrations. Writes are restricted at
// the PostgreSQL privilege layer to the migration/owner role (ai_studio_admin).
export const schemaMigrations = pgTable(
  'schema_migrations',
  {
    version: text('version').primaryKey(),
    appliedAt: timestamp('applied_at', { withTimezone: true }).notNull().defaultNow(),
    appliedBy: text('applied_by')
      .notNull()
      .default(sql`CURRENT_USER`),
  },
  (table) => [
    check('chk_schema_migrations_version_nonempty', sql`char_length(btrim(${table.version})) >= 3`),
  ],
);

export const usersRelations = relations(users, ({ many }) => ({
  sessions: many(sessions),
  bootstrapRecords: many(authBootstrapState),
  createdCommunities: many(communities, { relationName: 'communityCreator' }),
  advisedCommunities: many(communities, { relationName: 'communityFacultyAdvisor' }),
  memberships: many(memberships),
  createdActivities: many(activities),
  registrations: many(registrations, { relationName: 'registrationUser' }),
  markedAttendances: many(registrations, { relationName: 'registrationAttendanceMarker' }),
  auditLogsAsActor: many(auditLogs, { relationName: 'auditActor' }),
  auditLogsAsTarget: many(auditLogs, { relationName: 'auditTarget' }),
  announcements: many(announcements),
  announcementReads: many(announcementReads),
  notices: many(notices),
  noticeAcknowledgements: many(noticeAcknowledgements),
  createdEmergencyAlerts: many(emergencyAlerts, { relationName: 'alertCreator' }),
  resolvedEmergencyAlerts: many(emergencyAlerts, { relationName: 'alertResolver' }),
  alertAcknowledgements: many(alertAcknowledgements),
  ownedProjectTeams: many(projectTeams, { relationName: 'teamOwner' }),
  mentoredProjectTeams: many(projectTeams, { relationName: 'teamFacultyMentor' }),
  teamMemberships: many(teamMembers),
  teamApplications: many(teamApplications, { relationName: 'teamApplicant' }),
  reviewedTeamApplications: many(teamApplications, { relationName: 'teamApplicationReviewer' }),
  uploadedDocuments: many(documents),
  notifications: many(notifications),
}));

export const authBootstrapStateRelations = relations(authBootstrapState, ({ one }) => ({
  adminUser: one(users, {
    fields: [authBootstrapState.adminUserId],
    references: [users.id],
  }),
}));

export const auditLogsRelations = relations(auditLogs, ({ one }) => ({
  actor: one(users, {
    fields: [auditLogs.actorUserId],
    references: [users.id],
    relationName: 'auditActor',
  }),
  target: one(users, {
    fields: [auditLogs.targetUserId],
    references: [users.id],
    relationName: 'auditTarget',
  }),
}));

export const sessionsRelations = relations(sessions, ({ one }) => ({
  user: one(users, {
    fields: [sessions.userId],
    references: [users.id],
  }),
}));

export const communitiesRelations = relations(communities, ({ one, many }) => ({
  createdBy: one(users, {
    fields: [communities.createdById],
    references: [users.id],
    relationName: 'communityCreator',
  }),
  facultyAdvisor: one(users, {
    fields: [communities.facultyAdvisorId],
    references: [users.id],
    relationName: 'communityFacultyAdvisor',
  }),
  memberships: many(memberships),
  activities: many(activities),
  documents: many(documents),
}));

export const membershipsRelations = relations(memberships, ({ one }) => ({
  user: one(users, {
    fields: [memberships.userId],
    references: [users.id],
  }),
  community: one(communities, {
    fields: [memberships.communityId],
    references: [communities.id],
  }),
}));

export const activitiesRelations = relations(activities, ({ one, many }) => ({
  community: one(communities, {
    fields: [activities.communityId],
    references: [communities.id],
  }),
  createdBy: one(users, {
    fields: [activities.createdById],
    references: [users.id],
  }),
  registrations: many(registrations),
  documents: many(documents),
}));

// Phase 2B additive tables (12 new tables)

export const announcements = pgTable(
  'announcements',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    titleTe: text('title_te'),
    body: text('body').notNull(),
    bodyTe: text('body_te'),
    category: text('category').notNull().default('general'),
    targetDepartment: text('target_department'),
    targetGraduationYear: integer('target_graduation_year'),
    isPinned: boolean('is_pinned').notNull().default(false),
    publishedAt: timestamp('published_at', { withTimezone: true }).notNull().defaultNow(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_announcements_active_feed').on(
      table.archivedAt,
      table.isPinned.desc(),
      table.publishedAt.desc(),
    ),
    index('idx_announcements_target_dept').on(
      sql`lower(${table.targetDepartment})`,
      table.targetGraduationYear,
    ),
    index('idx_announcements_author').on(table.authorId, table.publishedAt.desc()),
    check(
      'chk_announcements_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 3 AND 160 AND (${table.titleTe} IS NULL OR char_length(${table.titleTe}) <= 220) AND char_length(btrim(${table.body})) BETWEEN 5 AND 5000 AND (${table.bodyTe} IS NULL OR char_length(${table.bodyTe}) <= 6000) AND ${table.category} = lower(btrim(${table.category})) AND char_length(${table.category}) BETWEEN 2 AND 40`,
    ),
    check(
      'chk_announcements_target_bounds',
      sql`(${table.targetDepartment} IS NULL OR (${table.targetDepartment} = btrim(${table.targetDepartment}) AND char_length(${table.targetDepartment}) BETWEEN 1 AND 100)) AND (${table.targetGraduationYear} IS NULL OR (${table.targetGraduationYear} >= 1950 AND ${table.targetGraduationYear} <= 2100))`,
    ),
  ],
);

export const announcementReads = pgTable(
  'announcement_reads',
  {
    announcementId: integer('announcement_id')
      .notNull()
      .references(() => announcements.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    readAt: timestamp('read_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'announcement_reads_pkey',
      columns: [table.announcementId, table.userId],
    }),
    index('idx_announcement_reads_user').on(table.userId, table.readAt.desc()),
  ],
);

export const notices = pgTable(
  'notices',
  {
    id: serial('id').primaryKey(),
    authorId: integer('author_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    titleTe: text('title_te'),
    body: text('body').notNull(),
    bodyTe: text('body_te'),
    priority: noticePriorityEnum('priority').notNull().default('normal'),
    targetDepartment: text('target_department'),
    targetGraduationYear: integer('target_graduation_year'),
    targetRole: userRoleEnum('target_role'),
    isPinned: boolean('is_pinned').notNull().default(false),
    requiresAcknowledgement: boolean('requires_acknowledgement').notNull().default(false),
    startsAt: timestamp('starts_at', { withTimezone: true }).notNull().defaultNow(),
    expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_notices_active_expiry').on(table.archivedAt, table.expiresAt, table.isPinned.desc()),
    index('idx_notices_target_dept_year').on(
      sql`lower(${table.targetDepartment})`,
      table.targetGraduationYear,
    ),
    index('idx_notices_author').on(table.authorId, table.createdAt.desc()),
    check('chk_notices_expiry_after_start', sql`${table.expiresAt} > ${table.startsAt}`),
    check(
      'chk_notices_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 3 AND 160 AND (${table.titleTe} IS NULL OR char_length(${table.titleTe}) <= 220) AND char_length(btrim(${table.body})) BETWEEN 5 AND 5000 AND (${table.bodyTe} IS NULL OR char_length(${table.bodyTe}) <= 6000)`,
    ),
    check(
      'chk_notices_target_bounds',
      sql`(${table.targetDepartment} IS NULL OR (${table.targetDepartment} = btrim(${table.targetDepartment}) AND char_length(${table.targetDepartment}) BETWEEN 1 AND 100)) AND (${table.targetGraduationYear} IS NULL OR (${table.targetGraduationYear} >= 1950 AND ${table.targetGraduationYear} <= 2100))`,
    ),
  ],
);

export const noticeAcknowledgements = pgTable(
  'notice_acknowledgements',
  {
    noticeId: integer('notice_id')
      .notNull()
      .references(() => notices.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({
      name: 'notice_acknowledgements_pkey',
      columns: [table.noticeId, table.userId],
    }),
    index('idx_notice_acknowledgements_user').on(table.userId, table.acknowledgedAt.desc()),
  ],
);

export const emergencyAlerts = pgTable(
  'emergency_alerts',
  {
    id: serial('id').primaryKey(),
    createdById: integer('created_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    titleTe: text('title_te'),
    message: text('message').notNull(),
    messageTe: text('message_te'),
    instructions: text('instructions'),
    instructionsTe: text('instructions_te'),
    severity: alertSeverityEnum('severity').notNull().default('medium'),
    targetDepartment: text('target_department'),
    targetGraduationYear: integer('target_graduation_year'),
    targetRole: userRoleEnum('target_role'),
    status: alertStatusEnum('status').notNull().default('active'),
    resolvedAt: timestamp('resolved_at', { withTimezone: true }),
    resolvedById: integer('resolved_by_id').references(() => users.id, { onDelete: 'restrict' }),
    resolutionNote: text('resolution_note'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_emergency_alerts_status_created').on(
      table.status,
      table.severity,
      table.createdAt.desc(),
    ),
    index('idx_emergency_alerts_target_dept').on(
      sql`lower(${table.targetDepartment})`,
      table.status,
    ),
    index('idx_emergency_alerts_author').on(table.createdById, table.createdAt.desc()),
    check(
      'chk_emergency_alerts_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 3 AND 160 AND (${table.titleTe} IS NULL OR char_length(${table.titleTe}) <= 220) AND char_length(btrim(${table.message})) BETWEEN 5 AND 3000 AND (${table.messageTe} IS NULL OR char_length(${table.messageTe}) <= 4000) AND (${table.instructions} IS NULL OR char_length(${table.instructions}) <= 2000) AND (${table.instructionsTe} IS NULL OR char_length(${table.instructionsTe}) <= 2500) AND (${table.resolutionNote} IS NULL OR char_length(${table.resolutionNote}) <= 1000)`,
    ),
    check(
      'chk_emergency_alerts_target_dept',
      sql`${table.targetDepartment} IS NULL OR (${table.targetDepartment} = btrim(${table.targetDepartment}) AND char_length(${table.targetDepartment}) BETWEEN 1 AND 100)`,
    ),
    check(
      'chk_emergency_alerts_target_bounds',
      sql`(${table.targetGraduationYear} IS NULL OR (${table.targetGraduationYear} >= 1950 AND ${table.targetGraduationYear} <= 2100)) AND (${table.targetRole} IS NULL OR ${table.targetRole} IN ('student', 'organizer', 'faculty', 'admin'))`,
    ),
    check(
      'chk_emergency_alerts_resolution_consistency',
      sql`(${table.status} = 'active' AND ${table.resolvedAt} IS NULL AND ${table.resolvedById} IS NULL) OR (${table.status} = 'resolved' AND ${table.resolvedAt} IS NOT NULL AND ${table.resolvedById} IS NOT NULL)`,
    ),
  ],
);

export const alertAcknowledgements = pgTable(
  'alert_acknowledgements',
  {
    id: serial('id').primaryKey(),
    alertId: integer('alert_id')
      .notNull()
      .references(() => emergencyAlerts.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    status: alertAckStatusEnum('status').notNull().default('acknowledged'),
    note: text('note'),
    acknowledgedAt: timestamp('acknowledged_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_alert_acknowledgements_alert_user').on(table.alertId, table.userId),
    index('idx_alert_acknowledgements_user').on(table.userId, table.acknowledgedAt.desc()),
    check('chk_alert_ack_note_length', sql`${table.note} IS NULL OR char_length(${table.note}) <= 500`),
  ],
);

export const projectTeams = pgTable(
  'project_teams',
  {
    id: serial('id').primaryKey(),
    ownerId: integer('owner_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    facultyMentorId: integer('faculty_mentor_id').references(() => users.id, {
      onDelete: 'restrict',
    }),
    title: text('title').notNull(),
    description: text('description').notNull(),
    requiredSkills: text('required_skills')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    department: text('department'),
    graduationYear: integer('graduation_year'),
    maxMembers: integer('max_members').notNull().default(4),
    status: teamStatusEnum('status').notNull().default('recruiting'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_project_teams_status_created').on(table.status, table.createdAt.desc()),
    index('idx_project_teams_department').on(sql`lower(${table.department})`),
    index('idx_project_teams_owner').on(table.ownerId),
    check('chk_project_teams_max_members', sql`${table.maxMembers} >= 2 AND ${table.maxMembers} <= 12`),
    check(
      'chk_project_teams_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 3 AND 140 AND char_length(btrim(${table.description})) BETWEEN 10 AND 3000 AND coalesce(array_length(${table.requiredSkills}, 1), 0) <= 15`,
    ),
    check(
      'chk_project_teams_target_bounds',
      sql`(${table.department} IS NULL OR (${table.department} = btrim(${table.department}) AND char_length(${table.department}) BETWEEN 1 AND 100)) AND (${table.graduationYear} IS NULL OR (${table.graduationYear} >= 1950 AND ${table.graduationYear} <= 2100))`,
    ),
  ],
);

export const teamMembers = pgTable(
  'team_members',
  {
    teamId: integer('team_id')
      .notNull()
      .references(() => projectTeams.id, { onDelete: 'cascade' }),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    role: teamMemberRoleEnum('role').notNull().default('member'),
    joinedAt: timestamp('joined_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    primaryKey({ name: 'team_members_pkey', columns: [table.teamId, table.userId] }),
    index('idx_team_members_user').on(table.userId),
  ],
);

export const teamApplications = pgTable(
  'team_applications',
  {
    id: serial('id').primaryKey(),
    teamId: integer('team_id')
      .notNull()
      .references(() => projectTeams.id, { onDelete: 'cascade' }),
    applicantId: integer('applicant_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    message: text('message').notNull(),
    skills: text('skills')
      .array()
      .notNull()
      .default(sql`ARRAY[]::text[]`),
    status: teamApplicationStatusEnum('status').notNull().default('pending'),
    reviewedById: integer('reviewed_by_id').references(() => users.id, { onDelete: 'restrict' }),
    reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    uniqueIndex('uq_team_applications_team_applicant').on(table.teamId, table.applicantId),
    index('idx_team_applications_applicant').on(table.applicantId, table.createdAt.desc()),
    index('idx_team_applications_team_status').on(table.teamId, table.status),
    check(
      'chk_team_applications_bounds',
      sql`char_length(btrim(${table.message})) BETWEEN 5 AND 1500 AND coalesce(array_length(${table.skills}, 1), 0) <= 15`,
    ),
  ],
);

export const documents = pgTable(
  'documents',
  {
    id: serial('id').primaryKey(),
    uploadedById: integer('uploaded_by_id')
      .notNull()
      .references(() => users.id, { onDelete: 'restrict' }),
    title: text('title').notNull(),
    description: text('description').notNull().default(''),
    category: documentCategoryEnum('category').notNull().default('other'),
    originalFilename: text('original_filename').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    sha256Hex: text('sha256_hex').notNull(),
    targetDepartment: text('target_department'),
    targetGraduationYear: integer('target_graduation_year'),
    targetRole: userRoleEnum('target_role'),
    communityId: integer('community_id').references(() => communities.id, { onDelete: 'set null' }),
    activityId: integer('activity_id').references(() => activities.id, { onDelete: 'set null' }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_documents_category_created').on(table.category, table.createdAt.desc()),
    index('idx_documents_target_dept_year').on(
      sql`lower(${table.targetDepartment})`,
      table.targetGraduationYear,
    ),
    index('idx_documents_target_role')
      .on(table.targetRole, table.createdAt.desc())
      .where(sql`${table.targetRole} IS NOT NULL`),
    index('idx_documents_community')
      .on(table.communityId)
      .where(sql`${table.communityId} IS NOT NULL`),
    index('idx_documents_activity')
      .on(table.activityId)
      .where(sql`${table.activityId} IS NOT NULL`),
    check('chk_documents_size_bytes', sql`${table.sizeBytes} >= 1 AND ${table.sizeBytes} <= 5242880`),
    check('chk_documents_sha256_hex', sql`${table.sha256Hex} ~ '^[0-9a-f]{64}$'`),
    check(
      'chk_documents_mime_allowlist',
      sql`${table.mimeType} IN ('application/pdf','image/png','image/jpeg','image/webp','application/vnd.openxmlformats-officedocument.wordprocessingml.document','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet','application/vnd.openxmlformats-officedocument.presentationml.presentation','text/plain','text/csv')`,
    ),
    check(
      'chk_documents_text_bounds',
      sql`${table.title} = btrim(${table.title}) AND char_length(${table.title}) BETWEEN 2 AND 160 AND char_length(${table.description}) <= 1000 AND ${table.originalFilename} = btrim(${table.originalFilename}) AND char_length(${table.originalFilename}) BETWEEN 1 AND 200`,
    ),
    check(
      'chk_documents_target_bounds',
      sql`(${table.targetDepartment} IS NULL OR (${table.targetDepartment} = btrim(${table.targetDepartment}) AND char_length(${table.targetDepartment}) BETWEEN 1 AND 100)) AND (${table.targetGraduationYear} IS NULL OR (${table.targetGraduationYear} >= 1950 AND ${table.targetGraduationYear} <= 2100))`,
    ),
    check(
      'chk_documents_target_role_valid',
      sql`${table.targetRole} IS NULL OR ${table.targetRole} IN ('student', 'organizer', 'faculty', 'admin')`,
    ),
  ],
);

export const documentBlobs = pgTable(
  'document_blobs',
  {
    documentId: integer('document_id')
      .primaryKey()
      .references(() => documents.id, { onDelete: 'cascade' }),
    data: bytea('data').notNull(),
  },
  (table) => [
    check(
      'chk_document_blobs_size_bytes',
      sql`octet_length(${table.data}) >= 1 AND octet_length(${table.data}) <= 5242880`,
    ),
  ],
);

export const notifications = pgTable(
  'notifications',
  {
    id: serial('id').primaryKey(),
    userId: integer('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    type: notificationTypeEnum('type').notNull(),
    title: text('title').notNull(),
    titleTe: text('title_te'),
    body: text('body').notNull(),
    bodyTe: text('body_te'),
    linkPath: text('link_path'),
    sourceType: text('source_type'),
    sourceId: text('source_id'),
    readAt: timestamp('read_at', { withTimezone: true }),
    archivedAt: timestamp('archived_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [
    index('idx_notifications_user_inbox').on(
      table.userId,
      table.archivedAt,
      table.readAt,
      table.createdAt.desc(),
    ),
    index('idx_notifications_user_type').on(table.userId, table.type, table.createdAt.desc()),
    check(
      'chk_notifications_text_bounds',
      sql`char_length(btrim(${table.title})) BETWEEN 1 AND 180 AND (${table.titleTe} IS NULL OR char_length(${table.titleTe}) <= 240) AND char_length(btrim(${table.body})) BETWEEN 1 AND 1000 AND (${table.bodyTe} IS NULL OR char_length(${table.bodyTe}) <= 1500) AND (${table.sourceType} IS NULL OR char_length(${table.sourceType}) <= 60) AND (${table.sourceId} IS NULL OR char_length(${table.sourceId}) <= 100)`,
    ),
    check(
      'chk_notifications_safe_link_path',
      sql`${table.linkPath} IS NULL OR (${table.linkPath} LIKE '/%' AND ${table.linkPath} NOT LIKE '//%' AND ${table.linkPath} NOT LIKE '/\\%' AND char_length(${table.linkPath}) <= 255)`,
    ),
  ],
);

export const announcementsRelations = relations(announcements, ({ one, many }) => ({
  author: one(users, { fields: [announcements.authorId], references: [users.id] }),
  reads: many(announcementReads),
}));

export const announcementReadsRelations = relations(announcementReads, ({ one }) => ({
  announcement: one(announcements, {
    fields: [announcementReads.announcementId],
    references: [announcements.id],
  }),
  user: one(users, { fields: [announcementReads.userId], references: [users.id] }),
}));

export const noticesRelations = relations(notices, ({ one, many }) => ({
  author: one(users, { fields: [notices.authorId], references: [users.id] }),
  acknowledgements: many(noticeAcknowledgements),
}));

export const noticeAcknowledgementsRelations = relations(noticeAcknowledgements, ({ one }) => ({
  notice: one(notices, {
    fields: [noticeAcknowledgements.noticeId],
    references: [notices.id],
  }),
  user: one(users, { fields: [noticeAcknowledgements.userId], references: [users.id] }),
}));

export const emergencyAlertsRelations = relations(emergencyAlerts, ({ one, many }) => ({
  createdBy: one(users, {
    fields: [emergencyAlerts.createdById],
    references: [users.id],
    relationName: 'alertCreator',
  }),
  resolvedBy: one(users, {
    fields: [emergencyAlerts.resolvedById],
    references: [users.id],
    relationName: 'alertResolver',
  }),
  acknowledgements: many(alertAcknowledgements),
}));

export const alertAcknowledgementsRelations = relations(alertAcknowledgements, ({ one }) => ({
  alert: one(emergencyAlerts, {
    fields: [alertAcknowledgements.alertId],
    references: [emergencyAlerts.id],
  }),
  user: one(users, { fields: [alertAcknowledgements.userId], references: [users.id] }),
}));

export const projectTeamsRelations = relations(projectTeams, ({ one, many }) => ({
  owner: one(users, {
    fields: [projectTeams.ownerId],
    references: [users.id],
    relationName: 'teamOwner',
  }),
  facultyMentor: one(users, {
    fields: [projectTeams.facultyMentorId],
    references: [users.id],
    relationName: 'teamFacultyMentor',
  }),
  members: many(teamMembers),
  applications: many(teamApplications),
}));

export const teamMembersRelations = relations(teamMembers, ({ one }) => ({
  team: one(projectTeams, { fields: [teamMembers.teamId], references: [projectTeams.id] }),
  user: one(users, { fields: [teamMembers.userId], references: [users.id] }),
}));

export const teamApplicationsRelations = relations(teamApplications, ({ one }) => ({
  team: one(projectTeams, { fields: [teamApplications.teamId], references: [projectTeams.id] }),
  applicant: one(users, {
    fields: [teamApplications.applicantId],
    references: [users.id],
    relationName: 'teamApplicant',
  }),
  reviewedBy: one(users, {
    fields: [teamApplications.reviewedById],
    references: [users.id],
    relationName: 'teamApplicationReviewer',
  }),
}));

export const documentsRelations = relations(documents, ({ one }) => ({
  uploadedBy: one(users, { fields: [documents.uploadedById], references: [users.id] }),
  community: one(communities, { fields: [documents.communityId], references: [communities.id] }),
  activity: one(activities, { fields: [documents.activityId], references: [activities.id] }),
  blob: one(documentBlobs, { fields: [documents.id], references: [documentBlobs.documentId] }),
}));

export const documentBlobsRelations = relations(documentBlobs, ({ one }) => ({
  document: one(documents, {
    fields: [documentBlobs.documentId],
    references: [documents.id],
  }),
}));

export const notificationsRelations = relations(notifications, ({ one }) => ({
  user: one(users, { fields: [notifications.userId], references: [users.id] }),
}));

export const registrationsRelations = relations(registrations, ({ one }) => ({
  activity: one(activities, {
    fields: [registrations.activityId],
    references: [activities.id],
  }),
  user: one(users, {
    fields: [registrations.userId],
    references: [users.id],
    relationName: 'registrationUser',
  }),
  attendanceMarkedBy: one(users, {
    fields: [registrations.attendanceMarkedById],
    references: [users.id],
    relationName: 'registrationAttendanceMarker',
  }),
}));
