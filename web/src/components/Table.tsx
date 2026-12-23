import type { ReactNode } from 'react'

export interface Column<Row> {
  header: string
  numeric?: boolean
  cell: (row: Row) => ReactNode
}

interface TableProps<Row> {
  caption: string
  // The first column names the row.
  columns: Column<Row>[]
  rows: Row[]
  rowKey: (row: Row) => string
  // The line the table adds up to, drawn on the result color.
  result?: Row
  // Below 640px rows become cards. Tables with a few short columns can stay
  // tables, which keeps the numbers comparable down the column.
  narrow?: 'cards' | 'table'
}

export function Table<Row>({
  caption,
  columns,
  rows,
  rowKey,
  result,
  narrow = 'cards',
}: TableProps<Row>) {
  const cards = narrow === 'cards'
  const mainFigure = columns.findIndex((column) => column.numeric)

  const renderRow = (row: Row, isResult: boolean) => (
    <tr
      key={rowKey(row)}
      className={`${isResult ? 'bg-rangkap font-semibold' : 'border-karbon not-first:border-t'} ${cards ? 'max-sm:block max-sm:py-2' : ''}`}
    >
      {columns.map((column, index) => {
        const Cell = index === 0 ? 'th' : 'td'
        const layout = cards
          ? index === 0
            ? 'max-sm:block max-sm:font-semibold'
            : `max-sm:flex max-sm:justify-between max-sm:gap-4 max-sm:before:font-normal max-sm:before:content-[attr(data-label)] ${isResult ? '' : 'max-sm:before:text-karbon'}`
          : ''
        const figure =
          isResult && index === mainFigure
            ? 'font-bold sm:text-total sm:font-stretch-semi-expanded'
            : ''
        return (
          <Cell
            key={column.header}
            scope={index === 0 ? 'row' : undefined}
            data-label={column.header}
            className={`px-1.5 py-1 align-baseline sm:px-3 ${column.numeric ? 'text-right whitespace-nowrap tabular-nums' : 'text-left'} ${isResult ? '' : 'font-normal'} ${layout} ${figure}`}
          >
            {column.cell(row)}
          </Cell>
        )
      })}
    </tr>
  )

  return (
    <table className={`w-full border-collapse ${cards ? 'max-sm:block' : ''}`}>
      <caption
        className={`px-1.5 pb-2 text-left font-semibold sm:px-3 ${cards ? 'max-sm:block' : ''}`}
      >
        {caption}
      </caption>
      <thead className={cards ? 'max-sm:sr-only' : ''}>
        <tr>
          {columns.map((column) => (
            <th
              key={column.header}
              scope="col"
              className={`px-1.5 py-1 align-bottom text-label font-normal font-stretch-semi-condensed text-karbon sm:px-3 ${column.numeric ? 'text-right' : 'text-left'}`}
            >
              {column.header}
            </th>
          ))}
        </tr>
      </thead>
      <tbody className={cards ? 'max-sm:block' : ''}>
        {rows.map((row) => renderRow(row, false))}
      </tbody>
      {result !== undefined && (
        <tfoot className={cards ? 'max-sm:block' : ''}>{renderRow(result, true)}</tfoot>
      )}
    </table>
  )
}
