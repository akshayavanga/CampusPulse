import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CheckCircle2,
  MessageSquare,
  Pin,
  Plus,
  RefreshCw,
  Search,
  Trash2,
  Users,
  X,
  XCircle,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  archiveCommunityPost,
  createCommunity,
  createCommunityPost,
  fetchCommunities,
  fetchCommunityMembers,
  fetchCommunityPosts,
  joinCommunity,
  leaveCommunity,
  removeCommunityMember,
  reviewCommunity,
  updateCommunityMemberRole,
  type CommunityItem,
  type CommunityMemberItem,
  type CommunityPostItem,
  type MembershipRole,
} from '../../services/api.ts';
import { formatDateTime } from '../../utils/format.ts';
import { Badge, type BadgeVariant } from '../ui/Badge.tsx';
import { Button } from '../ui/Button.tsx';
import { Card } from '../ui/Card.tsx';
import { ConfirmDialog } from '../ui/ConfirmDialog.tsx';
import { EmptyState } from '../ui/EmptyState.tsx';
import { InputField, SelectField, TextareaField } from '../ui/FormField.tsx';
import { Modal } from '../ui/Modal.tsx';
import { Pagination } from '../ui/Pagination.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

const APPROVAL_BADGE: Record<string, BadgeVariant> = {
  approved: 'success',
  pending: 'warning',
  rejected: 'danger',
};

const CATEGORIES = ['Technical', 'Cultural', 'Sports', 'Academic', 'Social Service', 'Other'];

type PendingConfirm =
  | { kind: 'leave'; club: CommunityItem }
  | { kind: 'remove-member'; member: CommunityMemberItem }
  | { kind: 'delete-post'; postId: number };

export function CommunitiesView() {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();

  const canReview = user?.role === 'admin' || user?.role === 'faculty';

  const [tab, setTab] = useState<'discover' | 'mine' | 'pending'>('discover');
  const [searchDraft, setSearchDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState('');
  const [page, setPage] = useState(1);

  const [items, setItems] = useState<CommunityItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create club modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [nameTe, setNameTe] = useState('');
  const [category, setCategory] = useState('Technical');
  const [description, setDescription] = useState('');
  const [isPublic, setIsPublic] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Club detail modal (Posts + Members)
  const [selectedClub, setSelectedClub] = useState<CommunityItem | null>(null);
  const [detailTab, setDetailTab] = useState<'posts' | 'members'>('posts');
  const [posts, setPosts] = useState<CommunityPostItem[]>([]);
  const [canPost, setCanPost] = useState(false);
  const [members, setMembers] = useState<CommunityMemberItem[]>([]);
  const [canManageMembers, setCanManageMembers] = useState(false);
  const [detailLoading, setDetailLoading] = useState(false);

  // New post state
  const [postTitle, setPostTitle] = useState('');
  const [postBody, setPostBody] = useState('');
  const [postPinned, setPostPinned] = useState(false);
  const [posting, setPosting] = useState(false);

  // Reject note modal
  const [rejectTarget, setRejectTarget] = useState<CommunityItem | null>(null);
  const [rejectNote, setRejectNote] = useState('');

  // Confirmations
  const [confirmState, setConfirmState] = useState<PendingConfirm | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const hasFilters = Boolean(searchQuery || categoryFilter);

  const loadClubs = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchCommunities(token, {
        search: searchQuery || undefined,
        category: categoryFilter || undefined,
        mineOnly: tab === 'mine',
        approvalStatus: tab === 'pending' ? 'pending' : tab === 'discover' ? 'approved' : undefined,
        page,
        pageSize: 20,
      });
      setItems(data.communities);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [token, tab, searchQuery, categoryFilter, page, t.status.error]);

  useEffect(() => {
    void loadClubs();
  }, [loadClubs]);

  const loadClubDetail = useCallback(
    async (club: CommunityItem) => {
      if (!token) return;
      setDetailLoading(true);
      try {
        const [postsRes, membersRes] = await Promise.all([
          fetchCommunityPosts(token, club.id),
          fetchCommunityMembers(token, club.id),
        ]);
        setPosts(postsRes.posts);
        setCanPost(postsRes.canPost);
        setMembers(membersRes.members);
        setCanManageMembers(membersRes.canManage);
      } catch (err) {
        showToast(err instanceof Error ? err.message : t.status.error, 'error');
      } finally {
        setDetailLoading(false);
      }
    },
    [token, showToast, t.status.error],
  );

  const openClub = (club: CommunityItem) => {
    setSelectedClub(club);
    setDetailTab('posts');
    setPostTitle('');
    setPostBody('');
    setPostPinned(false);
    void loadClubDetail(club);
  };

  const clearFilters = () => {
    setSearchDraft('');
    setSearchQuery('');
    setCategoryFilter('');
    setPage(1);
  };

  const handleCreateClub = async (event: FormEvent) => {
    event.preventDefault();
    if (!token) return;
    setFormError(null);
    if (name.trim().length < 2) {
      setFormError('Club name must be at least 2 characters.');
      return;
    }
    setCreating(true);
    try {
      const { community } = await createCommunity(token, {
        name: name.trim(),
        nameTe: nameTe.trim() || null,
        category,
        description: description.trim(),
        isPublic,
      });
      showToast(
        community.approvalStatus === 'approved'
          ? `Club "${community.name}" created and live.`
          : `Club "${community.name}" submitted for Admin/Faculty approval.`,
        'success',
      );
      setCreateOpen(false);
      setName('');
      setNameTe('');
      setDescription('');
      setIsPublic(true);
      setFormError(null);
      if (community.approvalStatus === 'pending') {
        setTab('mine');
      }
      await loadClubs();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.status.error);
    } finally {
      setCreating(false);
    }
  };

  const handleJoin = async (club: CommunityItem) => {
    if (!token) return;
    setBusyId(club.id);
    try {
      await joinCommunity(token, club.id);
      showToast(`Joined ${club.name}.`, 'success');
      await loadClubs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleReview = async (club: CommunityItem, decision: 'approved' | 'rejected', note?: string) => {
    if (!token) return;
    setBusyId(club.id);
    try {
      await reviewCommunity(token, club.id, {
        decision,
        reviewNote: note?.trim() || null,
      });
      showToast(
        decision === 'approved' ? `Approved "${club.name}".` : `Rejected "${club.name}".`,
        'success',
      );
      setRejectTarget(null);
      setRejectNote('');
      await loadClubs();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setBusyId(null);
    }
  };

  const handleCreatePost = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !selectedClub) return;
    setPosting(true);
    try {
      await createCommunityPost(token, selectedClub.id, {
        title: postTitle.trim(),
        body: postBody.trim(),
        isPinned: postPinned,
      });
      setPostTitle('');
      setPostBody('');
      setPostPinned(false);
      showToast('Post published to club members.', 'success');
      await loadClubDetail(selectedClub);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setPosting(false);
    }
  };

  const handleRoleChange = async (member: CommunityMemberItem, nextRole: MembershipRole) => {
    if (!token || !selectedClub) return;
    try {
      await updateCommunityMemberRole(token, selectedClub.id, member.userId, nextRole);
      showToast(`Updated ${member.fullName} to ${nextRole}.`, 'success');
      await loadClubDetail(selectedClub);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    }
  };

  const handleConfirm = async () => {
    if (!token || !confirmState) return;
    setConfirmLoading(true);
    try {
      if (confirmState.kind === 'leave') {
        await leaveCommunity(token, confirmState.club.id);
        showToast(`Left ${confirmState.club.name}.`, 'success');
        if (selectedClub?.id === confirmState.club.id) setSelectedClub(null);
        await loadClubs();
      } else if (confirmState.kind === 'remove-member' && selectedClub) {
        await removeCommunityMember(token, selectedClub.id, confirmState.member.userId);
        showToast(`Removed ${confirmState.member.fullName}.`, 'success');
        await loadClubDetail(selectedClub);
        await loadClubs();
      } else if (confirmState.kind === 'delete-post' && selectedClub) {
        await archiveCommunityPost(token, selectedClub.id, confirmState.postId);
        showToast('Post removed.', 'success');
        await loadClubDetail(selectedClub);
      }
      setConfirmState(null);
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
            Campus Life
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.modules.communities.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.communities.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadClubs()}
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
            {canReview ? 'Create Club' : 'Propose Club'}
          </Button>
        </div>
      </div>

      {/* Tabs & Filters */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Clubs view"
          className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1"
        >
          {[
            { key: 'discover' as const, label: 'Discover' },
            { key: 'mine' as const, label: t.modules.communities.myCommunities },
            ...(canReview ? [{ key: 'pending' as const, label: 'Pending Approvals' }] : []),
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

        <div className="flex flex-wrap items-center gap-2">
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
              aria-label="Search clubs"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search clubs..."
              className="h-9 w-48 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
            />
          </form>
          <select
            aria-label="Filter by category"
            value={categoryFilter}
            onChange={(e) => {
              setCategoryFilter(e.target.value);
              setPage(1);
            }}
            className="h-9 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 py-0 leading-9 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
          >
            <option value="">All categories</option>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </select>
          {hasFilters && (
            <Button variant="ghost" size="sm" onClick={clearFilters} leftIcon={<X className="h-3.5 w-3.5" />}>
              {t.actions.clearFilters}
            </Button>
          )}
        </div>
      </div>

      {error && (
        <div role="alert" className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]">
          {error}
        </div>
      )}

      {loading ? (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {[1, 2, 3].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
          ))}
        </div>
      ) : items.length === 0 ? (
        <Card padding="md">
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title={hasFilters ? 'No matching clubs' : t.status.empty}
            description={
              tab === 'pending'
                ? 'All club proposals have been reviewed.'
                : hasFilters
                  ? 'Try adjusting your search or category filter.'
                  : t.modules.communities.empty
            }
            action={
              hasFilters ? (
                <Button variant="secondary" size="sm" onClick={clearFilters}>
                  {t.actions.clearFilters}
                </Button>
              ) : tab !== 'pending' ? (
                <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  {canReview ? 'Create Club' : 'Propose Club'}
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {items.map((club) => (
            <Card
              key={club.id}
              padding="md"
              className="flex flex-col justify-between gap-4 transition-all duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-card-hover)]"
            >
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <Badge variant="neutral">{club.category}</Badge>
                  <Badge variant={APPROVAL_BADGE[club.approvalStatus] ?? 'neutral'} className="capitalize">
                    {club.approvalStatus}
                  </Badge>
                </div>
                <h2 className="mt-3 text-base font-semibold text-[var(--text-primary)]">
                  {localize(club.name, club.nameTe)}
                </h2>
                <p className="mt-1 line-clamp-3 text-xs leading-relaxed text-[var(--text-secondary)]">
                  {localize(club.description, club.descriptionTe) || 'No description provided.'}
                </p>
                {club.reviewNote && (
                  <p className="mt-2.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-3 py-2 text-[11px] text-[var(--text-secondary)]">
                    <span className="font-semibold text-[var(--text-primary)]">Review note:</span>{' '}
                    {club.reviewNote}
                  </p>
                )}
              </div>

              <div className="space-y-3 border-t border-[var(--border-subtle)] pt-3">
                <div className="flex items-center justify-between text-xs text-[var(--text-muted)]">
                  <span className="tabular-nums">
                    {club.memberCount} {club.memberCount === 1 ? 'member' : 'members'}
                    {!club.isPublic ? ' · Private' : ''}
                  </span>
                  {club.myRole && (
                    <Badge variant="accent" className="capitalize">
                      {club.myRole}
                    </Badge>
                  )}
                </div>

                <div className="flex flex-wrap gap-2">
                  <Button variant="secondary" size="sm" onClick={() => openClub(club)}>
                    Posts &amp; Members
                  </Button>

                  {club.approvalStatus === 'approved' && club.isPublic && (
                    club.isMember ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={busyId === club.id}
                        onClick={() => setConfirmState({ kind: 'leave', club })}
                      >
                        {t.actions.leave}
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        loading={busyId === club.id}
                        onClick={() => void handleJoin(club)}
                      >
                        {t.actions.join}
                      </Button>
                    )
                  )}

                  {canReview && club.approvalStatus === 'pending' && (
                    <>
                      <Button
                        size="sm"
                        loading={busyId === club.id}
                        leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                        onClick={() => void handleReview(club, 'approved')}
                      >
                        Approve
                      </Button>
                      <Button
                        variant="danger"
                        size="sm"
                        disabled={busyId === club.id}
                        leftIcon={<XCircle className="h-3.5 w-3.5" />}
                        onClick={() => setRejectTarget(club)}
                      >
                        Reject
                      </Button>
                    </>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Pagination pagination={pagination} onPageChange={setPage} disabled={loading} itemLabel="clubs" />

      {/* Propose / Create Club Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title={canReview ? 'Create Club' : 'Propose a New Club'}
        description={
          canReview
            ? 'Clubs created by Faculty or Admins are approved immediately.'
            : 'Submitted proposals enter the pending queue for Admin or Faculty approval.'
        }
      >
        <form onSubmit={(e) => void handleCreateClub(e)} className="space-y-4">
          {formError && (
            <div role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {formError}
            </div>
          )}
          <InputField
            id="club-name"
            label="Club name"
            required
            minLength={2}
            maxLength={120}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="AI & Robotics Club"
          />
          <InputField
            id="club-name-te"
            label="Telugu name (optional)"
            maxLength={160}
            value={nameTe}
            onChange={(e) => setNameTe(e.target.value)}
            placeholder="Optional Telugu title"
          />
          <SelectField
            id="club-category"
            label="Category"
            value={category}
            onChange={(e) => setCategory(e.target.value)}
          >
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {c}
              </option>
            ))}
          </SelectField>
          <TextareaField
            id="club-description"
            label="Description"
            rows={3}
            maxLength={2000}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What does this club do and who should join?"
            hint="Clear descriptions help Faculty/Admins approve faster."
          />
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-[var(--text-secondary)]">
            <input
              type="checkbox"
              checked={isPublic}
              onChange={(e) => setIsPublic(e.target.checked)}
              className="rounded border-[var(--border-strong)] accent-[var(--accent)]"
            />
            Public club (any student can discover and join)
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              {t.actions.cancel}
            </Button>
            <Button type="submit" size="sm" loading={creating}>
              {canReview ? 'Create Club' : 'Submit Proposal'}
            </Button>
          </div>
        </form>
      </Modal>

      {/* Club Posts & Members Modal */}
      <Modal
        open={selectedClub !== null}
        onClose={() => setSelectedClub(null)}
        title={selectedClub ? localize(selectedClub.name, selectedClub.nameTe) : ''}
        description={selectedClub ? `${selectedClub.category} · ${selectedClub.memberCount} members` : ''}
        size="lg"
      >
        {selectedClub && (
          <div className="space-y-4">
            <div className="inline-flex rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1">
              <button
                type="button"
                onClick={() => setDetailTab('posts')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  detailTab === 'posts'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <MessageSquare className="h-3.5 w-3.5" />
                Posts ({posts.length})
              </button>
              <button
                type="button"
                onClick={() => setDetailTab('members')}
                className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium ${
                  detailTab === 'members'
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
                    : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
                }`}
              >
                <Users className="h-3.5 w-3.5" />
                Members ({members.length})
              </button>
            </div>

            {detailLoading ? (
              <div className="space-y-3 py-4">
                <div className="h-16 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
                <div className="h-16 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
              </div>
            ) : detailTab === 'posts' ? (
              <div className="space-y-4">
                {canPost && (
                  <form
                    onSubmit={(e) => void handleCreatePost(e)}
                    className="space-y-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-4"
                  >
                    <p className="text-xs font-semibold text-[var(--text-primary)]">Publish club update</p>
                    <InputField
                      id="club-post-title"
                      label="Headline"
                      required
                      minLength={3}
                      maxLength={160}
                      value={postTitle}
                      onChange={(e) => setPostTitle(e.target.value)}
                      placeholder="Weekly meetup moved to Friday"
                    />
                    <TextareaField
                      id="club-post-body"
                      label="Message"
                      required
                      minLength={5}
                      maxLength={5000}
                      rows={2}
                      value={postBody}
                      onChange={(e) => setPostBody(e.target.value)}
                      placeholder="Share announcements, schedules, or resources..."
                    />
                    <div className="flex items-center justify-between">
                      <label className="inline-flex cursor-pointer items-center gap-1.5 text-xs text-[var(--text-secondary)]">
                        <input
                          type="checkbox"
                          checked={postPinned}
                          onChange={(e) => setPostPinned(e.target.checked)}
                          className="accent-[var(--accent)]"
                        />
                        Pin post
                      </label>
                      <Button type="submit" size="sm" loading={posting}>
                        Publish Post
                      </Button>
                    </div>
                  </form>
                )}

                {posts.length === 0 ? (
                  <EmptyState
                    icon={<MessageSquare className="h-5 w-5" />}
                    title="No posts yet"
                    description="Club updates and announcements posted by leads will appear here."
                  />
                ) : (
                  <ul className="space-y-3">
                    {posts.map((post) => (
                      <li
                        key={post.id}
                        className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-4"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0">
                            <div className="flex items-center gap-1.5">
                              {post.isPinned && <Pin className="h-3.5 w-3.5 shrink-0 text-[var(--accent-text)]" />}
                              <h3 className="text-sm font-semibold text-[var(--text-primary)]">
                                {localize(post.title, post.titleTe)}
                              </h3>
                            </div>
                            <p className="mt-1.5 whitespace-pre-wrap text-xs leading-relaxed text-[var(--text-secondary)]">
                              {localize(post.body, post.bodyTe)}
                            </p>
                            <p className="mt-2 text-[11px] text-[var(--text-muted)]">
                              {post.author?.fullName ?? 'Member'} · {formatDateTime(post.createdAt)}
                            </p>
                          </div>
                          {post.canManage && (
                            <Button
                              variant="ghost"
                              size="sm"
                              aria-label="Remove post"
                              onClick={() => setConfirmState({ kind: 'delete-post', postId: post.id })}
                            >
                              <Trash2 className="h-3.5 w-3.5 text-[var(--danger-text)]" />
                            </Button>
                          )}
                        </div>
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            ) : (
              <div className="max-h-80 overflow-x-auto overflow-y-auto">
                <table className="w-full min-w-[460px] text-left text-xs">
                  <thead>
                    <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                      <th className="py-2 pr-3">Name</th>
                      <th className="py-2 pr-3">Department</th>
                      <th className="py-2 pr-3">Club Role</th>
                      {canManageMembers && <th className="py-2 text-right">Action</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[var(--border-subtle)]">
                    {members.map((member) => (
                      <tr key={member.userId} className="hover:bg-[var(--bg-surface-hover)]">
                        <td className="py-2.5 pr-3 font-medium text-[var(--text-primary)]">
                          {member.fullName}
                        </td>
                        <td className="py-2.5 pr-3 text-[var(--text-muted)]">
                          {member.department ?? '—'}
                        </td>
                        <td className="py-2.5 pr-3">
                          {canManageMembers ? (
                            <select
                              aria-label={`Role for ${member.fullName}`}
                              value={member.clubRole}
                              onChange={(e) =>
                                void handleRoleChange(member, e.target.value as MembershipRole)
                              }
                              className="h-7 rounded-md border border-[var(--border-strong)] bg-[var(--bg-surface)] px-2 text-xs text-[var(--text-primary)] focus:border-[var(--accent)] focus:outline-none"
                            >
                              <option value="member">Member</option>
                              <option value="moderator">Moderator</option>
                              <option value="lead">Lead</option>
                            </select>
                          ) : (
                            <Badge variant="neutral" className="capitalize">
                              {member.clubRole}
                            </Badge>
                          )}
                        </td>
                        {canManageMembers && (
                          <td className="py-2.5 text-right">
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => setConfirmState({ kind: 'remove-member', member })}
                            >
                              Remove
                            </Button>
                          </td>
                        )}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        )}
      </Modal>

      {/* Reject Club Modal */}
      <Modal
        open={rejectTarget !== null}
        onClose={() => setRejectTarget(null)}
        title="Reject Club Proposal"
        description={rejectTarget ? `Add an optional reason for rejecting "${rejectTarget.name}".` : ''}
      >
        <div className="space-y-4">
          <TextareaField
            id="reject-club-note"
            label="Review note (optional)"
            rows={3}
            maxLength={500}
            value={rejectNote}
            onChange={(e) => setRejectNote(e.target.value)}
            placeholder="Reason for rejection (shared with the proposer)..."
          />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" size="sm" onClick={() => setRejectTarget(null)}>
              {t.actions.cancel}
            </Button>
            <Button
              variant="danger"
              size="sm"
              loading={busyId === rejectTarget?.id}
              onClick={() => rejectTarget && void handleReview(rejectTarget, 'rejected', rejectNote)}
            >
              Confirm Reject
            </Button>
          </div>
        </div>
      </Modal>

      {/* Confirmation Dialog */}
      <ConfirmDialog
        open={confirmState !== null}
        onClose={() => setConfirmState(null)}
        onConfirm={() => void handleConfirm()}
        loading={confirmLoading}
        tone="danger"
        title={
          confirmState?.kind === 'leave'
            ? `Leave ${confirmState.club.name}?`
            : confirmState?.kind === 'remove-member'
              ? `Remove ${confirmState.member.fullName}?`
              : 'Remove club post?'
        }
        description={
          confirmState?.kind === 'leave'
            ? 'You can rejoin public clubs later. Club leads must promote another member to Lead before leaving.'
            : confirmState?.kind === 'remove-member'
              ? 'This member will lose access to private club posts and updates.'
              : 'This post will be archived and removed from the club feed.'
        }
        confirmLabel={
          confirmState?.kind === 'leave'
            ? 'Leave Club'
            : confirmState?.kind === 'remove-member'
              ? 'Remove Member'
              : 'Remove Post'
        }
      />
    </div>
  );
}
