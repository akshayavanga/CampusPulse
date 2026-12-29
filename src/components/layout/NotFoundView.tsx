import { Compass } from 'lucide-react';
import { Button } from '../ui/Button.tsx';

interface NotFoundViewProps {
  pathname: string;
  onNavigate: (to: string) => void;
}

export function NotFoundView({ pathname, onNavigate }: NotFoundViewProps) {
  return (
    <section className="mx-auto max-w-lg rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-6 py-12 text-center shadow-[var(--shadow-sm)]">
      <div className="mx-auto mb-4 flex h-12 w-12 items-center justify-center rounded-xl bg-[var(--bg-surface-muted)] text-[var(--text-secondary)]">
        <Compass className="h-6 w-6" aria-hidden="true" />
      </div>
      <h1 className="text-xl font-semibold text-[var(--text-primary)]">Page not found</h1>
      <p className="mt-2 text-sm leading-relaxed text-[var(--text-secondary)]">
        There is no view registered at{' '}
        <span className="font-mono text-xs font-medium text-[var(--text-primary)]">{pathname}</span>.
      </p>
      <div className="mt-6 flex flex-wrap items-center justify-center gap-2.5">
        <Button onClick={() => onNavigate('/')}>Back to Home</Button>
        <Button variant="secondary" onClick={() => onNavigate('/account')}>
          Go to Account
        </Button>
      </div>
    </section>
  );
}
