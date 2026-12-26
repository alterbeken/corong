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
  cell: (row: Row) => ReactNode
}

// Rows that can be chosen, for example to filter by them. The first cell is the
// button, a click anywhere in the row does the same.
export interface Pick<Row> {
  isPicked: (row: Row) => boolean
  canPick: (row: Row) => boolean
  onPick: (row: Row) => void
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
  // tables, which keeps the numbers comparable down the column.
  narrow?: 'cards' | 'table'
  pick?: Pick<Row>
}

export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  result,
  narrow = 'cards',
  pick,
}: TableProps<Row>) {
  const cards = narrow === 'cards'
  // On a tablet many columns need less space in between, and even more smaller text. From
  // 1024px on the menu is beside the page, so up to 1280px there is no more room than that.
  const gap = columns.length > 4 ? 'sm:px-2 xl:px-3' : 'sm:px-3'
  const text = columns.length > 6 ? 'sm:max-xl:text-label' : ''
  // Browsers drop the table semantics of elements that are not displayed as a
  // table, so the cards have to spell them out.
  const role = (name: AriaRole) => (cards ? { role: name } : {})
  const sorts = columns.some(({ sort }) => sort !== undefined)
  const mainFigure = columns.findIndex((column) => column.numeric)

  const renderRow = (row: Row, isResult: boolean) => {
    const canPick = !isResult && pick?.canPick(row) === true
    const picked = canPick && pick.isPicked(row)
    const colors = isResult
      ? 'bg-lembut font-semibold'
      : `border-garis not-first:border-t ${picked ? 'bg-lembut' : canPick ? 'hover:bg-latar' : ''}`
    return (
      <tr
        key={rowKey(row)}
        {...role('row')}
        // The button in the first cell has no handler of its own: its clicks, also
        // those from the keyboard, arrive here.
        onClick={
          canPick
            ? ({ detail }) => {
                // Dragging over a number to copy it also ends in a click. Clicks
                // from the keyboard have no detail.
                if (detail > 0 && window.getSelection()?.isCollapsed === false) return
                pick.onPick(row)
              }
            : undefined
        }
        className={`${colors} ${canPick ? 'cursor-pointer' : ''} ${cards ? 'max-sm:block max-sm:py-2.5' : ''}`}
      >
        {columns.map((column, index) => {
          const Cell = index === 0 ? 'th' : 'td'
          const layout = cards
            ? index === 0
              ? 'max-sm:block max-sm:py-0.5 max-sm:font-semibold'
              : `${column.long === true ? 'max-sm:block max-sm:before:block' : 'max-sm:flex max-sm:justify-between max-sm:gap-4'} max-sm:py-0.5 max-sm:empty:hidden max-sm:before:text-left max-sm:before:font-normal max-sm:before:whitespace-normal max-sm:before:content-[attr(data-label)] ${isResult || picked ? '' : 'max-sm:before:text-redup'}`
            : ''
          const figure = isResult && index === mainFigure ? 'font-bold sm:text-title' : ''
          return (
            <Cell
              key={column.header}
              {...role(index === 0 ? 'rowheader' : 'cell')}
              scope={index === 0 ? 'row' : undefined}
              data-label={column.header}
              className={`px-1.5 py-2 ${pick === undefined ? 'align-baseline' : 'align-top'} ${gap} ${column.numeric ? 'text-right whitespace-nowrap tabular-nums' : 'text-left'} ${isResult ? '' : 'font-normal'} ${layout} ${figure}`}
            >
              {index === 0 && canPick ? (
                <button
                  type="button"
                  aria-pressed={picked}
                  className="cursor-pointer rounded-titik text-left font-semibold text-aksen underline underline-offset-2"
                >
                  {column.cell(row)}
                </button>
              ) : (
                column.cell(row)
              )}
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
            {columns.map((column) => (
              <th
                key={column.header}
                {...role('columnheader')}
                scope="col"
                aria-sort={
                  column.sort?.direction &&
                  (column.sort.direction === 'asc' ? 'ascending' : 'descending')
                }
                className={`px-1.5 py-1.5 align-bottom text-label font-normal text-redup ${gap} ${column.numeric ? 'text-right' : 'text-left'}`}
              >
                {column.sort === undefined ? (
                  column.header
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
