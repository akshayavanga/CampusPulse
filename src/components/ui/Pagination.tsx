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

  return (
    <div className="flex flex-col gap-3 border-t border-slate-200 px-6 py-3.5 sm:flex-row sm:items-center sm:justify-between">
      <p className="text-xs text-slate-500 tabular-nums">
        {total === 0 ? (
          `0 ${itemLabel}`
        ) : (
          <>
            Showing <span className="font-medium text-slate-800">{start}–{end}</span> of{' '}
            <span className="font-medium text-slate-800">{total}</span> {itemLabel}
          </>
        )}
      </p>

      <div className="flex items-center gap-2">
        <span className="mr-1 text-xs text-slate-500 tabular-nums">
          Page <span className="font-medium text-slate-800">{page}</span> of{' '}
          <span className="font-medium text-slate-800">{Math.max(1, totalPages)}</span>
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
