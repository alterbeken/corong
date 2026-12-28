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
  // Left out where the menu leaves no room for it, below 1280px. The detail of the row has it.
  spare?: boolean
  // A class for its width from tablets on, so that tables below each other line up.
  width?: string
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
  // Under a heading that says the same.
  hideCaption?: boolean
  // The first column names the row.
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string
  // The line the table adds up to, on a color of its own.
  result?: Row
  // What the first column is read out as in front of every cell, if it has more than the name.
  rowName?: (row: Row) => string
  // Below 768px rows become cards. Tables with a few short columns can stay
  // tables, which keeps the numbers comparable down the column. A short card has the name with
  // the action beside it, and one line below, so many fit on a screen. In a tall one the action has a line of its own.
  narrow?: 'cards' | 'short' | 'tall' | 'table'
  // On a color of its own, such as the row the page is filtered by.
  isMarked?: (row: Row) => boolean
}

export function Table<Row>({
  caption,
  hideCaption = false,
  columns,
  rows,
  rowKey,
  rowName,
  result,
  narrow = 'cards',
  isMarked,
}: TableProps<Row>) {
  const cards = narrow !== 'table'
  const tall = narrow === 'tall'
  const short = narrow === 'short' || tall
  // On a tablet many columns need less space in between, and even more smaller text. From
  // 1024px on the menu is beside the page, so up to 1280px there is no more room than that.
  const gap = columns.length > 4 ? 'md:px-2 xl:px-3' : 'md:px-3'
  const text = columns.length > 6 ? 'md:max-xl:text-label' : ''
  // Browsers drop the table semantics of elements that are not displayed as a
  // table, so the cards have to spell them out.
  const role = (name: AriaRole) => (cards ? { role: name } : {})
  const sorts = columns.some(({ sort }) => sort !== undefined)
  const acts = columns.some(({ action }) => action)
  const lastShort = columns.findLastIndex((column) => column.short)
  const mainFigure = columns.findIndex((column) => column.numeric)

  // The detail of the row has these anyway.
  const leftOut = 'max-md:hidden'

  const shortLayout = (column: Column<Row>, index: number) => {
    if (index === 0) {
      return `max-md:col-start-1 max-md:row-start-1 max-md:py-0 max-md:font-semibold ${acts && !tall ? 'max-md:col-span-2' : 'max-md:col-span-3'}`
    }
    if (column.action && tall)
      return 'max-md:col-span-3 max-md:row-start-3 max-md:pt-2.5 max-md:pb-0 max-md:text-left max-md:empty:hidden'
    if (column.action)
      return 'max-md:col-start-3 max-md:row-start-1 max-md:py-0 max-md:empty:hidden'
    if (!column.short) return leftOut
    return `max-md:row-start-2 max-md:self-baseline max-md:py-0 ${index === lastShort ? 'max-md:col-span-2' : ''}`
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
        className={`${colors} ${short ? 'max-md:grid max-md:grid-cols-[auto_1fr_auto] max-md:items-center max-md:gap-x-3 max-md:pt-1.5 max-md:pb-2.5' : cards ? 'max-md:block max-md:py-2.5' : ''}`}
      >
        {columns.map((column, index) => {
          const Cell = index === 0 ? 'th' : 'td'
          const layout = short
            ? shortLayout(column, index)
            : cards
              ? index === 0
                ? 'max-md:block max-md:py-0.5 max-md:font-semibold'
                : column.action === true
                  ? 'max-md:block max-md:pt-2.5 max-md:text-left max-md:empty:hidden'
                  : `${column.long === true ? 'max-md:block max-md:before:block' : 'max-md:flex max-md:justify-between max-md:gap-4'} max-md:py-0.5 max-md:empty:hidden max-md:before:text-left max-md:before:font-normal max-md:before:whitespace-normal max-md:before:content-[attr(data-label)] ${isResult || marked ? '' : 'max-md:before:text-redup'}`
              : ''
          const figure = isResult && index === mainFigure ? 'font-bold md:text-title' : ''
          return (
            <Cell
              key={column.header}
              {...role(index === 0 ? 'rowheader' : 'cell')}
              scope={index === 0 ? 'row' : undefined}
              aria-label={index === 0 ? rowName?.(row) : undefined}
              data-label={column.header}
              className={`px-1.5 py-2 ${acts ? 'align-top' : 'align-baseline'} ${gap} ${column.numeric ? 'text-right whitespace-nowrap tabular-nums' : column.action ? 'text-right' : 'text-left'} ${isResult ? '' : 'font-normal'} ${column.spare ? 'max-xl:hidden' : ''} ${layout} ${figure}`}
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
    <div className="relative min-w-0 md:overflow-x-auto">
      <table
        {...role('table')}
        className={`w-full border-collapse ${cards ? 'max-md:block' : ''} ${text}`}
      >
        <caption
          className={
            hideCaption
              ? 'sr-only'
              : `pb-2 text-left text-body font-semibold ${cards ? 'max-md:block' : ''}`
          }
        >
          {caption}
        </caption>
        <thead
          {...role('rowgroup')}
          className={cards ? (sorts ? 'max-md:hidden' : 'max-md:sr-only') : ''}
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
                className={`px-1.5 py-1.5 align-bottom text-label font-normal text-redup ${gap} ${column.numeric ? 'text-right' : 'text-left'} ${short && index > 0 && !column.action && !column.short ? leftOut : ''} ${column.spare ? 'max-xl:hidden' : ''} ${column.width ?? ''}`}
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
        <tbody {...role('rowgroup')} className={cards ? 'max-md:block' : ''}>
          {rows.map((row) => renderRow(row, false))}
        </tbody>
        {result !== undefined && (
          <tfoot {...role('rowgroup')} className={cards ? 'max-md:block' : ''}>
            {renderRow(result, true)}
          </tfoot>
        )}
      </table>
    </div>
  )
}
