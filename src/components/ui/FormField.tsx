import type {
  InputHTMLAttributes,
  ReactNode,
  SelectHTMLAttributes,
  TextareaHTMLAttributes,
} from 'react';

interface BaseFieldProps {
  id: string;
  label: string;
  error?: string;
  hint?: string;
  rightMeta?: ReactNode;
}

const INPUT_BASE =
  'mt-1.5 w-full rounded-lg border bg-[var(--bg-surface)] px-3 text-sm text-[var(--text-primary)] placeholder:text-[var(--text-muted)] transition-colors focus:outline-none focus:ring-2 disabled:cursor-not-allowed disabled:bg-[var(--bg-surface-muted)] disabled:text-[var(--text-muted)]';

function borderClasses(hasError: boolean): string {
  return hasError
    ? 'border-[var(--danger-border)] focus:border-rose-500 focus:ring-rose-500/20'
    : 'border-[var(--border-strong)] focus:border-[var(--accent)] focus:ring-[var(--accent)]/20';
}

function FieldLabelRow({
  id,
  label,
  required,
  rightMeta,
}: {
  id: string;
  label: string;
  required?: boolean;
  rightMeta?: ReactNode;
}) {
  return (
    <div className="flex items-center justify-between gap-2">
      <label htmlFor={id} className="block text-xs font-medium text-[var(--text-secondary)]">
        {label}
        {required ? <span className="ml-0.5 text-[var(--danger-text)]" aria-hidden="true">*</span> : null}
      </label>
      {rightMeta ? <div className="text-xs text-[var(--text-muted)]">{rightMeta}</div> : null}
    </div>
  );
}

function FieldFeedback({ id, error, hint }: { id: string; error?: string; hint?: string }) {
  if (error) {
    return (
      <p id={`${id}-error`} role="alert" className="mt-1.5 text-xs text-[var(--danger-text)]">
        {error}
      </p>
    );
  }
  if (hint) {
    return (
      <p id={`${id}-hint`} className="mt-1.5 text-xs text-[var(--text-muted)]">
        {hint}
      </p>
    );
  }
  return null;
}

export function InputField({
  id,
  label,
  error,
  hint,
  rightMeta,
  required,
  className = '',
  ...rest
}: BaseFieldProps & InputHTMLAttributes<HTMLInputElement>) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div>
      <FieldLabelRow id={id} label={label} required={required} rightMeta={rightMeta} />
      <input
        id={id}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`${INPUT_BASE} h-10 ${borderClasses(Boolean(error))} ${className}`}
        {...rest}
      />
      <FieldFeedback id={id} error={error} hint={hint} />
    </div>
  );
}

export function TextareaField({
  id,
  label,
  error,
  hint,
  rightMeta,
  required,
  rows = 4,
  className = '',
  ...rest
}: BaseFieldProps & TextareaHTMLAttributes<HTMLTextAreaElement>) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div>
      <FieldLabelRow id={id} label={label} required={required} rightMeta={rightMeta} />
      <textarea
        id={id}
        rows={rows}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`${INPUT_BASE} py-2.5 leading-relaxed ${borderClasses(Boolean(error))} ${className}`}
        {...rest}
      />
      <FieldFeedback id={id} error={error} hint={hint} />
    </div>
  );
}

export function SelectField({
  id,
  label,
  error,
  hint,
  rightMeta,
  required,
  className = '',
  children,
  ...rest
}: BaseFieldProps & SelectHTMLAttributes<HTMLSelectElement>) {
  const describedBy = error ? `${id}-error` : hint ? `${id}-hint` : undefined;
  return (
    <div>
      <FieldLabelRow id={id} label={label} required={required} rightMeta={rightMeta} />
      <select
        id={id}
        required={required}
        aria-invalid={Boolean(error)}
        aria-describedby={describedBy}
        className={`${INPUT_BASE} h-10 ${borderClasses(Boolean(error))} ${className}`}
        {...rest}
      >
        {children}
      </select>
      <FieldFeedback id={id} error={error} hint={hint} />
    </div>
  );
}
