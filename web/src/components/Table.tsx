import type { AriaRole, ReactNode } from 'react'

export interface Column<Row> {
  header: string
  numeric?: boolean
  // Whole sentences. On a card they go below their label instead of beside it.
  long?: boolean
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
  // Browsers drop the table semantics of elements that are not displayed as a
  // table, so the cards have to spell them out.
  const role = (name: AriaRole) => (cards ? { role: name } : {})
  const mainFigure = columns.findIndex((column) => column.numeric)

  const renderRow = (row: Row, isResult: boolean) => (
    <tr
      key={rowKey(row)}
      {...role('row')}
      className={`${isResult ? 'bg-rangkap font-semibold' : 'border-karbon not-first:border-t'} ${cards ? 'max-sm:block max-sm:py-2' : ''}`}
    >
      {columns.map((column, index) => {
        const Cell = index === 0 ? 'th' : 'td'
        const layout = cards
          ? index === 0
            ? 'max-sm:block max-sm:font-semibold'
            : `${column.long === true ? 'max-sm:block max-sm:before:block' : 'max-sm:flex max-sm:justify-between max-sm:gap-4'} max-sm:before:font-normal max-sm:before:content-[attr(data-label)] ${isResult ? '' : 'max-sm:before:text-karbon'}`
          : ''
        const figure =
          isResult && index === mainFigure
            ? 'font-bold sm:text-total sm:font-stretch-semi-expanded'
            : ''
        return (
          <Cell
            key={column.header}
            {...role(index === 0 ? 'rowheader' : 'cell')}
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
    <table {...role('table')} className={`w-full border-collapse ${cards ? 'max-sm:block' : ''}`}>
      <caption
        className={`px-1.5 pb-2 text-left font-semibold sm:px-3 ${cards ? 'max-sm:block' : ''}`}
      >
        {caption}
      </caption>
      <thead {...role('rowgroup')} className={cards ? 'max-sm:sr-only' : ''}>
        <tr {...role('row')}>
          {columns.map((column) => (
            <th
              key={column.header}
              {...role('columnheader')}
              scope="col"
              className={`px-1.5 py-1 align-bottom text-label font-normal font-stretch-semi-condensed text-karbon sm:px-3 ${column.numeric ? 'text-right' : 'text-left'}`}
            >
              {column.header}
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
  )
}
