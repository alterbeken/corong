import { readFileSync } from 'node:fs'

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import proxy, { type Env } from './proxy.ts'

const site = 'https://corong.example'
const secret = 'p'.repeat(32)

const upstream = vi.fn<(request: Request, init?: RequestInit) => Promise<Response>>()
const assets = vi.fn((request: Request) =>
  Promise.resolve(new Response(`file ${new URL(request.url).pathname}`)),
)
const env: Env = {
  API_ORIGIN: 'https://corong-api.example',
  PROXY_SECRET: secret,
  ASSETS: { fetch: assets },
}

async function ask(path: string, init: RequestInit = {}) {
  const request = new Request(site + path, init)
  request.headers.set('CF-Connecting-IP', '203.0.113.9')
  return await proxy.fetch(request, env)
}

function sent(): Request {
  const request = upstream.mock.calls[0]?.[0]
  if (request === undefined) throw new Error('nothing was sent to the API')
  return request
}

beforeEach(() => {
  vi.stubGlobal('fetch', upstream)
  upstream.mockResolvedValue(new Response('{}', { headers: { 'X-Request-Id': 'a1' } }))
})

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('a request for the API', () => {
  it('arrives as it was sent, with the secret and the client', async () => {
    await ask('/api/v1/leads?stage=won&q=a%2Fb', {
      method: 'POST',
      body: '{"contact_name":"Wahyu"}',
      headers: { Cookie: 'corong_refresh=satu', Authorization: 'Bearer token', Origin: site },
    })

    expect(sent().url).toBe('https://corong-api.example/api/v1/leads?stage=won&q=a%2Fb')
    expect(sent().method).toBe('POST')
    expect(await sent().text()).toBe('{"contact_name":"Wahyu"}')
    expect(sent().headers.get('Cookie')).toBe('corong_refresh=satu')
    expect(sent().headers.get('Authorization')).toBe('Bearer token')
    expect(sent().headers.get('Origin')).toBe(site)
    expect(sent().headers.get('X-Corong-Proxy-Secret')).toBe(secret)
    expect(sent().headers.get('X-Corong-Client-IP')).toBe('203.0.113.9')
    expect(upstream.mock.calls[0]?.[1]?.redirect).toBe('manual')
  })

  it('cannot say itself who the client is', async () => {
    await ask('/api/v1/me', {
      headers: {
        'X-Corong-Client-IP': '198.51.100.1',
        'X-Corong-Proxy-Secret': 'tebakan',
        'X-Forwarded-For': '198.51.100.1',
      },
    })

    expect(sent().headers.get('X-Corong-Client-IP')).toBe('203.0.113.9')
    expect(sent().headers.get('X-Corong-Proxy-Secret')).toBe(secret)
    expect(sent().headers.has('X-Forwarded-For')).toBe(false)
  })

  it.each([
    '//evil.example/api/',
    '/api//evil.example/',
    '/api/../api/v1/me',
    '/api/@evil.example',
  ])('never leaves for another host: %s', async (path) => {
    await ask(path)
    for (const [request] of upstream.mock.calls) {
      expect(new URL(request.url).host).toBe('corong-api.example')
    }
  })

  it('gets the answer of the API with its status, cookies and headers', async () => {
    const headers = new Headers({
      'X-Request-Id': 'a1',
      'Retry-After': '6',
      'Referrer-Policy': 'no-referrer',
    })
    headers.append('Set-Cookie', 'corong_refresh=dua; Path=/api/v1/auth')
    headers.append('Set-Cookie', 'lain=1')
    upstream.mockResolvedValue(new Response('{"status":429}', { status: 429, headers }))
    const answer = await ask('/api/v1/auth/refresh', { method: 'POST' })

    expect(answer.status).toBe(429)
    expect(await answer.text()).toBe('{"status":429}')
    expect(answer.headers.getSetCookie()).toHaveLength(2)
    expect(answer.headers.get('Retry-After')).toBe('6')
    expect(answer.headers.get('Referrer-Policy')).toBe('no-referrer')
    expect(answer.headers.get('Strict-Transport-Security')).toBe('max-age=31536000')
    expect(answer.headers.get('Content-Security-Policy')).toContain("default-src 'none'")
  })

  // A sign-out is answered with 204. A Response with one of these must not have a body.
  it.each([204, 304])('gets an answer without a body: %i', async (status) => {
    upstream.mockResolvedValue(
      new Response(null, { status, headers: { 'X-Request-Id': 'a1', ETag: '"satu"' } }),
    )
    const answer = await ask('/api/v1/leads/a%2Fb', { headers: { 'If-None-Match': '"satu"' } })

    expect(sent().url).toBe('https://corong-api.example/api/v1/leads/a%2Fb')
    expect(sent().headers.get('If-None-Match')).toBe('"satu"')
    expect(answer.status).toBe(status)
    expect(answer.body).toBeNull()
    expect(answer.headers.get('ETag')).toBe('"satu"')
  })

  it.each([
    ['its loading page', new Response('<html>Starting</html>', { status: 200 })],
    ['an error page', new Response('Bad Gateway', { status: 502 })],
  ])('hears that the API is starting when the host answers with %s', async (_, page) => {
    upstream.mockResolvedValue(page)
    const answer = await ask('/api/v1/auth/login', { method: 'POST' })

    expect(answer.status).toBe(502)
    expect(answer.headers.get('Retry-After')).toBe('5')
    expect(answer.headers.get('Content-Type')).toBe('application/problem+json')
    expect(await answer.text()).not.toContain('Starting')
  })

  it.each([
    ['the connection broke', () => Promise.reject(new TypeError('connection lost'))],
    ['the host gave up', () => Promise.resolve(new Response('Timeout', { status: 504 }))],
    ['Cloudflare gave up', () => Promise.resolve(new Response('Timeout', { status: 524 }))],
  ])('is not to be repeated when it may have arrived: %s', async (_, answers) => {
    upstream.mockImplementation(answers)
    const answer = await ask('/api/v1/auth/login', { method: 'POST' })

    expect(answer.status).toBe(504)
    expect(answer.headers.has('Retry-After')).toBe(false)
  })

  it.each([
    ['the address is not set', { ...env, API_ORIGIN: undefined }, 500],
    ['the secret is not set', { ...env, PROXY_SECRET: undefined }, 500],
    ['the address has no https://', { ...env, API_ORIGIN: 'corong-api.example' }, 500],
    ['the client is unknown', env, 400],
  ])('is not sent while %s', async (_, own, status) => {
    const answer = await proxy.fetch(new Request(`${site}/api/v1/me`), own)
    expect(answer.status).toBe(status)
    expect(upstream).not.toHaveBeenCalled()
  })
})

describe('any other address', () => {
  it.each(['/', '/masuk?ke=%2F', '/prospek/1', '/api', '/apiary'])(
    'is the page: %s',
    async (path) => {
      expect(await (await ask(path)).text()).toBe('file /')
      expect(upstream).not.toHaveBeenCalled()
    },
  )

  it('is a 404 for a file of an earlier version', async () => {
    const answer = await ask('/assets/index-lama.js')
    expect(answer.status).toBe(404)
    expect(answer.headers.get('Cache-Control')).toBe('no-store')
    expect(answer.headers.get('X-Content-Type-Options')).toBe('nosniff')
    expect(assets).not.toHaveBeenCalled()
  })
})

// The same pages are served by Caddy in the image and by Cloudflare.
it('_headers says the same as the Caddyfile', () => {
  const headers = readFileSync('public/_headers', 'utf8')
  const wanted = [...readFileSync('Caddyfile', 'utf8').matchAll(/^\t\t\?([\w-]+) (.+)$/gm)]
  expect(wanted.map(([, name]) => name)).toEqual([
    'Content-Security-Policy',
    'X-Content-Type-Options',
    'Referrer-Policy',
  ])
  for (const [, name, value] of wanted) {
    expect(headers).toContain(`  ${name ?? ''}: ${(value ?? '').replaceAll('"', '')}\n`)
  }
})
