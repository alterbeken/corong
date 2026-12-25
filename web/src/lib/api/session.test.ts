import { http, HttpResponse } from 'msw'
import { beforeEach, describe, expect, it, vi } from 'vitest'

import { FakeApi, owner, password, problem } from '../../test/fakeApi'
import { apiUrl, server } from '../../test/server'
import { createApi, type Api } from './client'
import { ApiError } from './errors'
import { sessionHeader, SessionChangedError } from './session'

const credentials = { email: owner.user.email, password }

const neighbour = {
  ...owner,
  user: { ...owner.user, email: 'made@bilyarsudirman.id', display_name: 'I Made Arnawa' },
}

let fake: FakeApi

beforeEach(() => {
  localStorage.clear()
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

  it('take turns for every call that changes the cookie', async () => {
    fake.signedInBefore()
    const tabs = Array.from({ length: 4 }, createApi)
    const [first, second, third, fourth] = tabs.map(({ session }) => session)
    await Promise.all([
      first?.start(),
      second?.signIn(credentials),
      third?.register({ ...credentials, display_name: 'Sari', organization_name: 'Rapi' }),
      fourth?.signOut(),
    ])

    expect(fake.overlapped).toBe(false)
  })

  it('wait for the cookie a closed tab had asked for', async () => {
    fake.signedInBefore()
    const closedAt = Date.now()
    localStorage.setItem('corong-session-sent-at', String(closedAt))
    const { session } = createApi()
    await session.start()

    expect(session.current().status).toBe('signedIn')
    expect(Date.now() - closedAt).toBeGreaterThanOrEqual(990)
    expect(localStorage).toHaveLength(0)
  })

  it('leave a note for the others only when a request got no answer', async () => {
    const { session } = createApi()
    await expect(session.signIn({ ...credentials, password: 'salah sekali' })).rejects.toThrow()
    expect(localStorage).toHaveLength(0)

    server.use(http.post(apiUrl('/api/v1/auth/login'), () => HttpResponse.error()))
    await expect(session.signIn(credentials)).rejects.toThrow()
    expect(localStorage).toHaveLength(1)
  })

  it('leave no note when the session turns out to be over', async () => {
    fake.signedInBefore()
    fake.others = [neighbour]
    const { session } = createApi()
    await session.start()
    fake.revokeSessions()

    await expect(session.switchTo(neighbour.organization.id, session.id())).rejects.toThrow(
      SessionChangedError,
    )
    expect(session.current()).toEqual({ status: 'signedOut', reason: 'expired' })
    // Every request got an answer, so the sign-in that follows has nothing to wait for.
    expect(localStorage).toHaveLength(0)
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

  it('do not switch the session of whoever signed in since', async () => {
    fake.signedInBefore()
    fake.others = [neighbour]
    const [first, second] = [createApi(), createApi()]
    await Promise.all([first.session.start(), second.session.start()])
    const page = second.session.id()
    await first.session.signIn(credentials)

    await expect(second.session.switchTo(neighbour.organization.id, page)).rejects.toThrow(
      SessionChangedError,
    )
    expect(second.session.id()).toBe(first.session.id())
    const { data } = await second.api.GET('/api/v1/me')
    expect(data?.user.email).toBe(owner.user.email)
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
    await api.PATCH('/api/v1/org', {
      headers: { [sessionHeader]: session.id() },
      body: { name: 'Renovasi Rapi Bandung' },
    })

    expect(names).toEqual([{ name: 'Renovasi Rapi Bandung' }])
  })

  it('does not sign anyone out when there were too many refreshes', async () => {
    fake.signedInBefore()
    const { api, session } = createApi()
    await session.start()
    const changed = vi.fn()
    session.subscribe(changed)
    server.use(
      http.post(
        apiUrl('/api/v1/auth/refresh'),
        () => problem(429, undefined, { 'Retry-After': '12' }),
        { once: true },
      ),
    )

    fake.expireAccessTokens()
    await expect(api.GET('/api/v1/me')).rejects.toEqual(new ApiError(429, [], 12))
    expect(session.current().status).toBe('signedIn')
    // It was an answer, so the next one in turn does not have to wait for a cookie.
    expect(localStorage).toHaveLength(0)

    expect((await api.GET('/api/v1/me')).data).toEqual(owner)
    expect(changed).not.toHaveBeenCalled()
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

describe('a change from a page', () => {
  // Counts what reaches the API, and in whose name it is accepted.
  function watchChanges() {
    const seen: { page: string | null; accepted: string | undefined }[] = []
    server.use(
      http.patch(apiUrl('/api/v1/org'), ({ request }) => {
        const accepted = fake.sessionOf(request)?.me.user.email
        seen.push({ page: request.headers.get(sessionHeader), accepted })
        return accepted === undefined
          ? new HttpResponse(null, { status: 401 })
          : HttpResponse.json(owner.organization)
      }),
    )
    return seen
  }
  const rename = (api: Api, page: string | undefined) =>
    api.PATCH('/api/v1/org', {
      headers: { [sessionHeader]: page },
      body: { name: 'Renovasi Rapi Bandung' },
    })

  it('carries the session the page was loaded in', async () => {
    fake.signedInBefore()
    const seen = watchChanges()
    const { api, session } = createApi()
    await session.start()
    await rename(api, session.id())

    expect(seen).toEqual([{ page: session.id(), accepted: owner.user.email }])
  })

  it('is not sent once this tab has another session', async () => {
    fake.signedInBefore()
    const seen = watchChanges()
    const { api, session } = createApi()
    await session.start()
    const page = session.id()
    fake.me = neighbour
    await session.signIn({ email: neighbour.user.email, password })

    await expect(rename(api, page)).rejects.toBeInstanceOf(SessionChangedError)
    expect(seen).toEqual([])
  })

  it('is never accepted for the person who signed in from another tab', async () => {
    fake.signedInBefore()
    const seen = watchChanges()
    const { api, session } = createApi()
    await session.start()
    const page = session.id()
    fake.me = neighbour
    await createApi().session.signIn({ email: neighbour.user.email, password })

    const { response } = await rename(api, page)
    expect(response.status).toBe(401)
    expect(seen).toEqual([{ page, accepted: undefined }])
    // By now the tab knows about the new session, so nothing leaves it.
    await expect(rename(api, page)).rejects.toBeInstanceOf(SessionChangedError)
    expect(seen).toHaveLength(1)
  })

  it('is not sent after a sign-out', async () => {
    fake.signedInBefore()
    const seen = watchChanges()
    const { api, session } = createApi()
    await session.start()
    const page = session.id()
    await session.signOut()

    await expect(rename(api, page)).rejects.toBeInstanceOf(SessionChangedError)
    expect(seen).toEqual([])
  })

  it('cannot forget to say which session it is for', async () => {
    fake.signedInBefore()
    const seen = watchChanges()
    const { api } = createApi()

    await expect(api.PATCH('/api/v1/org', { body: { name: 'Lain' } })).rejects.toThrow(
      'does not say which session',
    )
    expect(seen).toEqual([])
  })
})

describe('signing in and out', () => {
  it('does not turn a sign-out into an expired session', async () => {
    fake.signedInBefore()
    const { api, session } = createApi()
    await session.start()
    fake.expireAccessTokens()

    const signedOut = session.signOut()
    // Its refresh has to wait for the sign-out.
    await Promise.all([signedOut, api.GET('/api/v1/me')])

    expect(session.current()).toEqual({ status: 'signedOut', reason: 'left' })
  })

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
