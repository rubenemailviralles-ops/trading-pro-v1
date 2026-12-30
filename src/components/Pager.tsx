import React, { useState } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';

/** Splits a long list into pages. The page falls back when the list gets shorter. */
export function usePages<T>(items: T[], size: number) {
  const [wanted, setPage] = useState(0);
  const pageCount = Math.max(1, Math.ceil(items.length / size));
  const page = Math.min(wanted, pageCount - 1);
  return { page, setPage, pageCount, size, total: items.length, shown: items.slice(page * size, (page + 1) * size) };
}

interface PagerProps {
  pages: Omit<ReturnType<typeof usePages>, 'shown'>;
  /** What the list holds, such as "trades" */
  name: string;
}

export const Pager: React.FC<PagerProps> = ({ pages: { page, setPage, pageCount, size, total }, name }) => {
  if (pageCount === 1) return null;
  return (
    <nav className="pager" aria-label={`Pages of ${name}`}>
      <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}><ChevronLeft className="w-4 h-4" /></button>
      <span aria-live="polite">{page * size + 1} to {Math.min(total, (page + 1) * size)} of {total}</span>
      <button type="button" aria-label="Next page" disabled={page === pageCount - 1} onClick={() => setPage(page + 1)}><ChevronRight className="w-4 h-4" /></button>
    </nav>
  );
};
