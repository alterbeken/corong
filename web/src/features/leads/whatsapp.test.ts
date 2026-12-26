import { describe, expect, it } from 'vitest'

import { whatsappUrl } from './whatsapp'

const lead = { contact_phone: '6281234567890' }

describe('the link to a chat', () => {
  it('is there for those who may see the number', () => {
    expect(whatsappUrl(lead, 'owner')).toBe('https://wa.me/6281234567890')
    expect(whatsappUrl(lead, 'admin')).toBe('https://wa.me/6281234567890')
  })

  it('is not there for viewers, also if a full number would arrive', () => {
    expect(whatsappUrl(lead, 'viewer')).toBeUndefined()
    expect(whatsappUrl({ contact_phone: '+62 8•• ••• 7890' }, 'viewer')).toBeUndefined()
  })

  it.each([null, '', '+62 8•• ••• 7890', '081234567890', '628123/../x', '6281234567890?text=a'])(
    'is not made of %s',
    (phone) => {
      expect(whatsappUrl({ contact_phone: phone }, 'owner')).toBeUndefined()
    },
  )
})
