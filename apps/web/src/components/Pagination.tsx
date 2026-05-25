type PaginationProps = {
  page: number
  totalPages: number
  total: number
  limit: number
  onPageChange: (page: number) => void
  onLimitChange: (limit: number) => void
}

const PAGE_SIZES = [25, 50, 100] as const

export default function Pagination({
  page,
  totalPages,
  total,
  limit,
  onPageChange,
  onLimitChange,
}: PaginationProps) {
  const start = total === 0 ? 0 : (page - 1) * limit + 1
  const end = Math.min(page * limit, total)

  const pages: number[] = []
  const windowSize = 5
  let startPage = Math.max(1, page - Math.floor(windowSize / 2))
  const endPage = Math.min(totalPages, startPage + windowSize - 1)
  startPage = Math.max(1, endPage - windowSize + 1)
  for (let p = startPage; p <= endPage; p++) pages.push(p)

  return (
    <div
      className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 pt-2"
      data-testid="pagination"
    >
      <p className="text-xs text-neutral-500">
        Showing {start}–{end} of {total} pairs
      </p>
      <div className="flex flex-wrap items-center gap-2">
        <label className="text-xs text-neutral-500 flex items-center gap-2">
          Rows
          <select
            value={limit}
            onChange={(e) => onLimitChange(Number(e.target.value))}
            className="rounded-lg border border-neutral-700 bg-neutral-950 px-2 py-1 text-xs text-neutral-300"
            data-testid="page-size"
          >
            {PAGE_SIZES.map((size) => (
              <option key={size} value={size}>
                {size}
              </option>
            ))}
          </select>
        </label>
        <button
          type="button"
          disabled={page <= 1}
          onClick={() => onPageChange(page - 1)}
          className="rounded-lg border border-neutral-700 px-3 py-1 text-xs text-neutral-300 disabled:opacity-40 hover:bg-neutral-800"
          data-testid="prev-page"
        >
          Prev
        </button>
        {pages.map((p) => (
          <button
            key={p}
            type="button"
            onClick={() => onPageChange(p)}
            className={`rounded-lg px-3 py-1 text-xs font-medium ${
              p === page
                ? 'bg-neutral-100 text-neutral-950'
                : 'border border-neutral-700 text-neutral-400 hover:bg-neutral-800'
            }`}
            data-testid={`page-${p}`}
          >
            {p}
          </button>
        ))}
        <button
          type="button"
          disabled={page >= totalPages}
          onClick={() => onPageChange(page + 1)}
          className="rounded-lg border border-neutral-700 px-3 py-1 text-xs text-neutral-300 disabled:opacity-40 hover:bg-neutral-800"
          data-testid="next-page"
        >
          Next
        </button>
      </div>
    </div>
  )
}
