import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Confirm } from './Confirm'
import { FileField } from './FileField'
import { KpiStrip, KpiTile } from './Kpi'
import { SelectField } from './SelectField'
import { Timeline } from './Timeline'

describe('SelectField', () => {
  it('has a label, an empty choice and an error', () => {
    render(
      <SelectField
        label="Mitra"
        placeholder="Pilih mitra"
        options={[{ value: 'a', label: 'Tukang Pak Darma' }]}
        error="Pilih salah satu."
      />,
    )
    const select = screen.getByRole('combobox', { name: 'Mitra' })
    expect(select).toHaveValue('')
    expect(select).toBeInvalid()
    expect(select).toHaveAccessibleDescription('Pilih salah satu.')
  })
})

describe('FileField', () => {
  it('has a label and a hint', () => {
    render(<FileField label="Berkas CSV" hint="Paling besar 10 MB." />)
    expect(screen.getByLabelText('Berkas CSV')).toHaveAccessibleDescription('Paling besar 10 MB.')
  })
})

describe('Confirm', () => {
  const show = (busy = false) => {
    const onConfirm = vi.fn()
    const onCancel = vi.fn()
    render(
      <Confirm
        question="Hapus prospek?"
        action="Hapus"
        cancel="Batal"
        busy={busy}
        onConfirm={onConfirm}
        onCancel={onCancel}
      />,
    )
    return { onConfirm, onCancel, box: screen.getByRole('group', { name: 'Hapus prospek?' }) }
  }

  it('takes the focus and does nothing by itself', () => {
    const { box, onConfirm, onCancel } = show()
    expect(box).toHaveFocus()
    expect(onConfirm).not.toHaveBeenCalled()
    expect(onCancel).not.toHaveBeenCalled()
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }))
    expect(onConfirm).toHaveBeenCalledOnce()
  })

  it('gives the focus back to the button that opened it', () => {
    const noop = () => undefined
    const { rerender } = render(<button>Buka</button>)
    screen.getByRole('button', { name: 'Buka' }).focus()
    rerender(
      <>
        <button>Buka</button>
        <Confirm question="?" action="Ya" cancel="Batal" onConfirm={noop} onCancel={noop} />
      </>,
    )
    expect(screen.getByRole('group')).toHaveFocus()
    rerender(<button>Buka</button>)
    expect(screen.getByRole('button', { name: 'Buka' })).toHaveFocus()
  })

  it('cannot be cancelled or sent again while it runs', () => {
    const { onConfirm, onCancel } = show(true)
    fireEvent.click(screen.getByRole('button', { name: 'Batal' }))
    fireEvent.click(screen.getByRole('button', { name: 'Hapus' }))
    expect(onCancel).not.toHaveBeenCalled()
    expect(onConfirm).not.toHaveBeenCalled()
  })
})

describe('KpiTile', () => {
  it('ties the figure to its label', () => {
    render(
      <KpiStrip>
        <KpiTile label="Menang" value="18,4%" />
      </KpiStrip>,
    )
    expect(screen.getByRole('term')).toHaveTextContent('Menang')
    expect(screen.getByRole('definition')).toHaveTextContent('18,4%')
  })
})

describe('Timeline', () => {
  it('is a named list in the given order', () => {
    render(
      <Timeline
        label="Riwayat"
        entries={[
          { id: 1, time: '09.00', title: 'Masuk' },
          { id: 2, time: '09.47', title: 'Dihubungi', note: 'Bagus Hidayat' },
        ]}
      />,
    )
    expect(screen.getByRole('list', { name: 'Riwayat' })).toBeInTheDocument()
    expect(screen.getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      '09.00Masuk',
      '09.47DihubungiBagus Hidayat',
    ])
  })
})
