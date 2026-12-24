import { fireEvent, render, screen, within } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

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

  it('picks a row by its button or anywhere else in it, once per click', () => {
    const onPick = vi.fn()
    const rows = [
      { name: 'WhatsApp', count: '141' },
      { name: 'Tanpa mitra', count: '128' },
    ]
    render(
      <Table
        caption="Prospek"
        columns={columns}
        rows={rows}
        rowKey={(line) => line.name}
        pick={{
          isPicked: ({ name }) => name === 'WhatsApp',
          canPick: ({ name }) => name !== 'Tanpa mitra',
          onPick,
        }}
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'WhatsApp', pressed: true }))
    expect(onPick).toHaveBeenCalledTimes(1)
    fireEvent.click(screen.getByRole('cell', { name: '141' }))
    expect(onPick).toHaveBeenCalledTimes(2)
    expect(onPick).toHaveBeenLastCalledWith(rows[0])

    fireEvent.click(screen.getByRole('cell', { name: '128' }))
    expect(onPick).toHaveBeenCalledTimes(2)
    expect(screen.queryByRole('button', { name: 'Tanpa mitra' })).not.toBeInTheDocument()
  })
})
