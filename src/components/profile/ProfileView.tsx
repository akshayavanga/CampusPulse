import { useCallback, useEffect, useState, type FormEvent, type KeyboardEvent } from 'react';
import { AlertCircle, CheckCircle2, Plus, RotateCcw, Save, X } from 'lucide-react';
import { useAuth } from '../../context/AuthContext.tsx';
import {
  ApiClientError,
  fetchOwnProfile,
  updateOwnProfile,
} from '../../services/api.ts';
import type { ProfileUpdatePayload, SafeProfile } from '../../types/api.ts';
import {
  ROLE_LABELS,
  collapseWhitespace,
  formatDateShort,
  formatDateTime,
  getInitials,
  normalizeInterestValue,
} from '../../utils/format.ts';
import { Button } from '../ui/Button.tsx';
import { InputField, TextareaField } from '../ui/FormField.tsx';
import { StatusLabel } from '../ui/StatusLabel.tsx';
import { useToast } from '../ui/ToastProvider.tsx';

const MAX_INTERESTS = 15;
const MAX_INTEREST_LENGTH = 40;
const MAX_BIO_LENGTH = 500;

interface ProfileViewProps {
  onNavigate: (to: string) => void;
}

export function ProfileView({ onNavigate }: ProfileViewProps) {
  const { token, clearLocalSession, refreshSession } = useAuth();
  const { showToast } = useToast();

  const [profile, setProfile] = useState<SafeProfile | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Editable form fields (strictly allowlisted subset)
  const [fullName, setFullName] = useState('');
  const [department, setDepartment] = useState('');
  const [graduationYear, setGraduationYear] = useState('');
  const [bio, setBio] = useState('');
  const [interests, setInterests] = useState<string[]>([]);
  const [interestDraft, setInterestDraft] = useState('');
  const [interestError, setInterestError] = useState<string | null>(null);

  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [formSuccess, setFormSuccess] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const hydrateForm = useCallback((next: SafeProfile) => {
    setFullName(next.fullName);
    setDepartment(next.department ?? '');
    setGraduationYear(next.graduationYear !== null ? String(next.graduationYear) : '');
    setBio(next.bio ?? '');
    setInterests(Array.isArray(next.interests) ? next.interests : []);
    setInterestDraft('');
    setInterestError(null);
    setFieldErrors({});
    setFormError(null);
  }, []);

  const loadProfile = useCallback(async () => {
    if (!token) return;
    setLoading(true);
    setLoadError(null);
    try {
      const data = await fetchOwnProfile(token);
      setProfile(data.profile);
      hydrateForm(data.profile);
    } catch (err) {
      if (err instanceof ApiClientError && err.status === 401) {
        clearLocalSession();
        return;
      }
      setLoadError(err instanceof Error ? err.message : 'Unable to load your profile.');
    } finally {
      setLoading(false);
    }
  }, [token, clearLocalSession, hydrateForm]);

  useEffect(() => {
    void loadProfile();
  }, [loadProfile]);

  const isDirty = (() => {
    if (!profile) return false;
    const normalizedName = collapseWhitespace(fullName);
    const normalizedDept = collapseWhitespace(department) || null;
    const normalizedGrad = graduationYear.trim() === '' ? null : Number(graduationYear.trim());
    const normalizedBio = bio.trim();
    const sameInterests =
      interests.length === profile.interests.length &&
      interests.every((val, idx) => val === profile.interests[idx]);

    return (
      normalizedName !== profile.fullName ||
      normalizedDept !== profile.department ||
      normalizedGrad !== profile.graduationYear ||
      normalizedBio !== profile.bio ||
      !sameInterests
    );
  })();

  const handleAddInterest = () => {
    setInterestError(null);
    const cleaned = normalizeInterestValue(interestDraft);
    if (!cleaned) return;

    if (cleaned.length > MAX_INTEREST_LENGTH) {
      setInterestError(`Each interest must be at most ${MAX_INTEREST_LENGTH} characters.`);
      return;
    }
    if (interests.length >= MAX_INTERESTS) {
      setInterestError(`You can list at most ${MAX_INTERESTS} interests.`);
      return;
    }
    const exists = interests.some((item) => item.toLowerCase() === cleaned.toLowerCase());
    if (exists) {
      setInterestError('That interest is already listed.');
      return;
    }

    setInterests((prev) => [...prev, cleaned]);
    setInterestDraft('');
  };

  const handleInterestKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      handleAddInterest();
    }
  };

  const handleRemoveInterest = (target: string) => {
    setInterests((prev) => prev.filter((item) => item !== target));
    setInterestError(null);
  };

  const validateClientSide = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    const trimmedName = collapseWhitespace(fullName);
    if (trimmedName.length < 2) {
      errors['fullName'] = 'Full name must be at least 2 characters long.';
    } else if (trimmedName.length > 120) {
      errors['fullName'] = 'Full name must be at most 120 characters long.';
    }

    const trimmedDept = collapseWhitespace(department);
    if (trimmedDept.length > 100) {
      errors['department'] = 'Department name must be at most 100 characters long.';
    }

    const trimmedYear = graduationYear.trim();
    if (trimmedYear !== '') {
      const parsed = Number(trimmedYear);
      if (!Number.isInteger(parsed) || parsed < 1950 || parsed > 2100) {
        errors['graduationYear'] = 'Graduation year must be a whole number between 1950 and 2100.';
      }
    }

    if (bio.trim().length > MAX_BIO_LENGTH) {
      errors['bio'] = `Bio must be at most ${MAX_BIO_LENGTH} characters long.`;
    }

    if (interests.length > MAX_INTERESTS) {
      errors['interests'] = `You can list at most ${MAX_INTERESTS} interests.`;
    }

    return errors;
  };

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (!token || !profile) return;

    setFormError(null);
    setFormSuccess(null);

    if (interestDraft.trim().length > 0) {
      setInterestError('Click Add to include this interest or clear the field before saving.');
      setFormError('You have an unadded interest draft. Add or clear it before saving.');
      return;
    }

    const validationErrors = validateClientSide();
    if (Object.keys(validationErrors).length > 0) {
      setFieldErrors(validationErrors);
      setFormError('Please correct the highlighted fields before saving.');
      return;
    }

    const payload: ProfileUpdatePayload = {};
    const normalizedName = collapseWhitespace(fullName);
    if (normalizedName !== profile.fullName) {
      payload.fullName = normalizedName;
    }

    const normalizedDept = collapseWhitespace(department) || null;
    if (normalizedDept !== profile.department) {
      payload.department = normalizedDept;
    }

    const normalizedGrad = graduationYear.trim() === '' ? null : Number(graduationYear.trim());
    if (normalizedGrad !== profile.graduationYear) {
      payload.graduationYear = normalizedGrad;
    }

    const normalizedBio = bio.trim();
    if (normalizedBio !== profile.bio) {
      payload.bio = normalizedBio;
    }

    const sameInterests =
      interests.length === profile.interests.length &&
      interests.every((val, idx) => val === profile.interests[idx]);
    if (!sameInterests) {
      payload.interests = interests;
    }

    if (Object.keys(payload).length === 0) {
      setFormSuccess('No changes to save.');
      return;
    }

    setSaving(true);
    setFieldErrors({});

    try {
      const response = await updateOwnProfile(token, payload);
      setProfile(response.profile);
      hydrateForm(response.profile);
      const message = response.updated
        ? 'Your profile changes have been saved.'
        : 'Profile is already up to date.';
      setFormSuccess(message);
      showToast(message, 'success');
      void refreshSession();
    } catch (err) {
      if (err instanceof ApiClientError) {
        if (err.status === 401) {
          clearLocalSession();
          return;
        }
        setFormError(err.message);
        setFieldErrors(err.fieldErrors);
        showToast(err.message, 'error');
      } else {
        const message = 'Unable to save profile changes. Please try again.';
        setFormError(message);
        showToast(message, 'error');
      }
    } finally {
      setSaving(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-6" aria-busy="true" aria-label="Loading profile">
        <div className="space-y-2">
          <div className="h-8 w-48 animate-pulse rounded-md bg-[var(--bg-surface-muted)]" />
          <div className="h-4 w-80 animate-pulse rounded-md bg-[var(--bg-surface-muted)]/70" />
        </div>
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="h-64 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-1" />
          <div className="h-96 animate-pulse rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-2" />
        </div>
      </div>
    );
  }

  if (loadError || !profile) {
    return (
      <section className="rounded-xl border border-[var(--danger-border)] bg-[var(--bg-surface)] p-6">
        <div className="flex items-start gap-3">
          <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-[var(--danger-text)]" />
          <div>
            <h1 className="text-base font-semibold text-[var(--text-primary)]">Unable to load profile</h1>
            <p className="mt-1 text-sm text-[var(--text-secondary)]">
              {loadError ?? 'Profile data was not returned by the server.'}
            </p>
            <Button variant="secondary" size="sm" className="mt-4" onClick={() => void loadProfile()}>
              Try again
            </Button>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="space-y-8">
      <section className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-[var(--text-primary)] sm:text-3xl">
            Profile
          </h1>
          <p className="mt-1.5 text-sm text-[var(--text-secondary)]">
            Manage how your academic details, bio, and campus interests appear on CampusPulse.
          </p>
        </div>
        <Button variant="secondary" size="sm" onClick={() => onNavigate('/security')}>
          Password &amp; Sessions
        </Button>
      </section>

      <div className="grid gap-6 lg:grid-cols-3">
        {/* Read-only identity summary */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 lg:self-start">
          <div className="flex items-center gap-4">
            <div
              aria-hidden="true"
              className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-[var(--accent-soft)] text-sm font-semibold text-[var(--accent-text)]"
            >
              {getInitials(profile.fullName)}
            </div>
            <div className="min-w-0">
              <h2 className="truncate text-base font-semibold text-[var(--text-primary)]">
                {profile.fullName}
              </h2>
              <p className="mt-0.5 truncate font-mono text-xs text-[var(--text-muted)]">{profile.email}</p>
            </div>
          </div>

          <dl className="mt-6 space-y-3.5 border-t border-[var(--border-subtle)] pt-5 text-xs">
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Role</dt>
              <dd className="font-medium text-[var(--text-primary)]">{ROLE_LABELS[profile.role]}</dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Account status</dt>
              <dd>
                <StatusLabel active={profile.isActive} activeLabel="Active" inactiveLabel="Deactivated" />
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Department</dt>
              <dd className="truncate text-right font-medium text-[var(--text-primary)]">
                {profile.department ?? 'Not specified'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Graduation year</dt>
              <dd className="font-mono text-[var(--text-primary)] tabular-nums">
                {profile.graduationYear ?? 'Not specified'}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Last sign-in</dt>
              <dd className="font-mono text-[var(--text-secondary)] tabular-nums">
                {formatDateTime(profile.lastLoginAt)}
              </dd>
            </div>
            <div className="flex items-center justify-between gap-4">
              <dt className="text-[var(--text-muted)]">Member since</dt>
              <dd className="font-mono text-[var(--text-secondary)] tabular-nums">
                {formatDateShort(profile.createdAt)}
              </dd>
            </div>
          </dl>

          {profile.bio && (
            <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
              <h3 className="text-xs font-medium text-[var(--text-muted)]">Bio</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">{profile.bio}</p>
            </div>
          )}

          {profile.interests.length > 0 && (
            <div className="mt-5 border-t border-[var(--border-subtle)] pt-4">
              <h3 className="text-xs font-medium text-[var(--text-muted)]">Interests</h3>
              <p className="mt-1.5 text-xs leading-relaxed text-[var(--text-secondary)]">
                {profile.interests.join(' · ')}
              </p>
            </div>
          )}

          <p className="mt-5 border-t border-[var(--border-subtle)] pt-4 text-xs leading-relaxed text-[var(--text-muted)]">
            Email, role, and account status are governed by administrators and cannot be modified
            here.
          </p>
        </section>

        {/* Editable profile form */}
        <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] lg:col-span-2">
          <div className="border-b border-[var(--border-subtle)] px-6 py-4">
            <h2 className="text-base font-semibold text-[var(--text-primary)]">Edit Profile Details</h2>
            <p className="mt-0.5 text-xs text-[var(--text-muted)]">
              Updates are validated server-side and recorded in the audit log.
            </p>
          </div>

          <form onSubmit={(e) => void handleSubmit(e)} className="space-y-5 p-6" noValidate>
            {formError && (
              <div
                role="alert"
                className="flex items-start gap-2.5 rounded-lg border border-[var(--danger-border)] bg-[var(--danger-bg)] px-4 py-3 text-xs text-[var(--danger-text)]"
              >
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0 text-[var(--danger-text)]" />
                <span>{formError}</span>
              </div>
            )}

            {formSuccess && (
              <div
                role="status"
                className="flex items-start gap-2.5 rounded-lg border border-[var(--success-border)] bg-[var(--success-bg)] px-4 py-3 text-xs text-emerald-800"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[var(--success-text)]" />
                <span>{formSuccess}</span>
              </div>
            )}

            <div className="grid gap-5 sm:grid-cols-2">
              <div className="sm:col-span-2">
                <InputField
                  id="profile-full-name"
                  label="Full name"
                  type="text"
                  required
                  autoComplete="name"
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => {
                    setFullName(e.target.value);
                    setFormSuccess(null);
                  }}
                  error={fieldErrors['fullName']}
                />
              </div>

              <InputField
                id="profile-department"
                label="Department"
                type="text"
                maxLength={100}
                placeholder="e.g. Computer Science"
                value={department}
                onChange={(e) => {
                  setDepartment(e.target.value);
                  setFormSuccess(null);
                }}
                error={fieldErrors['department']}
              />

              <InputField
                id="profile-grad-year"
                label="Graduation year"
                type="number"
                min={1950}
                max={2100}
                placeholder="e.g. 2028"
                className="font-mono tabular-nums"
                value={graduationYear}
                onChange={(e) => {
                  setGraduationYear(e.target.value);
                  setFormSuccess(null);
                }}
                error={fieldErrors['graduationYear']}
              />
            </div>

            <TextareaField
              id="profile-bio"
              label="Bio"
              rows={4}
              maxLength={MAX_BIO_LENGTH}
              placeholder="Share your academic focus, clubs, or what you hope to organize on campus."
              value={bio}
              onChange={(e) => {
                setBio(e.target.value);
                setFormSuccess(null);
              }}
              error={fieldErrors['bio']}
              rightMeta={
                <span className="font-mono tabular-nums">
                  {bio.length}/{MAX_BIO_LENGTH}
                </span>
              }
            />

            {/* Interests editor */}
            <div>
              <div className="flex items-center justify-between gap-2">
                <label htmlFor="profile-interest-input" className="text-xs font-medium text-[var(--text-secondary)]">
                  Interests
                </label>
                <span className="font-mono text-xs text-[var(--text-muted)] tabular-nums">
                  {interests.length}/{MAX_INTERESTS}
                </span>
              </div>

              <div className="mt-1.5 flex gap-2">
                <input
                  id="profile-interest-input"
                  type="text"
                  maxLength={MAX_INTEREST_LENGTH}
                  value={interestDraft}
                  onChange={(e) => {
                    setInterestDraft(e.target.value);
                    setInterestError(null);
                  }}
                  onKeyDown={handleInterestKeyDown}
                  placeholder="Add an interest (e.g. Robotics, Debate)"
                  disabled={interests.length >= MAX_INTERESTS}
                  className="h-10 flex-1 rounded-lg border border-[var(--border-strong)] bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] focus:border-[var(--accent)] focus:outline-none focus:ring-2 focus:ring-indigo-600/20 disabled:cursor-not-allowed disabled:bg-[var(--bg-surface-muted)]"
                />
                <Button
                  variant="secondary"
                  size="md"
                  onClick={handleAddInterest}
                  disabled={!interestDraft.trim() || interests.length >= MAX_INTERESTS}
                  leftIcon={<Plus className="h-4 w-4" />}
                >
                  Add
                </Button>
              </div>

              {(interestError || fieldErrors['interests']) && (
                <p role="alert" className="mt-1.5 text-xs text-[var(--danger-text)]">
                  {interestError ?? fieldErrors['interests']}
                </p>
              )}

              {!interestError && !fieldErrors['interests'] && interestDraft.trim().length > 0 && (
                <p role="status" className="mt-1.5 text-xs text-[var(--warning-text)]">
                  This interest has not been added yet. Press Enter or click Add before saving.
                </p>
              )}

              {interests.length > 0 ? (
                <ul className="mt-3 flex flex-wrap gap-2" aria-label="Selected interests">
                  {interests.map((item) => (
                    <li
                      key={item}
                      className="inline-flex items-center gap-1.5 rounded-md border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] px-2.5 py-1 text-xs font-medium text-[var(--text-secondary)]"
                    >
                      <span>{item}</span>
                      <button
                        type="button"
                        onClick={() => handleRemoveInterest(item)}
                        aria-label={`Remove ${item}`}
                        className="rounded text-[var(--text-muted)] hover:text-[var(--text-primary)] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)]"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-2.5 text-xs text-[var(--text-muted)]">
                  No interests added yet. Press Enter or click Add to include one.
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2.5 border-t border-[var(--border-subtle)] pt-5">
              <Button
                variant="secondary"
                disabled={!isDirty || saving}
                onClick={() => {
                  hydrateForm(profile);
                  setFormSuccess(null);
                }}
                leftIcon={<RotateCcw className="h-4 w-4" />}
              >
                Reset
              </Button>
              <Button
                type="submit"
                loading={saving}
                disabled={!isDirty}
                leftIcon={<Save className="h-4 w-4" />}
              >
                Save Changes
              </Button>
            </div>
          </form>
        </section>
      </div>
    </div>
  );
}
