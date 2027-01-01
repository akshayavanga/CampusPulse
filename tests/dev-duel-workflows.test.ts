import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import type { Server } from 'node:http';
import { after, before, describe, it } from 'node:test';
import { eq } from 'drizzle-orm';

process.env['NODE_ENV'] = 'test';

const { createApp } = await import('../server/app.ts');
const { escapeCsvCell } = await import('../server/services/events.service.ts');
const { hashPassword } = await import('../server/services/password.service.ts');
const { db, pool } = await import('../src/db/index.ts');
const {
  activities,
  communities,
  notifications,
  projectTeams,
  users,
} = await import('../src/db/schema.ts');

const runTag = crypto.randomBytes(5).toString('hex');
const pw = `TestPass!${runTag}`;

interface AuthActor {
  id: number;
  email: string;
  token: string;
  role: 'student' | 'organizer' | 'faculty' | 'admin';
}

let server: Server;
let baseUrl = '';
let admin: AuthActor;
let faculty: AuthActor;
let organizer: AuthActor;
let studentA: AuthActor;
let studentB: AuthActor;
let studentC: AuthActor;
let createdCommunityIds: number[] = [];
let createdTeamIds: number[] = [];
let createdEventIds: number[] = [];

async function api<T = Record<string, any>>(
  path: string,
  init: RequestInit & { token?: string } = {},
): Promise<{ status: number; body: T; text: string; headers: Headers }> {
  const { token, headers: rawHeaders, ...rest } = init;
  const headers = new Headers(rawHeaders);
  if (typeof rest.body === 'string' && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }
  if (token) headers.set('Authorization', `Bearer ${token}`);
  const response = await fetch(`${baseUrl}${path}`, { ...rest, headers });
  const text = await response.text();
  let body = {} as T;
  try {
    body = JSON.parse(text) as T;
  } catch {
    // CSV or plain text
  }
  return { status: response.status, body, text, headers: response.headers };
}

async function seedActor(role: AuthActor['role'], name: string, dept = 'CSE'): Promise<AuthActor> {
  const email = `${role}.${name.toLowerCase()}.${runTag}@campuspulse-test.edu`;
  const passwordHash = await hashPassword(pw);
  const [row] = await db
    .insert(users)
    .values({
      email,
      fullName: `${name} (${role})`,
      department: dept,
      graduationYear: 2027,
      passwordHash,
      role,
      isActive: true,
    })
    .returning();

  const loginRes = await api<{ token: string }>('/api/auth/login', {
    method: 'POST',
    body: JSON.stringify({ email, password: pw }),
  });
  assert.equal(loginRes.status, 200, `Login failed for ${email}`);
  return { id: row.id, email, token: loginRes.body.token, role };
}

before(async () => {
  const app = createApp();
  await new Promise<void>((resolve) => {
    server = app.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      if (addr && typeof addr === 'object') baseUrl = `http://127.0.0.1:${addr.port}`;
      resolve();
    });
  });

  admin = await seedActor('admin', 'Admin');
  faculty = await seedActor('faculty', 'Faculty');
  organizer = await seedActor('organizer', 'Organizer');
  studentA = await seedActor('student', 'StudentA');
  studentB = await seedActor('student', 'StudentB');
  studentC = await seedActor('student', 'StudentC');
});

after(async () => {
  try {
    for (const id of createdEventIds) {
      await db.delete(activities).where(eq(activities.id, id));
    }
    for (const id of createdCommunityIds) {
      await db.delete(communities).where(eq(communities.id, id));
    }
    for (const id of createdTeamIds) {
      await db.delete(projectTeams).where(eq(projectTeams.id, id));
    }
    server?.close();
    await pool.end();
  } catch {
    // Best-effort cleanup
  }
});

describe('Dev Duel — End-to-End Workflows & RBAC', () => {
  it('escapes formula injection in CSV export cells', () => {
    assert.equal(escapeCsvCell('=cmd|"/C calc"!A0'), `"'=cmd|""/C calc""!A0"`);
    assert.equal(escapeCsvCell('+SUM(A1:A2)'), `'+SUM(A1:A2)`);
    assert.equal(escapeCsvCell('Alice, Bob'), '"Alice, Bob"');
    assert.equal(escapeCsvCell('Normal Name'), 'Normal Name');
  });

  it('hides Overview/DB/Schema diagnostics from non-admins in API', async () => {
    const pubHealth = await api('/api/health');
    assert.equal(pubHealth.status, 200);
    assert.equal(pubHealth.body.database.databaseName, undefined);
    assert.equal(pubHealth.body.database.serverVersion, undefined);
    assert.equal(pubHealth.body.api.nodeVersion, undefined);

    for (const path of ['/api/health/schema', '/api/health/db']) {
      assert.equal((await api(path)).status, 401);
      assert.equal((await api(path, { token: studentA.token })).status, 403);
      assert.equal((await api(path, { token: organizer.token })).status, 403);
      assert.equal((await api(path, { token: faculty.token })).status, 403);
      assert.equal((await api(path, { token: admin.token })).status, 200);
    }
  });

  it('completes club propose -> approve -> join -> post -> member mgmt lifecycle', async () => {
    // Student proposes a club -> pending
    const createRes = await api('/api/communities', {
      method: 'POST',
      token: studentA.token,
      body: JSON.stringify({
        name: `Robotics Club ${runTag}`,
        category: 'Technical',
        description: 'Building autonomous robots.',
        isPublic: true,
      }),
    });
    assert.equal(createRes.status, 201);
    const clubId = createRes.body.community.id as number;
    createdCommunityIds.push(clubId);
    assert.equal(createRes.body.community.approvalStatus, 'pending');
    assert.equal(createRes.body.community.myRole, 'lead');

    // Pending club hidden from Student B discover list
    const discoverBefore = await api('/api/communities?approvalStatus=approved', {
      token: studentB.token,
    });
    assert.equal(
      discoverBefore.body.communities.some((c: any) => c.id === clubId),
      false,
    );

    // Student cannot approve own club
    const selfReview = await api(`/api/communities/${clubId}/review`, {
      method: 'POST',
      token: studentA.token,
      body: JSON.stringify({ decision: 'approved' }),
    });
    assert.equal(selfReview.status, 403);

    // Last lead cannot leave
    const leaveLast = await api(`/api/communities/${clubId}/leave`, {
      method: 'DELETE',
      token: studentA.token,
    });
    assert.equal(leaveLast.status, 409);

    // Faculty approves the club
    const approveRes = await api(`/api/communities/${clubId}/review`, {
      method: 'POST',
      token: faculty.token,
      body: JSON.stringify({ decision: 'approved', reviewNote: 'Great initiative!' }),
    });
    assert.equal(approveRes.status, 200);
    assert.equal(approveRes.body.community.approvalStatus, 'approved');

    // Proposer got notified
    const notifs = await db
      .select()
      .from(notifications)
      .where(eq(notifications.userId, studentA.id));
    assert.ok(notifs.some((n) => n.title.includes('Club approved')));

    // Student B joins club
    const joinRes = await api(`/api/communities/${clubId}/join`, {
      method: 'POST',
      token: studentB.token,
    });
    assert.equal(joinRes.status, 200);
    assert.equal(joinRes.body.memberCount, 2);

    // Regular member cannot post
    const badPost = await api(`/api/communities/${clubId}/posts`, {
      method: 'POST',
      token: studentB.token,
      body: JSON.stringify({ title: 'Unauthorized', body: 'Should fail here.' }),
    });
    assert.equal(badPost.status, 403);

    // Lead creates a post and Student B sees it
    const goodPost = await api(`/api/communities/${clubId}/posts`, {
      method: 'POST',
      token: studentA.token,
      body: JSON.stringify({ title: 'Kickoff Meeting', body: 'Friday at 4 PM in Lab 3.', isPinned: true }),
    });
    assert.equal(goodPost.status, 201);
    const postsRes = await api(`/api/communities/${clubId}/posts`, { token: studentB.token });
    assert.equal(postsRes.status, 200);
    assert.equal(postsRes.body.posts.length, 1);

    // Lead promotes Student B to moderator and removes Student B
    const promoteRes = await api(`/api/communities/${clubId}/members/${studentB.id}`, {
      method: 'PATCH',
      token: studentA.token,
      body: JSON.stringify({ role: 'moderator' }),
    });
    assert.equal(promoteRes.status, 200);
    assert.equal(promoteRes.body.clubRole, 'moderator');

    const removeRes = await api(`/api/communities/${clubId}/members/${studentB.id}`, {
      method: 'DELETE',
      token: studentA.token,
    });
    assert.equal(removeRes.status, 200);
  });

  it('completes event create -> concurrent registration/waitlist -> cancel promote -> attendance -> CSV', async () => {
    // Organizer creates an approved club
    const clubRes = await api('/api/communities', {
      method: 'POST',
      token: admin.token,
      body: JSON.stringify({
        name: `Coding Society ${runTag}`,
        category: 'Technical',
        description: 'Official coding events.',
      }),
    });
    assert.equal(clubRes.status, 201);
    const clubId = clubRes.body.community.id as number;
    createdCommunityIds.push(clubId);

    // Add organizer as lead of that club
    await api(`/api/communities/${clubId}/join`, { method: 'POST', token: organizer.token });
    await api(`/api/communities/${clubId}/members/${organizer.id}`, {
      method: 'PATCH',
      token: admin.token,
      body: JSON.stringify({ role: 'lead' }),
    });

    const start = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000).toISOString();
    const end = new Date(Date.now() + 2 * 24 * 60 * 60 * 1000 + 2 * 60 * 60 * 1000).toISOString();

    const evRes = await api('/api/events', {
      method: 'POST',
      token: organizer.token,
      body: JSON.stringify({
        communityId: clubId,
        title: `Dev Duel Bootcamp ${runTag}`,
        description: 'Hands-on session.',
        location: 'Hall A',
        startsAt: start,
        endsAt: end,
        capacity: 1,
        status: 'published',
      }),
    });
    assert.equal(evRes.status, 201);
    const eventId = evRes.body.event.id as number;
    createdEventIds.push(eventId);

    // Student A and Student B register concurrently for 1 seat
    const [regA, regB] = await Promise.all([
      api(`/api/events/${eventId}/register`, { method: 'POST', token: studentA.token }),
      api(`/api/events/${eventId}/register`, { method: 'POST', token: studentB.token }),
    ]);
    assert.equal(regA.status, 200);
    assert.equal(regB.status, 200);
    const statuses = [regA.body.status, regB.body.status].sort();
    assert.deepEqual(statuses, ['registered', 'waitlisted']);

    const seatedActor = regA.body.status === 'registered' ? studentA : studentB;
    const waitActor = regA.body.status === 'registered' ? studentB : studentA;

    // Seated student cancels -> waitlisted student promoted
    const cancelRes = await api(`/api/events/${eventId}/register`, {
      method: 'DELETE',
      token: seatedActor.token,
    });
    assert.equal(cancelRes.status, 200);
    assert.equal(cancelRes.body.promotedUserId, waitActor.id);

    // Non-organizer cannot view participants or export CSV
    assert.equal(
      (await api(`/api/events/${eventId}/registrations`, { token: studentC.token })).status,
      403,
    );
    assert.equal(
      (await api(`/api/events/${eventId}/registrations/export`, { token: studentC.token })).status,
      403,
    );

    // Organizer views participants & marks attendance
    const roster = await api(`/api/events/${eventId}/registrations`, { token: organizer.token });
    assert.equal(roster.status, 200);

    const attRes = await api(`/api/events/${eventId}/registrations/${waitActor.id}/attendance`, {
      method: 'PATCH',
      token: organizer.token,
      body: JSON.stringify({ status: 'attended' }),
    });
    assert.equal(attRes.status, 200);
    assert.equal(attRes.body.status, 'attended');

    // Organizer exports CSV
    const csvRes = await api(`/api/events/${eventId}/registrations/export`, {
      token: organizer.token,
    });
    assert.equal(csvRes.status, 200);
    assert.match(csvRes.headers.get('content-type') ?? '', /text\/csv/);
    assert.match(csvRes.text, /Full Name,Email/);
    assert.match(csvRes.text, new RegExp(waitActor.email));
    assert.match(csvRes.text, /attended/);
  });

  it('completes team create -> skill filter -> apply -> accept fills team', async () => {
    const teamRes = await api('/api/teams', {
      method: 'POST',
      token: studentA.token,
      body: JSON.stringify({
        title: `CampusNav ${runTag}`,
        description: 'Building indoor campus navigation for Dev Duel.',
        requiredSkills: ['React', 'PostgreSQL'],
        maxMembers: 2,
      }),
    });
    assert.equal(teamRes.status, 201);
    const teamId = teamRes.body.team.id as number;
    createdTeamIds.push(teamId);

    const searchRes = await api('/api/teams?skill=react', { token: studentB.token });
    assert.equal(searchRes.status, 200);
    assert.ok(searchRes.body.teams.some((t: any) => t.id === teamId));

    const applyRes = await api(`/api/teams/${teamId}/apply`, {
      method: 'POST',
      token: studentB.token,
      body: JSON.stringify({
        message: 'I love React and Postgres and can build the map view.',
        skills: ['React', 'TypeScript'],
      }),
    });
    assert.equal(applyRes.status, 201);
    const appId = applyRes.body.application.id as number;

    const acceptRes = await api(`/api/teams/${teamId}/applications/${appId}`, {
      method: 'PATCH',
      token: studentA.token,
      body: JSON.stringify({ decision: 'accepted' }),
    });
    assert.equal(acceptRes.status, 200);
    assert.equal(acceptRes.body.teamStatus, 'full');

    // Student C cannot apply to full team
    const fullApply = await api(`/api/teams/${teamId}/apply`, {
      method: 'POST',
      token: studentC.token,
      body: JSON.stringify({
        message: 'Would love to join if there is space.',
        skills: ['Figma'],
      }),
    });
    assert.equal(fullApply.status, 409);
  });
});
