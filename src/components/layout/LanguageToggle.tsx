import { Globe } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext.tsx';

export function LanguageToggle() {
  const { locale, setLocale, t } = useI18n();

  return (
    <div
      className="flex items-center justify-between gap-2"
      role="group"
      aria-label={t.language.label}
    >
      <span className="inline-flex items-center gap-1.5 text-xs font-medium text-[var(--text-muted)] whitespace-nowrap shrink-0">
        <Globe className="h-3.5 w-3.5 text-[var(--text-muted)]" aria-hidden="true" />
        {t.language.label}
      </span>

      <div className="inline-flex items-center gap-0.5 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface-muted)] p-0.5">
        <button
          type="button"
          onClick={() => setLocale('en')}
          aria-pressed={locale === 'en'}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            locale === 'en'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t.language.english}
        </button>
        <button
          type="button"
          onClick={() => setLocale('te')}
          aria-pressed={locale === 'te'}
          className={`rounded-md px-2.5 py-1 text-xs font-medium transition-colors duration-150 whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent)] ${
            locale === 'te'
              ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-[var(--shadow-sm)]'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          {t.language.telugu}
        </button>
      </div>
    </div>
  );
}
