import { describe, expect, it } from 'vitest'

import { t } from '../i18n'
import { refusal } from './errors'
import { failureMessage } from './failureMessage'

describe('failureMessage', () => {
  const answered = (status: number, headers?: Record<string, string>) =>
    failureMessage(refusal(new Response(null, { status, headers })))

  it('only promises that trouble passes soon if the API says when', () => {
    expect(answered(503, { 'Retry-After': '5' })).toBe(t('failure.busy'))
    // As a proxy answers when the API is down.
    expect(answered(503)).toBe(t('failure.server'))
    expect(answered(500, { 'Retry-After': '5' })).toBe(t('failure.server'))
  })

  it('names the time only for too many requests', () => {
    expect(answered(429, { 'Retry-After': '1' })).toBe(t('failure.tooMany', { seconds: 1 }))
    expect(answered(429, { 'Retry-After': '90' })).toBe(t('failure.tooMany', { seconds: 90 }))
    expect(answered(429, { 'Retry-After': '91' })).toBe(t('failure.tooManyMinutes', { minutes: 2 }))
    expect(answered(403, { 'Retry-After': '1' })).toBe(t('failure.forbidden'))
  })
})
