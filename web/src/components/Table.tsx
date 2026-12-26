import type { AriaRole, ReactNode } from 'react'

export interface SortState {
  // Undefined while another column decides the order.
  direction: 'asc' | 'desc' | undefined
  toggle: () => void
}

export interface Column<Row> {
  header: string
  numeric?: boolean
  // Whole sentences. On a card they go below their label instead of beside it.
  long?: boolean
  // The header becomes a button. Cards have no headers, so a page that has them
  // needs another way to sort on phones.
  sort?: SortState
  // What can be done with the row. Its header is only read out, and on a card it is at the
  // bottom without one.
  action?: boolean
  // Stays on a short card, see narrow. The name and the action are always there.
  short?: boolean
  cell: (row: Row) => ReactNode
}

function SortMark({ direction }: { direction: SortState['direction'] }) {
  return (
    <svg
      width="8"
      height="6"
      aria-hidden="true"
      className={`mx-1 inline-block align-middle ${direction === undefined ? 'invisible' : ''}`}
    >
      <path d={direction === 'asc' ? 'M0 6L4 0L8 6Z' : 'M0 0L4 6L8 0Z'} fill="currentColor" />
    </svg>
  )
}

interface TableProps<Row> {
  caption: string
  // The first column names the row.
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string
  // The line the table adds up to, on a color of its own.
  result?: Row
  // Below 640px rows become cards. Tables with a few short columns can stay
  // tables, which keeps the numbers comparable down the column. A short card has the name with
  // the action beside it, and one line below, so many fit on a screen.
  narrow?: 'cards' | 'short' | 'table'
  // On a color of its own, such as the row the page is filtered by.
  isMarked?: (row: Row) => boolean
}

export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  result,
  narrow = 'cards',
  isMarked,
}: TableProps<Row>) {
  const cards = narrow !== 'table'
  const short = narrow === 'short'
  // On a tablet many columns need less space in between, and even more smaller text. From
  // 1024px on the menu is beside the page, so up to 1280px there is no more room than that.
  const gap = columns.length > 4 ? 'sm:px-2 xl:px-3' : 'sm:px-3'
  const text = columns.length > 6 ? 'sm:max-xl:text-label' : ''
  // Browsers drop the table semantics of elements that are not displayed as a
  // table, so the cards have to spell them out.
  const role = (name: AriaRole) => (cards ? { role: name } : {})
  const sorts = columns.some(({ sort }) => sort !== undefined)
  const acts = columns.some(({ action }) => action)
  const lastShort = columns.findLastIndex((column) => column.short)
  const mainFigure = columns.findIndex((column) => column.numeric)

  // The detail of the row has these anyway. Up to 768px there is no room for all columns and
  // the action either, and numbers are the widest.
  const leftOut = (column: Column<Row>) =>
    column.numeric === true ? 'max-md:hidden' : 'max-sm:hidden'

  const shortLayout = (column: Column<Row>, index: number) => {
    if (index === 0) {
      return `max-sm:col-start-1 max-sm:row-start-1 max-sm:py-0 max-sm:font-semibold ${acts ? 'max-sm:col-span-2' : 'max-sm:col-span-3'}`
    }
    if (column.action)
      return 'max-sm:col-start-3 max-sm:row-start-1 max-sm:py-0 max-sm:empty:hidden'
    if (!column.short) return leftOut(column)
    return `max-sm:row-start-2 max-sm:py-0 ${index === lastShort ? 'max-sm:col-span-2' : ''}`
  }

  const renderRow = (row: Row, isResult: boolean) => {
    const marked = !isResult && isMarked?.(row) === true
    const colors = isResult
      ? 'bg-lembut font-semibold'
      : `border-garis not-first:border-t ${marked ? 'bg-lembut' : ''}`
    return (
      <tr
        key={rowKey(row)}
        {...role('row')}
        className={`${colors} ${short ? 'max-sm:grid max-sm:grid-cols-[auto_1fr_auto] max-sm:items-center max-sm:gap-x-3 max-sm:pt-1.5 max-sm:pb-2.5' : cards ? 'max-sm:block max-sm:py-2.5' : ''}`}
      >
        {columns.map((column, index) => {
          const Cell = index === 0 ? 'th' : 'td'
          const layout = short
            ? shortLayout(column, index)
            : cards
              ? index === 0
                ? 'max-sm:block max-sm:py-0.5 max-sm:font-semibold'
                : column.action === true
                  ? 'max-sm:block max-sm:pt-2.5 max-sm:text-left max-sm:empty:hidden'
                  : `${column.long === true ? 'max-sm:block max-sm:before:block' : 'max-sm:flex max-sm:justify-between max-sm:gap-4'} max-sm:py-0.5 max-sm:empty:hidden max-sm:before:text-left max-sm:before:font-normal max-sm:before:whitespace-normal max-sm:before:content-[attr(data-label)] ${isResult || marked ? '' : 'max-sm:before:text-redup'}`
              : ''
          const figure = isResult && index === mainFigure ? 'font-bold sm:text-title' : ''
          return (
            <Cell
              key={column.header}
              {...role(index === 0 ? 'rowheader' : 'cell')}
              scope={index === 0 ? 'row' : undefined}
              data-label={column.header}
              className={`px-1.5 py-2 ${acts ? 'align-top' : 'align-baseline'} ${gap} ${column.numeric ? 'text-right whitespace-nowrap tabular-nums' : column.action ? 'text-right' : 'text-left'} ${isResult ? '' : 'font-normal'} ${layout} ${figure}`}
            >
              {column.cell(row)}
            </Cell>
          )
        })}
      </tr>
    )
  }

  return (
    // Very long names and numbers may need more than a tablet has. Only then it scrolls.
    <div className="relative min-w-0 sm:overflow-x-auto">
      <table
        {...role('table')}
        className={`w-full border-collapse ${cards ? 'max-sm:block' : ''} ${text}`}
      >
        <caption
          className={`pb-2 text-left text-body font-semibold ${cards ? 'max-sm:block' : ''}`}
        >
          {caption}
        </caption>
        <thead
          {...role('rowgroup')}
          className={cards ? (sorts ? 'max-sm:hidden' : 'max-sm:sr-only') : ''}
        >
          <tr {...role('row')}>
            {columns.map((column, index) => (
              <th
                key={column.header}
                {...role('columnheader')}
                scope="col"
                aria-sort={
                  column.sort?.direction &&
                  (column.sort.direction === 'asc' ? 'ascending' : 'descending')
                }
                className={`px-1.5 py-1.5 align-bottom text-label font-normal text-redup ${gap} ${column.numeric ? 'text-right' : 'text-left'} ${short && index > 0 && !column.action && !column.short ? leftOut(column) : ''}`}
              >
                {column.sort === undefined ? (
                  column.action === true ? (
                    <span className="sr-only">{column.header}</span>
                  ) : (
                    column.header
                  )
                ) : (
                  <button
                    type="button"
                    onClick={column.sort.toggle}
                    className={`min-h-6 cursor-pointer rounded-titik underline underline-offset-2 max-md:min-h-11 ${column.numeric ? 'text-right' : 'text-left'} ${column.sort.direction === undefined ? '' : 'font-semibold text-tinta'}`}
                  >
                    {/* On the inside, so the header lines up with its column. */}
                    {column.numeric === true && <SortMark direction={column.sort.direction} />}
                    {column.header}
                    {column.numeric !== true && <SortMark direction={column.sort.direction} />}
                  </button>
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody {...role('rowgroup')} className={cards ? 'max-sm:block' : ''}>
          {rows.map((row) => renderRow(row, false))}
        </tbody>
        {result !== undefined && (
          <tfoot {...role('rowgroup')} className={cards ? 'max-sm:block' : ''}>
            {renderRow(result, true)}
          </tfoot>
        )}
      </table>
    </div>
  )
}
