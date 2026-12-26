import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { sourceColorCount, sourceColors } from './sourceColors'
import { SourceName } from './SourceName'

const made = (order: number) => ({
  id: `0197a1c0-0000-7000-8000-${String(order).padStart(12, '0')}`,
})
const first = [made(1), made(2), made(3)]

describe('the color of a source', () => {
  it('follows the order they were made in, not the order of the list', () => {
    const colors = sourceColors([made(3), made(1), made(2)])
    expect(first.map(({ id }) => colors.get(id))).toEqual([
      'var(--color-sumber-1)',
      'var(--color-sumber-2)',
      'var(--color-sumber-3)',
    ])
  })

  it('stays the same when a source is added', () => {
    const before = sourceColors(first)
    const after = sourceColors([made(4), ...first])
    for (const { id } of first) expect(after.get(id)).toBe(before.get(id))
    expect(after.get(made(4).id)).toBe('var(--color-sumber-4)')
  })

  it('stays the same when a source gets another name', () => {
    // The API sorts by name, so the order of the list changes too.
    const named = (order: number, name: string) => ({ ...made(order), name })
    const before = sourceColors([named(1, 'Iklan'), named(2, 'Situs'), named(3, 'WhatsApp')])
    const after = sourceColors([named(2, 'Situs'), named(3, 'WhatsApp'), named(1, 'Zalo')])
    for (const { id } of first) expect(after.get(id)).toBe(before.get(id))
  })

  it('stays the same next to demo data, whose IDs are random', () => {
    const demo = [
      { id: 'e45a8c34-d87a-4ac7-bcf7-7c28d0fca82e' },
      { id: '7cdcf697-7033-4249-96b4-6432230b8bc2' },
    ]
    const before = sourceColors(demo)
    const after = sourceColors([made(1), ...demo])
    for (const { id } of demo) expect(after.get(id)).toBe(before.get(id))
    expect(after.get(made(1).id)).toBe('var(--color-sumber-3)')
  })

  it('starts over after the last one', () => {
    const many = Array.from({ length: sourceColorCount + 1 }, (_, index) => made(index + 1))
    const colors = sourceColors(many)
    expect(colors.get(made(sourceColorCount).id)).toBe(
      `var(--color-sumber-${String(sourceColorCount)})`,
    )
    expect(colors.get(made(sourceColorCount + 1).id)).toBe('var(--color-sumber-1)')
  })

  it('is another one for each of the first ten, and stays when there are more', () => {
    const upTo = (count: number) => Array.from({ length: count }, (_, index) => made(index + 1))
    const ten = sourceColors(upTo(10))
    expect(new Set(ten.values()).size).toBe(10)
    const many = sourceColors(upTo(21).reverse())
    for (const { id } of upTo(10)) expect(many.get(id)).toBe(ten.get(id))
    expect([12, 20, 21].map((order) => many.get(made(order).id))).toEqual([
      'var(--color-sumber-2)',
      'var(--color-sumber-10)',
      'var(--color-sumber-1)',
    ])
  })
})

describe('SourceName', () => {
  it('says the name, and nothing about the color', () => {
    const { container } = render(<SourceName name="WhatsApp" color="var(--color-sumber-1)" />)
    expect(container).toHaveTextContent(/^WhatsApp$/)
  })
})
