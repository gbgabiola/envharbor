import { Button } from './button';
interface PaginationProps {
  /** Names the page navigation for screen readers, such as "Comparison pages". */
  label: string;
  pageIndex: number;
  pageCount: number;
  disabled?: boolean;
  size?: 'default' | 'sm';
  onPageChange: (pageIndex: number) => void;
}
/** Previous and Next buttons around a "Page N of M" count; renders nothing for a single page. */
export function Pagination({
  label,
  pageIndex,
  pageCount,
  disabled = false,
  size,
  onPageChange,
}: PaginationProps) {
  if (pageCount <= 1) return null;
  return (
    <nav className="comparison-pagination" aria-label={label}>
      <Button
        variant="outline"
        size={size}
        disabled={disabled || pageIndex === 0}
        onClick={() => onPageChange(pageIndex - 1)}
      >
        Previous
      </Button>
      <span>
        Page {pageIndex + 1} of {pageCount}
      </span>
      <Button
        variant="outline"
        size={size}
        disabled={disabled || pageIndex + 1 === pageCount}
        onClick={() => onPageChange(pageIndex + 1)}
      >
        Next
      </Button>
    </nav>
  );
}
