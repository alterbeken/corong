import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeApi, owner, password } from '../../test/fakeApi'
import { apiUrl, server } from '../../test/server'
import { createApi } from './client'
import { ApiError } from './errors'

const credentials = { email: owner.user.email, password }

const neighbour = {
  ...owner,
  user: { ...owner.user, email: 'made@bilyarsudirman.id', display_name: 'I Made Arnawa' },
}

let fake: FakeApi

beforeEach(() => {
  fake = new FakeApi()
  server.use(...fake.handlers)
})

describe('starting', () => {
  it('picks up the session of an earlier visit', async () => {
    fake.signedInBefore()
    const { session } = createApi()
    await session.start()

    expect(session.current().status).toBe('signedIn')
  })

  it('is signed out when the browser has no session', async () => {
    const { session } = createApi()
    await session.start()

    expect(session.current()).toEqual({ status: 'signedOut', reason: 'none' })
  })

  it('does not sign anyone out when the server cannot be reached', async () => {
    fake.signedInBefore()
    server.use(
      http.post(apiUrl('/api/v1/auth/refresh'), () => HttpResponse.error(), { once: true }),
    )
    const { session } = createApi()

    await expect(session.start()).rejects.toThrow()
    expect(session.current().status).toBe('starting')
    await session.start()
    expect(session.current().status).toBe('signedIn')
  })
})

describe('several tabs', () => {
  it('never present the same refresh token twice', async () => {
    fake.signedInBefore()
    const tabs = Array.from({ length: 4 }, createApi)
    await Promise.all(tabs.map(({ session }) => session.start()))

    expect(tabs.map(({ session }) => session.current().status)).toEqual(tabs.map(() => 'signedIn'))
    expect(fake.refreshes).toBe(4)
  })

  it('are signed out by a sign-out in one of them', async () => {
    fake.signedInBefore()
    const [first, second] = [createApi(), createApi()]
    await Promise.all([first.session.start(), second.session.start()])

    await first.session.signOut()
    const { response } = await second.api.GET('/api/v1/me')

    expect(response.status).toBe(401)
    expect(first.session.current()).toEqual({ status: 'signedOut', reason: 'left' })
    expect(second.session.current()).toEqual({ status: 'signedOut', reason: 'expired' })
  })

  it('do not repeat a request for the person who signed in since', async () => {
    fake.signedInBefore()
    const [first, second] = [createApi(), createApi()]
    await Promise.all([first.session.start(), second.session.start()])
    const changed = vi.fn()
    second.session.subscribe(changed)

    await first.session.signOut()
    fake.me = neighbour
    await first.session.signIn({ email: neighbour.user.email, password })
    const { response } = await second.api.GET('/api/v1/me')

    expect(response.status).toBe(401)
    expect(fake.authorized).toEqual([])
    expect(changed).toHaveBeenCalledOnce()
    expect(second.session.current().status).toBe('signedIn')
  })
})

describe('an expired access token', () => {
  it('is replaced once for all requests that needed it', async () => {
    fake.signedInBefore()
    const { api, session } = createApi()
    await session.start()
    const changed = vi.fn()
    session.subscribe(changed)

    fake.expireAccessTokens()
    const answers = await Promise.all([api.GET('/api/v1/me'), api.GET('/api/v1/me')])

    expect(answers.map(({ data }) => data)).toEqual([owner, owner])
    expect(fake.refreshes).toBe(2)
    expect(changed).not.toHaveBeenCalled()
  })

  it('does not lose the body of the request', async () => {
    fake.signedInBefore()
    const { api, session } = createApi()
    await session.start()
    const names: unknown[] = []
    server.use(
      http.patch(apiUrl('/api/v1/org'), async ({ request }) => {
        if (fake.sessionOf(request) === undefined) return new HttpResponse(null, { status: 401 })
        names.push(await request.json())
        return HttpResponse.json(owner.organization)
      }),
    )

    fake.expireAccessTokens()
    await api.PATCH('/api/v1/org', { body: { name: 'Renovasi Rapi Bandung' } })

    expect(names).toEqual([{ name: 'Renovasi Rapi Bandung' }])
  })

  it('ends in a sign-out when the session is over', async () => {
    fake.signedInBefore()
    const { api, session } = createApi()
    await session.start()

    fake.revokeSessions()
    const { response } = await api.GET('/api/v1/me')

    expect(response.status).toBe(401)
    expect(session.current()).toEqual({ status: 'signedOut', reason: 'expired' })
  })
})

describe('signing in and out', () => {
  it('reports the new session once', async () => {
    const { session } = createApi()
    await session.start()
    const changed = vi.fn()
    session.subscribe(changed)

    await session.signIn(credentials)

    expect(session.current().status).toBe('signedIn')
    expect(changed).toHaveBeenCalledOnce()
  })

  it('stays signed out after a wrong password', async () => {
    const { session } = createApi()
    await session.start()

    await expect(session.signIn({ ...credentials, password: 'salah sekali' })).rejects.toEqual(
      new ApiError(401),
    )
    expect(session.current().status).toBe('signedOut')
  })

  it('stays signed in when the sign-out did not reach the server', async () => {
    fake.signedInBefore()
    const { session } = createApi()
    await session.start()
    server.use(http.post(apiUrl('/api/v1/auth/logout'), () => HttpResponse.error()))

    await expect(session.signOut()).rejects.toThrow()
    expect(session.current().status).toBe('signedIn')
  })
})
