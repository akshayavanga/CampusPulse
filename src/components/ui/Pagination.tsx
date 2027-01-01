import { ChevronLeft, ChevronRight } from 'lucide-react';
import type { PaginationMeta } from '../../types/api.ts';
import { Button } from './Button.tsx';

interface PaginationProps {
  pagination: PaginationMeta;
  onPageChange: (page: number) => void;
  disabled?: boolean;
  itemLabel?: string;
}

export function Pagination({
  pagination,
  onPageChange,
  disabled = false,
  itemLabel = 'results',
}: PaginationProps) {
  const { page, pageSize, total, totalPages } = pagination;
  const start = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const end = Math.min(page * pageSize, total);

  if (total === 0) return null;

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] px-5 py-3 shadow-[var(--shadow-sm)] sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-[var(--text-muted)] tabular-nums">
        Showing <span className="font-medium text-[var(--text-primary)]">{start}–{end}</span> of{' '}
        <span className="font-medium text-[var(--text-primary)]">{total}</span> {itemLabel}
      </p>

      <div className="flex items-center gap-2">
        <span className="mr-1 text-xs text-[var(--text-muted)] tabular-nums">
          Page <span className="font-medium text-[var(--text-primary)]">{page}</span> of{' '}
          <span className="font-medium text-[var(--text-primary)]">{Math.max(1, totalPages)}</span>
        </span>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || page <= 1}
          onClick={() => onPageChange(page - 1)}
          leftIcon={<ChevronLeft className="h-3.5 w-3.5" />}
        >
          Previous
        </Button>
        <Button
          variant="secondary"
          size="sm"
          disabled={disabled || page >= totalPages || totalPages <= 1}
          onClick={() => onPageChange(page + 1)}
        >
          <span>Next</span>
          <ChevronRight className="h-3.5 w-3.5" />
        </Button>
      </div>
    </div>
  );
}
