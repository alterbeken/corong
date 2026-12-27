import { afterEach, describe, expect, it, vi } from 'vitest'

import { owner } from '../../test/fakeApi'
import { whatsappUrl } from './whatsapp'

const lead = { contact_phone: '6281234567890' }
const as = (role: typeof owner.role) => ({ ...owner, role })

describe('the link to a chat', () => {
  it('is there for those who may see the number', () => {
    expect(whatsappUrl(lead, as('owner'))).toBe('https://wa.me/6281234567890')
    expect(whatsappUrl(lead, as('admin'))).toBe('https://wa.me/6281234567890')
  })

  it('is not there for viewers, also if a full number would arrive', () => {
    expect(whatsappUrl(lead, as('viewer'))).toBeUndefined()
    expect(whatsappUrl({ contact_phone: '+62 8•• ••• 7890' }, as('viewer'))).toBeUndefined()
  })

  it.each([null, '', '+62 8•• ••• 7890', '081234567890', '628123/../x', '6281234567890?text=a'])(
    'is not made of %s',
    (phone) => {
      expect(whatsappUrl({ contact_phone: phone }, as('owner'))).toBeUndefined()
    },
  )
})

describe('the link to a chat in the demo', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('is never there, whatever the role and the number are', () => {
    vi.stubEnv('VITE_DEMO_EMAIL', owner.user.email.toUpperCase())
    vi.stubEnv('VITE_DEMO_PASSWORD', 'lihat lihat saja dulu')
    expect(whatsappUrl(lead, as('owner'))).toBeUndefined()
    expect(whatsappUrl(lead, as('viewer'))).toBeUndefined()
    const other = { ...owner.user, email: 'bagus@renovasirapi.id' }
    expect(whatsappUrl(lead, { role: 'owner', user: other })).toBeDefined()
  })
})
