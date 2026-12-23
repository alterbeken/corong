import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { TextField } from './TextField'

describe('TextField', () => {
  it('connects the hint to the input', () => {
    render(<TextField label="Cari prospek" hint="Minimal 3 huruf." />)

    const input = screen.getByRole('textbox', { name: 'Cari prospek' })
    expect(input).toHaveAccessibleDescription('Minimal 3 huruf.')
    expect(input).toBeValid()
  })

  it('replaces the hint with the error and marks the input invalid', () => {
    render(<TextField label="Nomor WhatsApp" hint="Contoh 0812." error="Nomor terlalu pendek." />)

    const input = screen.getByRole('textbox', { name: 'Nomor WhatsApp' })
    expect(input).toHaveAccessibleDescription('Nomor terlalu pendek.')
    expect(input).toBeInvalid()
  })
})
