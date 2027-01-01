import { useCallback, useEffect, useState, type FormEvent } from 'react';
import {
  CalendarDays,
  CheckCircle2,
  Download,
  MapPin,
  Plus,
  RefreshCw,
  Search,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import { useI18n } from '../../i18n/I18nContext.tsx';
import {
  cancelEventRegistration,
  createEvent,
  downloadEventRegistrationsCsv,
  fetchCommunities,
  fetchEventRegistrations,
  fetchEvents,
  markEventAttendance,
  registerForEvent,
  updateEvent,
  type CommunityItem,
  type EventItem,
  type EventParticipantItem,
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

const REG_BADGE: Record<string, BadgeVariant> = {
  registered: 'accent',
  attended: 'success',
  waitlisted: 'warning',
  cancelled: 'neutral',
};

function defaultStartLocal(offsetHours: number): string {
  const d = new Date(Date.now() + offsetHours * 60 * 60 * 1000);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:00`;
}

type PendingEventConfirm =
  | { kind: 'cancel-event'; event: EventItem }
  | { kind: 'cancel-reg'; event: EventItem };

export function EventsView() {
  const { token, user } = useAuth();
  const { t, localize } = useI18n();
  const { showToast } = useToast();

  const [tab, setTab] = useState<'upcoming' | 'registered' | 'managed' | 'past'>('upcoming');
  const [searchDraft, setSearchDraft] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [page, setPage] = useState(1);

  const [events, setEvents] = useState<EventItem[]>([]);
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20, total: 0, totalPages: 0 });
  const [managedClubs, setManagedClubs] = useState<CommunityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyEventId, setBusyEventId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Create event modal
  const [createOpen, setCreateOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [communityId, setCommunityId] = useState<string>('');
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [location, setLocation] = useState('');
  const [capacity, setCapacity] = useState('');
  const [startsAt, setStartsAt] = useState(() => defaultStartLocal(24));
  const [endsAt, setEndsAt] = useState(() => defaultStartLocal(26));
  const [status, setStatus] = useState<'published' | 'draft'>('published');
  const [formError, setFormError] = useState<string | null>(null);

  // Participants & attendance modal
  const [rosterEvent, setRosterEvent] = useState<EventItem | null>(null);
  const [participants, setParticipants] = useState<EventParticipantItem[]>([]);
  const [rosterLoading, setRosterLoading] = useState(false);
  const [exporting, setExporting] = useState(false);

  // Confirmation dialogs
  const [confirmState, setConfirmState] = useState<PendingEventConfirm | null>(null);
  const [confirmLoading, setConfirmLoading] = useState(false);

  const loadEvents = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setError(null);
    try {
      const data = await fetchEvents(token, {
        status: tab === 'past' ? 'past' : tab === 'managed' || tab === 'registered' ? 'all' : 'upcoming',
        registeredOnly: tab === 'registered',
        managedOnly: tab === 'managed',
        search: searchQuery || undefined,
        page,
        pageSize: 20,
      });
      setEvents(data.events);
      setPagination(data.pagination);
    } catch (err) {
      setError(err instanceof Error ? err.message : t.status.error);
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [token, tab, searchQuery, page, t.status.error]);

  const loadManagedClubs = useCallback(async () => {
    if (!token) return;
    try {
      const data = await fetchCommunities(token, {
        mineOnly: user?.role !== 'admin',
        approvalStatus: 'approved',
        pageSize: 50,
      });
      const eligible = data.communities.filter(
        (c) => c.approvalStatus === 'approved' && (c.canManage || c.myRole === 'moderator'),
      );
      setManagedClubs(eligible);
      if (eligible.length > 0 && !communityId) {
        setCommunityId(String(eligible[0].id));
      }
    } catch {
      // Non-critical; create button remains hidden if none eligible.
    }
  }, [token, user?.role, communityId]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    void loadManagedClubs();
  }, [loadManagedClubs]);

  const handleCreateEvent = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !communityId) return;
    setFormError(null);
    if (new Date(endsAt).getTime() <= new Date(startsAt).getTime()) {
      setFormError('End time must be after start time.');
      return;
    }
    setCreating(true);
    try {
      await createEvent(token, {
        communityId: Number(communityId),
        title: title.trim(),
        description: description.trim(),
        location: location.trim(),
        capacity: capacity.trim() ? Number(capacity.trim()) : null,
        startsAt: new Date(startsAt).toISOString(),
        endsAt: new Date(endsAt).toISOString(),
        status,
      });
      showToast('Event created.', 'success');
      setCreateOpen(false);
      setTitle('');
      setDescription('');
      setLocation('');
      setCapacity('');
      setFormError(null);
      await loadEvents();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : t.status.error);
    } finally {
      setCreating(false);
    }
  };

  const handleRegister = async (ev: EventItem) => {
    if (!token) return;
    setBusyEventId(ev.id);
    try {
      const res = await registerForEvent(token, ev.id);
      showToast(
        res.status === 'waitlisted'
          ? 'Event is full — you have been added to the waitlist.'
          : 'Successfully registered!',
        'success',
      );
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setBusyEventId(null);
    }
  };

  const handleConfirm = async () => {
    if (!token || !confirmState) return;
    setConfirmLoading(true);
    try {
      if (confirmState.kind === 'cancel-reg') {
        const res = await cancelEventRegistration(token, confirmState.event.id);
        showToast(
          res.promotedUserId
            ? 'Registration cancelled. Next waitlisted student was promoted.'
            : 'Registration cancelled.',
          'success',
        );
      } else {
        await updateEvent(token, confirmState.event.id, { status: 'cancelled' });
        showToast('Event cancelled and registrants notified.', 'success');
      }
      setConfirmState(null);
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
      setConfirmState(null);
    } finally {
      setConfirmLoading(false);
    }
  };

  const openRoster = async (ev: EventItem) => {
    if (!token) return;
    setRosterEvent(ev);
    setRosterLoading(true);
    try {
      const data = await fetchEventRegistrations(token, ev.id);
      setParticipants(data.registrations);
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setRosterLoading(false);
    }
  };

  const handleToggleAttendance = async (p: EventParticipantItem) => {
    if (!token || !rosterEvent) return;
    const nextStatus = p.status === 'attended' ? 'registered' : 'attended';
    try {
      await markEventAttendance(token, rosterEvent.id, p.userId, nextStatus);
      const data = await fetchEventRegistrations(token, rosterEvent.id);
      setParticipants(data.registrations);
      await loadEvents();
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    }
  };

  const handleExportCsv = async () => {
    if (!token || !rosterEvent) return;
    setExporting(true);
    try {
      await downloadEventRegistrationsCsv(token, rosterEvent.id);
      showToast('CSV exported.', 'success');
    } catch (err) {
      showToast(err instanceof Error ? err.message : t.status.error, 'error');
    } finally {
      setExporting(false);
    }
  };

  const canCreateAny = managedClubs.length > 0;

  return (
    <div className="animate-cp-fade-in space-y-6">
      <div className="flex flex-col gap-4 rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:justify-between">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-[var(--accent-text)]">
            Campus Schedule
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight text-[var(--text-primary)]">
            {t.modules.events.title}
          </h1>
          <p className="mt-1 text-sm text-[var(--text-secondary)]">
            {t.modules.events.subtitle}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            onClick={() => void loadEvents()}
            leftIcon={<RefreshCw className={`h-3.5 w-3.5 ${loading ? 'animate-spin' : ''}`} />}
          >
            {t.actions.refresh}
          </Button>
          {canCreateAny && (
            <Button
              size="sm"
              onClick={() => {
                setFormError(null);
                setCreateOpen(true);
              }}
              leftIcon={<Plus className="h-3.5 w-3.5" />}
            >
              Create Event
            </Button>
          )}
        </div>
      </div>

      {/* Tabs & Search */}
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div
          role="tablist"
          aria-label="Events filter"
          className="inline-flex flex-wrap rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-1"
        >
          {[
            { key: 'upcoming' as const, label: t.modules.events.upcoming },
            { key: 'registered' as const, label: t.modules.events.myRegistrations },
            ...(canCreateAny || user?.role === 'organizer' || user?.role === 'admin'
              ? [{ key: 'managed' as const, label: 'Managed Events' }]
              : []),
            { key: 'past' as const, label: t.modules.events.past },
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

        <div className="flex items-center gap-2">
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
              aria-label="Search events"
              value={searchDraft}
              onChange={(e) => setSearchDraft(e.target.value)}
              placeholder="Search events..."
              className="h-9 w-52 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] pl-8 pr-2.5 text-xs text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-[var(--accent)]/20"
            />
          </form>
          {searchQuery && (
            <Button
              variant="ghost"
              size="sm"
              leftIcon={<X className="h-3.5 w-3.5" />}
              onClick={() => {
                setSearchDraft('');
                setSearchQuery('');
                setPage(1);
              }}
            >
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
        <div className="grid gap-4 md:grid-cols-2">
          {[1, 2].map((n) => (
            <div key={n} className="h-48 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)]" />
          ))}
        </div>
      ) : events.length === 0 ? (
        <Card padding="md">
          <EmptyState
            icon={<CalendarDays className="h-5 w-5" />}
            title={searchQuery ? 'No matching events' : t.status.empty}
            description={searchQuery ? 'Try a different keyword or clear the search.' : t.modules.events.empty}
            action={
              canCreateAny && !searchQuery ? (
                <Button size="sm" onClick={() => setCreateOpen(true)} leftIcon={<Plus className="h-3.5 w-3.5" />}>
                  Create Event
                </Button>
              ) : undefined
            }
          />
        </Card>
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {events.map((ev) => {
            const seatsPct =
              ev.capacity && ev.capacity > 0
                ? Math.min(100, Math.round((ev.registeredCount / ev.capacity) * 100))
                : null;
            const seatsLeft =
              ev.capacity !== null ? Math.max(0, ev.capacity - ev.registeredCount) : null;
            const isActiveReg =
              ev.myRegistrationStatus === 'registered' || ev.myRegistrationStatus === 'waitlisted';
            const isEnded = new Date(ev.endsAt).getTime() <= Date.now();

            return (
              <Card
                key={ev.id}
                padding="md"
                className="flex flex-col justify-between gap-4 transition-all duration-150 hover:border-[var(--border-strong)] hover:shadow-[var(--shadow-card-hover)]"
              >
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-[var(--accent-text)]">
                      {localize(ev.community.name, ev.community.nameTe)}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <Badge variant={ev.status === 'cancelled' ? 'danger' : 'neutral'} className="capitalize">
                        {t.status[ev.status]}
                      </Badge>
                      {ev.myRegistrationStatus && ev.myRegistrationStatus !== 'cancelled' && (
                        <Badge variant={REG_BADGE[ev.myRegistrationStatus] ?? 'neutral'} className="capitalize">
                          {t.status[ev.myRegistrationStatus]}
                        </Badge>
                      )}
                    </div>
                  </div>

                  <h2 className="mt-2.5 text-base font-semibold text-[var(--text-primary)]">
                    {localize(ev.title, ev.titleTe)}
                  </h2>
                  <p className="mt-1 line-clamp-2 text-xs leading-relaxed text-[var(--text-secondary)]">
                    {localize(ev.description, ev.descriptionTe)}
                  </p>

                  <div className="mt-3 space-y-1.5 text-xs text-[var(--text-muted)]">
                    <p className="flex items-center gap-1.5">
                      <CalendarDays className="h-3.5 w-3.5 shrink-0" />
                      <span className="tabular-nums">
                        {formatDateTime(ev.startsAt)} — {formatDateTime(ev.endsAt)}
                      </span>
                    </p>
                    <p className="flex items-center gap-1.5">
                      <MapPin className="h-3.5 w-3.5 shrink-0" />
                      <span>{ev.location}</span>
                    </p>
                  </div>

                  {seatsPct !== null ? (
                    <div className="mt-3.5">
                      <div className="flex items-center justify-between text-[11px] tabular-nums">
                        <span className="font-medium text-[var(--text-secondary)]">
                          {seatsLeft === 0
                            ? 'Full (waitlist open)'
                            : `${seatsLeft} ${seatsLeft === 1 ? 'seat' : 'seats'} left`}
                        </span>
                        <span className="text-[var(--text-muted)]">
                          {ev.registeredCount} / {ev.capacity}
                          {ev.waitlistedCount > 0 ? ` · ${ev.waitlistedCount} waitlisted` : ''}
                        </span>
                      </div>
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-[var(--bg-surface-muted)]">
                        <div
                          className={`h-full rounded-full transition-all ${
                            seatsPct >= 100 ? 'bg-amber-500' : 'bg-[var(--accent)]'
                          }`}
                          style={{ width: `${seatsPct}%` }}
                        />
                      </div>
                    </div>
                  ) : (
                    <p className="mt-3 text-[11px] text-[var(--text-muted)] tabular-nums">
                      {ev.registeredCount} registered · Unlimited capacity
                    </p>
                  )}
                </div>

                <div className="flex flex-wrap items-center gap-2 border-t border-[var(--border-subtle)] pt-3">
                  {ev.status === 'published' && !isEnded && ev.myRegistrationStatus !== 'attended' && (
                    isActiveReg ? (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={busyEventId === ev.id}
                        onClick={() => setConfirmState({ kind: 'cancel-reg', event: ev })}
                      >
                        Cancel Registration
                      </Button>
                    ) : (
                      <Button
                        size="sm"
                        loading={busyEventId === ev.id}
                        onClick={() => void handleRegister(ev)}
                      >
                        {seatsLeft === 0 ? 'Join Waitlist' : t.actions.register}
                      </Button>
                    )
                  )}

                  {ev.canManage && (
                    <>
                      <Button
                        variant="secondary"
                        size="sm"
                        leftIcon={<Users className="h-3.5 w-3.5" />}
                        onClick={() => void openRoster(ev)}
                      >
                        Participants ({ev.registeredCount + ev.waitlistedCount})
                      </Button>
                      {ev.status === 'published' && !isEnded && (
                        <Button
                          variant="ghost"
                          size="sm"
                          disabled={busyEventId === ev.id}
                          onClick={() => setConfirmState({ kind: 'cancel-event', event: ev })}
                        >
                          Cancel Event
                        </Button>
                      )}
                    </>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      <Pagination pagination={pagination} onPageChange={setPage} disabled={loading} itemLabel="events" />

      {/* Create Event Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="Create Campus Event"
        description="Replace Google Forms registration sheets with capacity-safe registrations and CSV export."
      >
        <form onSubmit={(e) => void handleCreateEvent(e)} className="space-y-4">
          {formError && (
            <div role="alert" className="rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-3 py-2 text-xs text-[var(--danger-text)]">
              {formError}
            </div>
          )}
          <SelectField
            id="event-club"
            label="Club / Community"
            required
            value={communityId}
            onChange={(e) => setCommunityId(e.target.value)}
          >
            {managedClubs.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </SelectField>
          <InputField
            id="event-title"
            label="Event title"
            required
            minLength={2}
            maxLength={160}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="React & Drizzle Workshop"
          />
          <InputField
            id="event-location"
            label="Location / Venue"
            required
            minLength={2}
            maxLength={160}
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Auditorium Hall B"
          />
          <div className="grid gap-3 sm:grid-cols-2">
            <InputField
              id="event-start"
              label="Starts at"
              required
              type="datetime-local"
              value={startsAt}
              onChange={(e) => setStartsAt(e.target.value)}
            />
            <InputField
              id="event-end"
              label="Ends at"
              required
              type="datetime-local"
              value={endsAt}
              onChange={(e) => setEndsAt(e.target.value)}
            />
          </div>
          <div className="grid gap-3 sm:grid-cols-2">
            <InputField
              id="event-capacity"
              label="Capacity"
              type="number"
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="100"
              hint="Leave blank for unlimited seats."
            />
            <SelectField
              id="event-visibility"
              label="Visibility"
              value={status}
              onChange={(e) => setStatus(e.target.value as 'published' | 'draft')}
            >
              <option value="published">Publish immediately</option>
              <option value="draft">Save as draft</option>
            </SelectField>
          </div>
          <TextareaField
            id="event-description"
            label="Description"
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Agenda, prerequisites, what to bring..."
          />
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" size="sm" onClick={() => setCreateOpen(false)}>
              {t.actions.cancel}
            </Button>
            <Button type="submit" size="sm" loading={creating}>
              Create Event
            </Button>
          </div>
        </form>
      </Modal>

      {/* Participants, Attendance & CSV Modal */}
      <Modal
        open={rosterEvent !== null}
        onClose={() => setRosterEvent(null)}
        title={rosterEvent ? `${rosterEvent.title} — Participants` : ''}
        description={rosterEvent ? `${rosterEvent.community.name} · Mark attendance or export CSV.` : ''}
        size="lg"
        footer={
          <div className="flex w-full flex-wrap items-center justify-between gap-2">
            <span className="text-xs text-[var(--text-muted)] tabular-nums">
              {participants.length} total records
            </span>
            <div className="flex gap-2">
              <Button
                variant="secondary"
                size="sm"
                loading={exporting}
                leftIcon={<Download className="h-3.5 w-3.5" />}
                onClick={() => void handleExportCsv()}
              >
                {t.actions.exportCsv}
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setRosterEvent(null)}>
                {t.actions.close}
              </Button>
            </div>
          </div>
        }
      >
        {rosterLoading ? (
          <div className="space-y-2.5 py-4">
            <div className="h-10 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
            <div className="h-10 animate-pulse rounded-lg bg-[var(--bg-surface-muted)]" />
          </div>
        ) : participants.length === 0 ? (
          <EmptyState
            icon={<Users className="h-5 w-5" />}
            title="No registrations yet"
            description="Students who register or join the waitlist will appear here."
          />
        ) : (
          <div className="max-h-96 overflow-x-auto overflow-y-auto">
            <table className="w-full min-w-[540px] text-left text-xs">
              <thead>
                <tr className="border-b border-[var(--border-subtle)] text-[var(--text-muted)]">
                  <th className="py-2 pr-3">Student</th>
                  <th className="py-2 pr-3">Dept</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Attendance</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[var(--border-subtle)]">
                {participants.map((p) => (
                  <tr key={p.registrationId} className="hover:bg-[var(--bg-surface-hover)]">
                    <td className="py-2.5 pr-3">
                      <p className="font-medium text-[var(--text-primary)]">{p.fullName}</p>
                      <p className="text-[11px] text-[var(--text-muted)]">{p.email}</p>
                    </td>
                    <td className="py-2.5 pr-3 text-[var(--text-secondary)]">
                      {p.department ?? '—'}
                    </td>
                    <td className="py-2.5 pr-3">
                      <Badge variant={REG_BADGE[p.status] ?? 'neutral'} className="capitalize">
                        {t.status[p.status]}
                      </Badge>
                    </td>
                    <td className="py-2.5 text-right">
                      {p.status === 'registered' || p.status === 'attended' ? (
                        <Button
                          variant={p.status === 'attended' ? 'secondary' : 'primary'}
                          size="sm"
                          leftIcon={<CheckCircle2 className="h-3.5 w-3.5" />}
                          onClick={() => void handleToggleAttendance(p)}
                        >
                          {p.status === 'attended' ? 'Undo' : 'Mark Present'}
                        </Button>
                      ) : (
                        <span className="text-[var(--text-muted)]">—</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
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
          confirmState?.kind === 'cancel-event'
            ? `Cancel "${confirmState.event.title}"?`
            : 'Cancel your registration?'
        }
        description={
          confirmState?.kind === 'cancel-event'
            ? 'All registered and waitlisted students will be notified immediately.'
            : 'If you hold a seat, the next waitlisted student will be promoted automatically.'
        }
        confirmLabel={
          confirmState?.kind === 'cancel-event' ? 'Cancel Event' : 'Cancel Registration'
        }
      />
    </div>
  );
}
