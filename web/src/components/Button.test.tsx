import { fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

import { Button } from './Button'

describe('Button', () => {
  it('keeps the focus but does nothing while busy', () => {
    const click = vi.fn()
    const submit = vi.fn()
    render(
      <form onSubmit={submit}>
        <Button type="submit" busy onClick={click}>
          Sedang masuk…
        </Button>
      </form>,
    )
    const button = screen.getByRole('button')
    button.focus()
    fireEvent.click(button)

    expect(button).toHaveFocus()
    expect(button).toHaveAttribute('aria-disabled', 'true')
    expect(click).not.toHaveBeenCalled()
    expect(submit).not.toHaveBeenCalled()
  })
})
