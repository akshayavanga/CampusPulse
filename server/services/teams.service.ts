import {
  and,
  asc,
  count,
  desc,
  eq,
  ilike,
  inArray,
  or,
  sql,
  type SQL,
} from 'drizzle-orm';
import { db } from '../../src/db/index.ts';
import {
  projectTeams,
  teamApplications,
  teamMembers,
  users,
} from '../../src/db/schema.ts';
import { isPgUniqueViolation } from '../db/errors.ts';
import { AppError } from '../middleware/errorHandler.ts';
import { escapeLikePattern } from '../validators/admin.validators.ts';
import type {
  ApplyToTeamInput,
  CreateTeamInput,
  ListTeamsQuery,
  UpdateTeamInput,
} from '../validators/teams.validators.ts';
import { recordAuditEvent, type AuditRequestContext } from './audit.service.ts';
import { createNotificationsForUsers } from './notifications.service.ts';
import {
  canManageProjectTeam,
  canReviewTeamApplications,
  isAdmin,
  type PermissionSubject,
} from './permissions.ts';

export type TeamStatus = 'recruiting' | 'full' | 'closed';
export type TeamApplicationStatus = 'pending' | 'accepted' | 'rejected' | 'withdrawn';

export async function listTeams(subject: PermissionSubject, query: ListTeamsQuery) {
  if (query.scope === 'applications') {
    const apps = await db
      .select({
        id: teamApplications.id,
        teamId: teamApplications.teamId,
        teamTitle: projectTeams.title,
        teamStatus: projectTeams.status,
        message: teamApplications.message,
        skills: teamApplications.skills,
        status: teamApplications.status,
        createdAt: teamApplications.createdAt,
        reviewedAt: teamApplications.reviewedAt,
      })
      .from(teamApplications)
      .innerJoin(projectTeams, eq(teamApplications.teamId, projectTeams.id))
      .where(eq(teamApplications.applicantId, subject.id))
      .orderBy(desc(teamApplications.createdAt));

    return {
      teams: [],
      applications: apps.map((a) => ({
        id: a.id,
        teamId: a.teamId,
        teamTitle: a.teamTitle,
        teamStatus: a.teamStatus,
        message: a.message,
        skills: a.skills,
        status: a.status,
        createdAt: a.createdAt.toISOString(),
        reviewedAt: a.reviewedAt ? a.reviewedAt.toISOString() : null,
      })),
      pagination: { page: 1, pageSize: query.pageSize, total: apps.length, totalPages: apps.length ? 1 : 0 },
    };
  }

  const conditions: SQL[] = [];
  if (query.scope === 'mine') {
    conditions.push(
      or(
        eq(projectTeams.ownerId, subject.id),
        eq(projectTeams.facultyMentorId, subject.id),
        sql`EXISTS (
          SELECT 1 FROM ${teamMembers}
          WHERE ${teamMembers.teamId} = ${projectTeams.id}
            AND ${teamMembers.userId} = ${subject.id}
        )`,
      )!,
    );
  } else if (query.status !== 'all') {
    conditions.push(eq(projectTeams.status, query.status));
  }

  if (query.department?.trim()) {
    conditions.push(ilike(projectTeams.department, escapeLikePattern(query.department.trim())));
  }

  if (query.skill?.trim()) {
    const skillLower = query.skill.trim().toLowerCase();
    conditions.push(
      sql`EXISTS (
        SELECT 1 FROM unnest(${projectTeams.requiredSkills}) AS s
        WHERE position(${skillLower} IN lower(s)) > 0
      )`,
    );
  }

  if (query.search?.trim()) {
    const pattern = `%${escapeLikePattern(query.search.trim())}%`;
    conditions.push(or(ilike(projectTeams.title, pattern), ilike(projectTeams.description, pattern))!);
  }

  const whereClause = conditions.length > 0 ? and(...conditions) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [countRows, rows] = await Promise.all([
    db.select({ total: count() }).from(projectTeams).where(whereClause),
    db
      .select({
        team: projectTeams,
        ownerName: users.fullName,
        ownerDepartment: users.department,
      })
      .from(projectTeams)
      .innerJoin(users, eq(projectTeams.ownerId, users.id))
      .where(whereClause)
      .orderBy(desc(projectTeams.createdAt), desc(projectTeams.id))
      .limit(query.pageSize)
      .offset(offset),
  ]);

  const teamIds = rows.map((r) => r.team.id);
  const [memberCounts, myMemberships, myApps, pendingCounts] = await Promise.all([
    teamIds.length > 0
      ? db
          .select({ teamId: teamMembers.teamId, total: count() })
          .from(teamMembers)
          .where(inArray(teamMembers.teamId, teamIds))
          .groupBy(teamMembers.teamId)
      : Promise.resolve([]),
    teamIds.length > 0
      ? db
          .select({ teamId: teamMembers.teamId, role: teamMembers.role })
          .from(teamMembers)
          .where(and(inArray(teamMembers.teamId, teamIds), eq(teamMembers.userId, subject.id)))
      : Promise.resolve([]),
    teamIds.length > 0
      ? db
          .select({ teamId: teamApplications.teamId, status: teamApplications.status })
          .from(teamApplications)
          .where(and(inArray(teamApplications.teamId, teamIds), eq(teamApplications.applicantId, subject.id)))
      : Promise.resolve([]),
    teamIds.length > 0
      ? db
          .select({ teamId: teamApplications.teamId, total: count() })
          .from(teamApplications)
          .where(and(inArray(teamApplications.teamId, teamIds), eq(teamApplications.status, 'pending')))
          .groupBy(teamApplications.teamId)
      : Promise.resolve([]),
  ]);

  const memberCountMap = new Map(memberCounts.map((m) => [m.teamId, Number(m.total)]));
  const myRoleMap = new Map(myMemberships.map((m) => [m.teamId, m.role]));
  const myAppMap = new Map(myApps.map((a) => [a.teamId, a.status]));
  const pendingMap = new Map(pendingCounts.map((p) => [p.teamId, Number(p.total)]));

  const total = Number(countRows[0]?.total ?? 0);
  return {
    teams: rows.map((r) => {
      const canManage = canManageProjectTeam(subject, {
        ownerId: r.team.ownerId,
        facultyMentorId: r.team.facultyMentorId,
      });
      return {
        id: r.team.id,
        ownerId: r.team.ownerId,
        ownerName: r.ownerName,
        ownerDepartment: r.ownerDepartment ?? null,
        title: r.team.title,
        description: r.team.description,
        requiredSkills: r.team.requiredSkills,
        department: r.team.department ?? null,
        graduationYear: r.team.graduationYear ?? null,
        maxMembers: r.team.maxMembers,
        memberCount: memberCountMap.get(r.team.id) ?? 1,
        status: r.team.status,
        myRole: myRoleMap.get(r.team.id) ?? null,
        myApplicationStatus: myAppMap.get(r.team.id) ?? null,
        pendingApplicationsCount: canManage ? (pendingMap.get(r.team.id) ?? 0) : null,
        canManage,
        createdAt: r.team.createdAt.toISOString(),
        updatedAt: r.team.updatedAt.toISOString(),
      };
    }),
    applications: [],
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: total === 0 ? 0 : Math.ceil(total / query.pageSize),
    },
  };
}

export async function getTeamById(subject: PermissionSubject, teamId: number) {
  const [team] = await db
    .select()
    .from(projectTeams)
    .where(eq(projectTeams.id, teamId))
    .limit(1);
  if (!team) throw new AppError('Project team not found.', 404, 'TEAM_NOT_FOUND');

  const canManage = canReviewTeamApplications(subject, {
    ownerId: team.ownerId,
    facultyMentorId: team.facultyMentorId,
  });

  const [members, applications] = await Promise.all([
    db
      .select({
        userId: teamMembers.userId,
        role: teamMembers.role,
        joinedAt: teamMembers.joinedAt,
        fullName: users.fullName,
        department: users.department,
        graduationYear: users.graduationYear,
      })
      .from(teamMembers)
      .innerJoin(users, eq(teamMembers.userId, users.id))
      .where(eq(teamMembers.teamId, teamId))
      .orderBy(asc(teamMembers.role), asc(teamMembers.joinedAt)),
    canManage
      ? db
          .select({
            id: teamApplications.id,
            applicantId: teamApplications.applicantId,
            fullName: users.fullName,
            department: users.department,
            graduationYear: users.graduationYear,
            message: teamApplications.message,
            skills: teamApplications.skills,
            status: teamApplications.status,
            createdAt: teamApplications.createdAt,
            reviewedAt: teamApplications.reviewedAt,
          })
          .from(teamApplications)
          .innerJoin(users, eq(teamApplications.applicantId, users.id))
          .where(eq(teamApplications.teamId, teamId))
          .orderBy(asc(teamApplications.status), desc(teamApplications.createdAt))
      : Promise.resolve([]),
  ]);

  return {
    team: {
      id: team.id,
      ownerId: team.ownerId,
      title: team.title,
      description: team.description,
      requiredSkills: team.requiredSkills,
      department: team.department ?? null,
      graduationYear: team.graduationYear ?? null,
      maxMembers: team.maxMembers,
      memberCount: members.length,
      status: team.status,
      canManage,
      createdAt: team.createdAt.toISOString(),
      updatedAt: team.updatedAt.toISOString(),
    },
    members: members.map((m) => ({
      userId: m.userId,
      fullName: m.fullName,
      department: m.department ?? null,
      graduationYear: m.graduationYear ?? null,
      role: m.role,
      joinedAt: m.joinedAt.toISOString(),
    })),
    applications: applications.map((a) => ({
      id: a.id,
      applicantId: a.applicantId,
      fullName: a.fullName,
      department: a.department ?? null,
      graduationYear: a.graduationYear ?? null,
      message: a.message,
      skills: a.skills,
      status: a.status,
      createdAt: a.createdAt.toISOString(),
      reviewedAt: a.reviewedAt ? a.reviewedAt.toISOString() : null,
    })),
  };
}

export async function createTeam(
  actor: PermissionSubject,
  input: CreateTeamInput,
  auditCtx: AuditRequestContext,
) {
  return await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(projectTeams)
      .values({
        ownerId: actor.id,
        title: input.title,
        description: input.description,
        requiredSkills: input.requiredSkills,
        department: input.department ?? actor.department ?? null,
        graduationYear: input.graduationYear ?? actor.graduationYear ?? null,
        maxMembers: input.maxMembers,
        status: 'recruiting',
      })
      .returning();

    await tx.insert(teamMembers).values({
      teamId: created.id,
      userId: actor.id,
      role: 'lead',
    });

    await recordAuditEvent(tx, {
      actorUserId: actor.id,
      action: 'team.created',
      resourceType: 'team',
      resourceId: String(created.id),
      requestId: auditCtx.requestId,
      ipAddress: auditCtx.ipAddress,
      metadata: { maxMembers: created.maxMembers },
    });

    return {
      ...created,
      memberCount: 1,
      canManage: true,
      createdAt: created.createdAt.toISOString(),
      updatedAt: created.updatedAt.toISOString(),
    };
  });
}

export async function updateTeam(
  actor: PermissionSubject,
  teamId: number,
  input: UpdateTeamInput,
  auditCtx: AuditRequestContext,
) {
  return await db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(projectTeams)
      .where(eq(projectTeams.id, teamId))
      .for('update')
      .limit(1);
    if (!existing) throw new AppError('Project team not found.', 404, 'TEAM_NOT_FOUND');

    if (
      !canManageProjectTeam(actor, {
        ownerId: existing.ownerId,
        facultyMentorId: existing.facultyMentorId,
      }) &&
      !isAdmin(actor)
    ) {
      throw new AppError('You do not have permission to edit this team.', 403, 'TEAM_MANAGE_FORBIDDEN');
    }

    const [{ total: currentMembers }] = await tx
      .select({ total: count() })
      .from(teamMembers)
      .where(eq(teamMembers.teamId, teamId));

    const nextMax = input.maxMembers ?? existing.maxMembers;
    if (nextMax < Number(currentMembers)) {
      throw new AppError(
        `Team already has ${currentMembers} members; maxMembers cannot be lower.`,
        409,
        'MAX_MEMBERS_TOO_LOW',
      );
    }

    const [updated] = await tx
      .update(projectTeams)
      .set({
        title: input.title ?? existing.title,
        description: input.description ?? existing.description,
        requiredSkills: input.requiredSkills ?? existing.requiredSkills,
        department: input.department !== undefined ? input.department : existing.department,
        graduationYear:
          input.graduationYear !== undefined ? input.graduationYear : existing.graduationYear,
        maxMembers: nextMax,
        status: input.status ?? existing.status,
        updatedAt: new Date(),
      })
      .where(eq(projectTeams.id, teamId))
      .returning();

    if (input.status === 'closed' && existing.status !== 'closed') {
      await recordAuditEvent(tx, {
        actorUserId: actor.id,
        action: 'team.closed',
        resourceType: 'team',
        resourceId: String(updated.id),
        requestId: auditCtx.requestId,
        ipAddress: auditCtx.ipAddress,
      });
    }

    return updated;
  });
}

export async function applyToTeam(
  actor: PermissionSubject,
  teamId: number,
  input: ApplyToTeamInput,
) {
  try {
    return await db.transaction(async (tx) => {
      const [team] = await tx
        .select()
        .from(projectTeams)
        .where(eq(projectTeams.id, teamId))
        .limit(1);
      if (!team) throw new AppError('Project team not found.', 404, 'TEAM_NOT_FOUND');

      if (team.status !== 'recruiting') {
        throw new AppError('This team is not currently recruiting.', 409, 'TEAM_NOT_RECRUITING');
      }

      const [member] = await tx
        .select()
        .from(teamMembers)
        .where(and(eq(teamMembers.teamId, teamId), eq(teamMembers.userId, actor.id)))
        .limit(1);
      if (member) {
        throw new AppError('You are already a member of this team.', 409, 'ALREADY_MEMBER');
      }

      const [existingApp] = await tx
        .select()
        .from(teamApplications)
        .where(and(eq(teamApplications.teamId, teamId), eq(teamApplications.applicantId, actor.id)))
        .limit(1);

      let application;
      if (existingApp) {
        if (existingApp.status !== 'withdrawn') {
          throw new AppError('You have already applied to this team.', 409, 'ALREADY_APPLIED');
        }
        const [reopened] = await tx
          .update(teamApplications)
          .set({
            message: input.message,
            skills: input.skills,
            status: 'pending',
            reviewedById: null,
            reviewedAt: null,
          })
          .where(eq(teamApplications.id, existingApp.id))
          .returning();
        application = reopened;
      } else {
        const [created] = await tx
          .insert(teamApplications)
          .values({
            teamId,
            applicantId: actor.id,
            message: input.message,
            skills: input.skills,
            status: 'pending',
          })
          .returning();
        application = created;
      }

      await createNotificationsForUsers(tx, [team.ownerId], {
        type: 'team',
        title: `New application for ${team.title}`,
        body: 'Review the applicant pitch and skills on the Teams page.',
        linkPath: `/teams?id=${teamId}`,
        sourceType: 'team_application',
        sourceId: application.id,
        excludeUserId: actor.id,
      });

      return {
        id: application.id,
        teamId,
        status: application.status,
        createdAt: application.createdAt.toISOString(),
      };
    });
  } catch (error) {
    if (error instanceof AppError) throw error;
    if (isPgUniqueViolation(error)) {
      throw new AppError('You have already applied to this team.', 409, 'ALREADY_APPLIED');
    }
    throw error;
  }
}

export async function withdrawTeamApplication(actor: PermissionSubject, teamId: number) {
  const [updated] = await db
    .update(teamApplications)
    .set({ status: 'withdrawn' })
    .where(
      and(
        eq(teamApplications.teamId, teamId),
        eq(teamApplications.applicantId, actor.id),
        eq(teamApplications.status, 'pending'),
      ),
    )
    .returning();

  if (!updated) {
    throw new AppError('No pending application found to withdraw.', 404, 'APPLICATION_NOT_FOUND');
  }
  return { id: updated.id, teamId, status: updated.status };
}

export async function reviewTeamApplication(
  actor: PermissionSubject,
  teamId: number,
  applicationId: number,
  decision: 'accepted' | 'rejected',
) {
  return await db.transaction(async (tx) => {
    const [team] = await tx
      .select()
      .from(projectTeams)
      .where(eq(projectTeams.id, teamId))
      .for('update')
      .limit(1);
    if (!team) throw new AppError('Project team not found.', 404, 'TEAM_NOT_FOUND');

    if (
      !canReviewTeamApplications(actor, {
        ownerId: team.ownerId,
        facultyMentorId: team.facultyMentorId,
      })
    ) {
      throw new AppError('You do not have permission to review applications for this team.', 403, 'FORBIDDEN');
    }

    const [app] = await tx
      .select()
      .from(teamApplications)
      .where(and(eq(teamApplications.id, applicationId), eq(teamApplications.teamId, teamId)))
      .limit(1);
    if (!app) throw new AppError('Application not found.', 404, 'APPLICATION_NOT_FOUND');
    if (app.status !== 'pending') {
      throw new AppError('Only pending applications can be reviewed.', 409, 'APPLICATION_ALREADY_REVIEWED');
    }

    let nextTeamStatus = team.status;
    if (decision === 'accepted') {
      const [{ total: currentMembers }] = await tx
        .select({ total: count() })
        .from(teamMembers)
        .where(eq(teamMembers.teamId, teamId));

      if (Number(currentMembers) >= team.maxMembers) {
        throw new AppError('This team has reached its maximum member capacity.', 409, 'TEAM_FULL');
      }

      await tx
        .insert(teamMembers)
        .values({ teamId, userId: app.applicantId, role: 'member' })
        .onConflictDoNothing();

      if (Number(currentMembers) + 1 >= team.maxMembers) {
        nextTeamStatus = 'full';
        await tx
          .update(projectTeams)
          .set({ status: 'full', updatedAt: new Date() })
          .where(eq(projectTeams.id, teamId));
      }
    }

    const [updated] = await tx
      .update(teamApplications)
      .set({
        status: decision,
        reviewedById: actor.id,
        reviewedAt: new Date(),
      })
      .where(eq(teamApplications.id, applicationId))
      .returning();

    await createNotificationsForUsers(tx, [app.applicantId], {
      type: 'team',
      title:
        decision === 'accepted'
          ? `Welcome to ${team.title}!`
          : `Application update: ${team.title}`,
      body:
        decision === 'accepted'
          ? 'Your application was accepted and you are now a team member.'
          : 'Your application to this team was not accepted.',
      linkPath: `/teams?id=${teamId}`,
      sourceType: 'team_application',
      sourceId: updated.id,
      excludeUserId: actor.id,
    });

    return {
      applicationId: updated.id,
      teamId,
      status: updated.status,
      teamStatus: nextTeamStatus,
    };
  });
}
