interface StatusLabelProps {
  active: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
}

/**
 * Unboxed semantic status typography using theme-aware CSS tokens.
 */
export function StatusLabel({
  active,
  activeLabel = 'Active',
  inactiveLabel = 'Inactive',
}: StatusLabelProps) {
  return (
    <span
      className={`text-xs font-medium ${
        active ? 'text-[var(--success-text)]' : 'text-[var(--danger-text)]'
      }`}
    >
      {active ? activeLabel : inactiveLabel}
    </span>
  );
}
