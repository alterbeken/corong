import { describe, expect, it } from 'vitest'

import { returnPath, signInPath } from './returnPath'

describe('returnPath', () => {
  it('gives back the page that asked for a sign-in', () => {
    const link = new URL(signInPath('/anggota?urut=nama&arah=naik'), window.location.origin)

    expect(link.pathname).toBe('/masuk')
    expect(returnPath(link.searchParams)).toBe('/anggota?urut=nama&arah=naik')
  })

  it('leaves the parameter out for the start page', () => {
    expect(signInPath('/')).toBe('/masuk')
    expect(returnPath(new URLSearchParams())).toBe('/')
  })

  it.each([
    'https://example.com/',
    '//example.com',
    '/\\example.com',
    '/\t/example.com',
    '/.//example.com',
    '/x/..//example.com',
    'javascript:alert(1)',
    'anggota',
    '',
  ])('refuses %j', (value) => {
    expect(returnPath(new URLSearchParams({ ke: value }))).toBe('/')
  })
})
