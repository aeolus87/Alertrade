export type DashboardTableAlign = 'left' | 'right'

export type DashboardTableColumn = {
  key: string
  header: string
  colClass: string
  cellClass: string
  align: DashboardTableAlign
  srOnly?: boolean
}

export const DASHBOARD_TABLE_COLUMNS: DashboardTableColumn[] = [
  {
    key: 'watch',
    header: 'Watch',
    colClass: 'w-[2rem]',
    cellClass: 'w-[2rem] px-1',
    align: 'left',
    srOnly: true,
  },
  {
    key: 'asset',
    header: 'Asset',
    colClass: 'w-[11rem]',
    cellClass: 'w-[11rem] min-w-0 px-1.5 overflow-hidden',
    align: 'left',
  },
  {
    key: 'price',
    header: 'Price',
    colClass: 'w-[5.5rem]',
    cellClass: 'w-[5.5rem] px-1.5',
    align: 'right',
  },
  {
    key: 'change',
    header: '24h',
    colClass: 'w-[4rem]',
    cellClass: 'w-[4rem] px-1.5',
    align: 'right',
  },
  {
    key: 'trend',
    header: 'Trend',
    colClass: 'w-[4.5rem] hidden sm:table-cell',
    cellClass: 'w-[4.5rem] px-1.5 hidden sm:table-cell',
    align: 'left',
  },
  {
    key: 'setups',
    header: 'Setups',
    colClass: 'min-w-[7rem]',
    cellClass: 'min-w-[7rem] px-1.5 whitespace-normal',
    align: 'left',
  },
  {
    key: 'conf',
    header: 'Conf',
    colClass: 'w-[5.5rem]',
    cellClass: 'w-[5.5rem] px-1.5',
    align: 'left',
  },
  {
    key: 'vol',
    header: 'Vol',
    colClass: 'w-[4.5rem] hidden md:table-cell',
    cellClass: 'w-[4.5rem] px-1.5 hidden md:table-cell',
    align: 'right',
  },
  {
    key: 'action',
    header: 'View',
    colClass: 'w-[2rem]',
    cellClass: 'w-[2rem] px-1',
    align: 'right',
    srOnly: true,
  },
]

export const dashboardTableClass =
  'w-full table-fixed border-collapse text-xs'

export function dashboardHeaderClass(col: DashboardTableColumn): string {
  const align = col.align === 'right' ? 'text-right' : 'text-left'
  return `${col.cellClass} py-1 ${align}`
}

export function dashboardCellClass(col: DashboardTableColumn): string {
  const align = col.align === 'right' ? 'text-right' : 'text-left'
  return `${col.cellClass} py-1 tabular-nums leading-tight ${align}`
}
