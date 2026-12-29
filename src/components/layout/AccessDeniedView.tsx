import { ShieldAlert } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext.tsx';
import { Button } from '../ui/Button.tsx';

interface AccessDeniedViewProps {
  requiredRoleLabel?: string;
  onNavigate: (to: string) => void;
}

export function AccessDeniedView({
  requiredRoleLabel,
  onNavigate,
}: AccessDeniedViewProps) {
  const { t } = useI18n();
  const roleLabel = requiredRoleLabel ?? t.roles.admin;

  return (
    <section className="mx-auto max-w-lg rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-sm)]">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--danger-bg)] text-[var(--danger-text)]">
        <ShieldAlert className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">
        {t.modules.accessDenied.title}
      </h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
        {t.modules.accessDenied.descriptionPrefix} {roleLabel}{' '}
        {t.modules.accessDenied.descriptionSuffix}
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Button onClick={() => onNavigate('/profile')}>
          {t.modules.accessDenied.goToProfile}
        </Button>
        <Button variant="secondary" onClick={() => onNavigate('/')}>
          {t.modules.accessDenied.backToOverview}
        </Button>
      </div>
    </section>
  );
}
