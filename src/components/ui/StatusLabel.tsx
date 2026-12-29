interface StatusLabelProps {
  active: boolean;
  activeLabel?: string;
  inactiveLabel?: string;
}

/**
 * Unboxed semantic status typography (zero pill enclosures or pulsing dots).
 */
export function StatusLabel({
  active,
  activeLabel = 'Active',
  inactiveLabel = 'Inactive',
}: StatusLabelProps) {
  return (
    <span
      className={`text-xs font-medium ${active ? 'text-emerald-700' : 'text-red-700'}`}
    >
      {active ? activeLabel : inactiveLabel}
    </span>
  );
}
