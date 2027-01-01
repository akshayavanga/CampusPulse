import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  Plus,
  RefreshCw,
  Search,
  UsersRound,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  applyToTeam,
  createTeam,
  fetchTeamDetail,
  fetchTeams,
  reviewTeamApplication,
  updateTeamStatus,
  withdrawTeamApplication,
  type MyTeamApplicationItem,
  type TeamItem,
} from '../../services/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Badge, type BadgeVariant } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { InputField, TextareaField } from '../ui/FormField.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

const TEAM_STATUS_BADGE: Record<string, BadgeVariant> = {
  recruiting: 'success',
  full: 'warning',
  closed: 'neutral',
};

const APP_STATUS_BADGE: Record<string, BadgeVariant> = {
  pending: 'warning',
  accepted: 'success',
  rejected: 'danger',
  withdrawn: 'neutral',
};

type PendingTeamConfirm =
  | { kind: 'withdraw'; teamId: number; teamTitle: string }
  | { kind: 'close'; teamId: number; teamTitle: string };

export function TeamsView() {
  const { token } = useAuth();
  const { t } = useI18n();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'discover' | 'mine' | 'applications'>('discover');
  const [skillFilter, setSkillFilter] = useState('');
  const [searchDraft, setSearchDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [teams, setTeams] = useState<TeamItem[]>([]);
  const [myApps, setMyApps] = useState<MyTeamApplicationItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  // Create team modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [skillsInput, setSkillsInput] = useState('');
  const [maxMembers, setMaxMembers] = useState(4);
  const [formError, setFormError] = useState<string | null>(null);

  // Apply modal
  const [applyTarget, setApplyTarget] = useState<TeamItem | null>(null);
  const [pitch, setPitch] = useState('');
  const [mySkillsInput, setMySkillsInput] = useState('');
  const [applying, setApplying] = useState(false);
  const [applyError, setApplyError] = useState<string | null>(null);

  // Team detail & applicants modal
  const [detailTeamId, setDetailTeamId] = useState<number | null>(null);
  const [detailData, setDetailData] = useState<Awaited<ReturnType<typeof fetchTeamDetail>> | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);

  // Confirmation dialog
  const [confirmState, setConfirmState] = useState<PendingTeamConfirm | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const hasFilters = Boolean(skillFilter.trim() || searchQuery);

  const loadData = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchTeams(token, {
        scope: tab,
        status: tab === 'discover' ? 'recruiting' : 'all',
        skill: skillFilter.trim() || undefined,
        search: searchQuery || undefined,
        page,
        pageSize: 20,
      });
      setTeams(data.teams);
      setMyApps(data.applications);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
    } finally {
      setLoading(false);
    }
  }, [token, tab, skillFilter, searchQuery, page, t.status.error]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const openDetail = async (teamId: number) => {
    if (!token) return;
    setDetailTeamId(teamId);
    setDetailLoading(true);
    try {
      const data = await fetchTeamDetail(token, teamId);
      setDetailData(data);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setDetailLoading(false);
    }
  };

  const parseSkills = (raw: string) =>
    raw
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .slice(0, 15);

  const clearFilters = () => {
    setSkillFilter('');
    setSearchDraft('');
    setSearchQuery('');
    setPage(1);
  };

  const handleCreateTeam = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setFormError(null);
    if (title.trim().length < 3 || description.trim().length < 10) {
      setFormError('Title must be at least 3 chars and description at least 10 chars.');
      return;
    }
    setCreating(true);
    try {
      await createTeam(token, {
        title: title.trim(),
        description: description.trim(),
        requiredSkills: parseSkills(skillsInput),
        maxMembers,
      });
      showToast('Team created and open for applications.', 'success');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setSkillsInput('');
      setMaxMembers(4);
      setFormError(null);
      setTab('mine');
      await loadData();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.status.error);
    } finally {
      setCreating(false);
    }
  };

  const handleApply = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !applyTarget) return;
    setApplyError(null);
    if (pitch.trim().length < 5) {
      setApplyError('Please write a short pitch (at least 5 characters).');
      return;
    }
    setApplying(true);
    try {
      await applyToTeam(token, applyTarget.id, {
        message: pitch.trim(),
        skills: parseSkills(mySkillsInput),
      });
      showToast('Application submitted!', 'success');
      setApplyTarget(null);
      setPitch('');
      setMySkillsInput('');
      setApplyError(null);
      await loadData();
    } catch (err) {
      setApplyError(err instanceof Error ? err.message : t.status.error);
    } finally {
      setApplying(false);
    }
  };

  const handleReviewApp = async (applicationId: number, decision: 'accepted' | 'rejected') => {
    if (!token || !detailTeamId) return;
    try {
      await reviewTeamApplication(token, detailTeamId, applicationId, decision);
      showToast(`Application ${decision}.`, 'success');
      await openDetail(detailTeamId);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    }
  };

  const handleConfirm = async () => {
    if (!token || !confirmState) return;
    setConfirmLoading(true);
    try {
      if (confirmState.kind === 'withdraw') {
        await withdrawTeamApplication(token, confirmState.teamId);
        showToast('Application withdrawn.', 'success');
      } else {
        await updateTeamStatus(token, confirmState.teamId, 'closed');
        showToast('Team closed to new applications.', 'success');
        setDetailTeamId(null);
      }
      setConfirmState(null);
      await loadData();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
      setConfirmState(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  return (
    <div className="animate-cp-fade-in space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            Collaboration &amp; Recruitment
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.modules.teams.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.teams.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadData()}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            {t.actions.refresh}
          </Button>
          <Button
            size="sm"
            onClick={() => {
              setFormError(null);
              setCreateOpen(true);
            }}
            leftIcon={<Plus className="h-3.5 w-3.5" />}
          >
            Create Team
          </Button>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Teams view"
          className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1"
        >
          {[
            { key: 'discover' as const, label: t.modules.teams.openTeams },
            { key: 'mine' as const, label: t.modules.teams.myTeams },
            { key: 'applications' as const, label: t.modules.teams.myApplications },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              role="tab"
              aria-selected={tab === item.key}
              onClick={() => {
                setTab(item.key);
                setPage(1);
              }}
              className={`rounded-lg px-3.5 py-1.5 text-xs font-medium transition-all whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
                tab === item.key
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                  : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
              }`}
            >
              {item.label}
            </button>
          ))}
        </div>

        {tab !== 'applications' && (
          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              aria-label="Filter by required skill"
              value={skillFilter}
              onChange={(e) => {
                setSkillFilter(e.target.value);
                setPage(1);
              }}
              placeholder="Filter skill (e.g. React)"
              className="h-9 w-40 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
            />
            <form
              onSubmit={(e) => {
                e.preventDefault();
                setSearchQuery(searchDraft.trim());
                setPage(1);
              }}
              className="relative"
            >
              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-[var(--text-muted)]" />
              <input
                type="search"
                aria-label="Search teams"
                value={searchDraft}
                onChange={(e) => setSearchDraft(e.target.value)}
                placeholder="Search teams..."
                className="h-9 w-44 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
              />
            </form>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters} leftIcon={<X className="h-3.5 w-3.5" />}>
                {t.actions.clearFilters}
              </Button>
            )}
          </div>
        )}
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
          ))}
        </div>
      ) : tab === 'applications' ? (
        myApps.length === 0 ? (
          <Card padding="md">
            <EmptyState
              icon={<UsersRound className="h-5 w-5" />}
              title={t.status.empty}
              description="You have not applied to any project teams yet."
              action={
                <Button size="sm" onClick={() => setTab('discover')}>
                  Explore Open Teams
                </Button>
              }
            />
          </Card>
        ) : (
          <div className="space-y-3">
            {myApps.map((app) => (
              <Card key={app.id} padding="md" className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                <div>
                  <div className="flex flex-wrap items-center gap-2">
                    <h2 className="text-sm font-semibold text-[var(--text-primary)]">{app.teamTitle}</h2>
                    <Badge variant={APP_STATUS_BADGE[app.status] ?? 'neutral'} className="capitalize">
                      {t.status[app.status]}
                    </Badge>
                  </div>
                  <p className="mt-1 text-xs text-[var(--text-secondary)]">{app.message}</p>
                  {app.skills.length > 0 && (
                    <div className="mt-2 flex flex-wrap gap-1.5">
                      {app.skills.map((s) => (
                        <Badge key={s} variant="neutral">
                          {s}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
                    Applied {formatDateTime(app.createdAt)}
                  </p>
                </div>
                {app.status === 'pending' && (
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() =>
                      setConfirmState({ kind: 'withdraw', teamId: app.teamId, teamTitle: app.teamTitle })
                    }
                  >
                    {t.actions.withdraw}
                  </Button>
                )}
              </Card>
            ))}
          </div>
        )
      ) : teams.length === 0 ? (
        <Card padding="md">
          <EmptyState
            icon={<UsersRound className="h-5 w-5" />}
            title={hasFilters ? 'No matching teams' : t.status.empty}
            description={
              hasFilters ? 'Try a different skill keyword or clear filters.' : t.modules.teams.empty
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  {t.actions.clearFilters}
                </Button>
              ) : (
                <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  Create Team
                </Button>
              )
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {teams.map((team) => {
            const fillPct = Math.min(100, Math.round((team.memberCount / team.maxMembers) * 100));
            return (
              <Card
                key={team.id}
                padding="md"
                className="flex flex-col justify-between gap-4 transition-all duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-card-hover)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <Badge variant={TEAM_STATUS_BADGE[team.status] ?? 'neutral'} className="capitalize">
                      {t.status[team.status]}
                    </Badge>
                    <span className="text-xs text-[var(--text-muted)] tabular-nums">
                      {team.memberCount} / {team.maxMembers} members
                    </span>
                  </div>
                  <h2 className="mt-2.5 text-base font-semibold text-[var(--text-primary)]">{team.title}</h2>
                  <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {team.description}
                  </p>
                  {team.requiredSkills.length > 0 && (
                    <div className="mt-3 flex flex-wrap gap-1.5">
                      {team.requiredSkills.map((skill) => (
                        <Badge key={skill} variant="neutral">
                          {skill}
                        </Badge>
                      ))}
                    </div>
                  )}
                  <div className="mt-3 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                    <div
                      className={`h-full rounded-full ${fillPct >= 100 ? 'bg-amber-500' : 'bg-[var(--accent)]'}`}
                      style={{ width: `${fillPct}%` }}
                    />
                  </div>
                  <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                    Lead: {team.ownerName}
                    {team.department ? ` · ${team.department}` : ''}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                  <Button variant="secondary" size="sm" onClick={() => void openDetail(team.id)}>
                    {team.canManage
                      ? `Manage (${team.pendingApplicationsCount ?? 0} pending)`
                      : 'View Team'}
                  </Button>
                  {!team.myRole &&
                    team.status === 'recruiting' &&
                    (!team.myApplicationStatus || team.myApplicationStatus === 'withdrawn') && (
                      <Button
                        size="sm"
                        onClick={() => {
                          setApplyError(null);
                          setApplyTarget(team);
                        }}
                      >
                        {t.actions.apply}
                      </Button>
                    )}
                  {team.myApplicationStatus && team.myApplicationStatus !== 'withdrawn' && (
                    <Badge variant={APP_STATUS_BADGE[team.myApplicationStatus] ?? 'neutral'} className="capitalize">
                      {t.status[team.myApplicationStatus]}
                    </Badge>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {tab !== 'applications' && (
        <Pagination pagination={pagination} onPageChange={setPage} disabled={loading} itemLabel="teams" />
      )}

      {/* Create Team Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Project / Hackathon Team"
        description="Find teammates by skills without spamming campus WhatsApp groups."
      >
        <form onSubmit={(e) => void handleCreateTeam(e)} className="space-y-4">
          {formError && (
            <div role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {formError}
            </div>
          )}
          <InputField
            id="team-title"
            label="Team / Project title"
            required
            minLength={3}
            maxLength={140}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Dev Duel — Smart Campus Navigation"
          />
          <TextareaField
            id="team-description"
            label="Description"
            required
            minLength={10}
            maxLength={3000}
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What are you building and what roles are open?"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <InputField
              id="team-skills"
              label="Required skills"
              value={skillsInput}
              onChange={(e) => setSkillsInput(e.target.value)}
              placeholder="React, PostgreSQL, UI/UX"
              hint="Comma-separated, up to 15 skills."
            />
            <InputField
              id="team-max-members"
              label="Max members (2–12)"
              type="number"
              min={2}
              max={12}
              value={maxMembers}
              onChange={(e) => setMaxMembers(Number(e.target.value))}
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              {t.actions.cancel}
            </Button>
            <Button type="submit" size="sm" loading={creating}>
              Create Team
            </Button>
          </div>
        </form>
      </Modal>

      {/* Apply Modal */}
      <Modal
        open={applyTarget !== null}
        onClose={() => setApplyTarget(null)}
        title={applyTarget ? `Apply to ${applyTarget.title}` : ''}
        description="Share a short pitch and your relevant skills."
      >
        <form onSubmit={(e) => void handleApply(e)} className="space-y-4">
          {applyError && (
            <div role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {applyError}
            </div>
          )}
          <TextareaField
            id="apply-pitch"
            label="Your pitch"
            required
            minLength={5}
            maxLength={1500}
            rows={3}
            value={pitch}
            onChange={(e) => setPitch(e.target.value)}
            placeholder="Why would you be a great fit for this team?"
          />
          <InputField
            id="apply-skills"
            label="Your skills"
            value={mySkillsInput}
            onChange={(e) => setMySkillsInput(e.target.value)}
            placeholder="TypeScript, Tailwind, Figma"
            hint="Comma-separated skills matching the team's needs."
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setApplyTarget(null)}>
              {t.actions.cancel}
            </Button>
            <Button type="submit" size="sm" loading={applying}>
              Submit Application
            </Button>
          </div>
        </form>
      </Modal>

      {/* Team Detail & Applicants Modal */}
      <Modal
        open={detailTeamId !== null}
        onClose={() => setDetailTeamId(null)}
        title={detailData?.team.title ?? 'Team Details'}
        description={
          detailData
            ? `${detailData.team.memberCount} / ${detailData.team.maxMembers} members · ${detailData.team.status}`
            : ''
        }
        size="lg"
      >
        {detailLoading || !detailData ? (
          <div className="space-y-3 py-4">
            <div className="h-12 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
            <div className="h-24 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
          </div>
        ) : (
          <div className="space-y-5">
            <p className="text-xs leading-relaxed text-[var(--text-secondary)]">
              {detailData.team.description}
            </p>

            <div>
              <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Members ({detailData.members.length})
              </h3>
              <ul className="mt-2 divide-y divide-[var(--border-subtle)] rounded-xl border border-[var(--border-subtle)]">
                {detailData.members.map((m) => (
                  <li key={m.userId} className="flex items-center justify-between px-4 py-2.5 text-xs">
                    <div>
                      <span className="font-medium text-[var(--text-primary)]">{m.fullName}</span>
                      {m.department && (
                        <span className="ml-2 text-[var(--text-muted)]">{m.department}</span>
                      )}
                    </div>
                    <Badge variant={m.role === 'lead' ? 'accent' : 'neutral'} className="capitalize">
                      {m.role}
                    </Badge>
                  </li>
                ))}
              </ul>
            </div>

            {detailData.team.canManage && (
              <div>
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                  Applications ({detailData.applications.length})
                </h3>
                {detailData.applications.length === 0 ? (
                  <p className="mt-2 text-xs text-[var(--text-muted)]">No applications yet.</p>
                ) : (
                  <ul className="mt-2 space-y-2.5">
                    {detailData.applications.map((app) => (
                      <li
                        key={app.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-3.5 text-xs"
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <span className="font-semibold text-[var(--text-primary)]">
                            {app.fullName}
                          </span>
                          <Badge variant={APP_STATUS_BADGE[app.status] ?? 'neutral'} className="capitalize">
                            {t.status[app.status]}
                          </Badge>
                        </div>
                        <p className="mt-1 leading-relaxed text-[var(--text-secondary)]">{app.message}</p>
                        {app.skills.length > 0 && (
                          <div className="mt-2 flex flex-wrap gap-1">
                            {app.skills.map((s) => (
                              <Badge key={s} variant="neutral">
                                {s}
                              </Badge>
                            ))}
                          </div>
                        )}
                        {app.status === 'pending' && (
                          <div className="mt-3 flex gap-2">
                            <Button
                              size="sm"
                              leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                              onClick={() => void handleReviewApp(app.id, 'accepted')}
                            >
                              {t.actions.accept}
                            </Button>
                            <Button
                              variant="danger"
                              size="sm"
                              leftIcon={<XCircle className="h-3.5 w-3.5" />}
                              onClick={() => void handleReviewApp(app.id, 'rejected')}
                            >
                              {t.actions.reject}
                            </Button>
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                )}
                {detailData.team.status !== 'closed' && (
                  <div className="mt-4 flex justify-end">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() =>
                        setConfirmState({
                          kind: 'close',
                          teamId: detailData.team.id,
                          teamTitle: detailData.team.title,
                        })
                      }
                    >
                      Close Team
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </Modal>

      <ConfirmDialog
        open={confirmState !== null}
        onClose={() => setConfirmState(null)}
        onConfirm={() => void handleConfirm()}
        loading={confirmLoading}
        tone="danger"
        title={
          confirmState?.kind === 'withdraw'
            ? `Withdraw application?`
            : `Close "${confirmState?.teamTitle}"?`
        }
        description={
          confirmState?.kind === 'withdraw'
            ? `Your pending application to "${confirmState.teamTitle}" will be withdrawn.`
            : 'Closing this team prevents any further applications from students.'
        }
        confirmLabel={confirmState?.kind === 'withdraw' ? 'Withdraw' : 'Close Team'}
      />
    </div>
  );
}
