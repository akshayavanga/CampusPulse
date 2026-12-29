import type { HTMLAttributes, ReactNode } from 'react';

export type BadgeVariant = 'neutral' | 'accent' | 'success' | 'warning' | 'danger' | 'info';

const VARIANT_CLASSES: Record<BadgeVariant, string> = {
  neutral:
    'bg-[var(--bg-surface-muted)] text-[var(--text-secondary)] border-[var(--border-subtle)]',
  accent:
    'bg-[var(--accent-soft)] text-[var(--accent-text)] border-transparent',
  success:
    'bg-[var(--success-bg)] text-[var(--success-text)] border-[var(--success-border)]',
  warning:
    'bg-[var(--warning-bg)] text-[var(--warning-text)] border-[var(--warning-border)]',
  danger:
    'bg-[var(--danger-bg)] text-[var(--danger-text)] border-[var(--danger-border)]',
  info:
    'bg-[var(--info-bg)] text-[var(--info-text)] border-[var(--info-border)]',
};

interface BadgeProps extends HTMLAttributes<HTMLSpanElement> {
  variant?: BadgeVariant;
  children: ReactNode;
}

export function Badge({
  variant = 'neutral',
  className = '',
  children,
  ...rest
}: BadgeProps) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-[11px] font-medium leading-4 whitespace-nowrap ${VARIANT_CLASSES[variant]} ${className}`}
      {...rest}
    >
      {children}
    </span>
  );
}
