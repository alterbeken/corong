import { render, screen, within } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { Table } from './Table'

interface Line {
  name: string
  count: string
}

const columns = [
  { header: 'Tahap', cell: (line: Line) => line.name },
  { header: 'Jumlah', numeric: true, cell: (line: Line) => line.count },
]

describe('Table', () => {
  it('names the table, its columns and its rows', () => {
    render(
      <Table
        caption="Prospek"
        columns={columns}
        rows={[{ name: 'Dihubungi', count: '268' }]}
        rowKey={(line) => line.name}
      />,
    )

    const table = screen.getByRole('table', { name: 'Prospek' })
    expect(within(table).getByRole('columnheader', { name: 'Jumlah' })).toBeInTheDocument()
    const row = within(table).getByRole('row', { name: 'Dihubungi 268' })
    expect(within(row).getByRole('rowheader')).toHaveTextContent('Dihubungi')
  })

  it('stays a table for screen readers when the rows become cards', () => {
    const table = (narrow: 'cards' | 'table') => {
      const { container } = render(
        <Table
          caption="Prospek"
          columns={columns}
          rows={[{ name: 'Dihubungi', count: '268' }]}
          rowKey={(line) => line.name}
          narrow={narrow}
        />,
      )
      return [...container.querySelectorAll('table, table :not(caption)')].map((element) =>
        element.getAttribute('role'),
      )
    }
    const header = ['rowgroup', 'row', 'columnheader', 'columnheader']
    expect(table('cards')).toEqual(['table', ...header, 'rowgroup', 'row', 'rowheader', 'cell'])
    expect(table('table').every((role) => role === null)).toBe(true)
  })

  it('puts the result after the other rows', () => {
    render(
      <Table
        caption="Prospek"
        columns={columns}
        rows={[{ name: 'Masuk', count: '347' }]}
        rowKey={(line) => line.name}
        result={{ name: 'Menang', count: '64' }}
      />,
    )

    expect(screen.getAllByRole('row').at(-1)).toHaveTextContent('Menang64')
  })

  it('keeps the name, the action and what is short on a short card', () => {
    render(
      <Table
        caption="Prospek"
        columns={[
          { header: 'Nama', cell: () => 'Rizal' },
          { header: 'Tahap', short: true, cell: () => 'Baru' },
          { header: 'Mitra', cell: () => 'Darma' },
          { header: 'Tombol', action: true, cell: () => 'Buka' },
        ]}
        rows={[0]}
        rowKey={String}
        narrow="short"
      />,
    )
    const hidden = (role: 'cell' | 'columnheader') =>
      screen
        .getAllByRole(role)
        .filter(({ classList }) => classList.contains('max-md:hidden'))
        .map(({ textContent }) => textContent)
    // A header without its cells would count one column too many.
    expect(hidden('cell')).toEqual(['Darma'])
    expect(hidden('columnheader')).toEqual(['Mitra'])
  })

  it('has an action per row, whose header is only read out, and marks a row', () => {
    const rows = [
      { name: 'WhatsApp', count: '141' },
      { name: 'Tanpa mitra', count: '128' },
    ]
    render(
      <Table
        caption="Prospek"
        columns={[
          ...columns,
          {
            header: 'Filter',
            action: true,
            cell: ({ name }: Line) => (name === 'WhatsApp' ? <button>Lepas</button> : null),
          },
        ]}
        rows={rows}
        rowKey={(line) => line.name}
        isMarked={({ name }) => name === 'WhatsApp'}
      />,
    )
    const header = screen.getByRole('columnheader', { name: 'Filter' })
    expect(header.firstElementChild).toHaveClass('sr-only')
    const [, marked, other] = screen.getAllByRole('row')
    expect(marked).toHaveClass('bg-lembut')
    expect(other).not.toHaveClass('bg-lembut')
    expect(screen.getAllByRole('button')).toHaveLength(1)
  })
})
