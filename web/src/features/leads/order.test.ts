import { describe, expect, it } from 'vitest'

import { ordersFor, readOrder, withOrder } from './order'
import { stages } from './stages'

const read = (address: string, stage?: (typeof stages)[number]) =>
  readOrder(new URLSearchParams(address), { stage })

describe('the order of the list', () => {
  it('starts with the longest wait for new leads only', () => {
    expect(read('')).toBe('-created_at')
    expect(stages.map((stage) => [stage, read('', stage)])).toEqual([
      ['new', 'waiting'],
      ['contacted', '-created_at'],
      ['qualified', '-created_at'],
      ['proposal', '-created_at'],
      ['won', '-created_at'],
      ['lost', '-created_at'],
    ])
  })

  it('can be picked, but nobody waits once it is over', () => {
    expect(read('sort=waiting')).toBe('waiting')
    expect(read('sort=waiting', 'contacted')).toBe('waiting')
    expect(read('sort=-created_at', 'new')).toBe('-created_at')
    expect(read('sort=waiting', 'won')).toBe('-created_at')
    expect(read('sort=waiting', 'lost')).toBe('-created_at')
    expect(ordersFor('won')).toHaveLength(1)
  })

  it.each(['sort=created_at', 'sort=value', 'sort='])('ignores %s', (address) => {
    expect(read(address)).toBe('-created_at')
    expect(read(address, 'new')).toBe('waiting')
  })

  it('is only in the address if it is not the usual one', () => {
    const params = new URLSearchParams('stage=new')
    const newest = withOrder(params, { stage: 'new' }, '-created_at')
    expect(newest.toString()).toBe('stage=new&sort=-created_at')
    expect(withOrder(newest, { stage: 'new' }, 'waiting').toString()).toBe('stage=new')
    expect(withOrder(new URLSearchParams(), {}, 'waiting').toString()).toBe('sort=waiting')
  })
})
