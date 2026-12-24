import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { DateField } from './DateField'

describe('DateField', () => {
  it('keeps the years on the way to 2026 to itself', () => {
    const onChange = vi.fn()
    render(<DateField label="Dari tanggal" value="" onChange={onChange} />)
    const field = screen.getByLabelText('Dari tanggal')
    for (const year of ['0002', '0020', '0202']) {
      fireEvent.change(field, { target: { value: `${year}-11-03` } })
      expect(field).toHaveValue(`${year}-11-03`)
    }
    fireEvent.blur(field)
    expect(field).toHaveValue('')
    expect(onChange).not.toHaveBeenCalled()

    fireEvent.change(field, { target: { value: '2026-11-03' } })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('2026-11-03')
  })

  it('passes on that it was cleared, and follows its value', () => {
    const onChange = vi.fn()
    const { rerender } = render(
      <DateField label="Dari tanggal" value="2026-11-03" onChange={onChange} />,
    )
    const field = screen.getByLabelText('Dari tanggal')
    fireEvent.change(field, { target: { value: '' } })
    expect(onChange).toHaveBeenCalledExactlyOnceWith('')

    rerender(<DateField label="Dari tanggal" value="2026-12-01" onChange={onChange} />)
    expect(field).toHaveValue('2026-12-01')
  })
})
