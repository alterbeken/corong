import type { Client } from 'openapi-fetch'

import { askAgainMs, wakingMs } from '../patience'
import { ApiError, isWaking, LostAnswerError, refusal, unwrap, type ApiResult } from './errors'
import type { components, paths } from './schema.gen'

type Schemas = components['schemas']

export type SessionState =
  | { status: 'starting' }
  | { status: 'signedIn'; id: string; accessToken: string }
  | {
      status: 'signedOut'
      // none: this page never had a session. left: the user signed out here.
      reason: 'none' | 'expired' | 'left'
    }

export interface Session {
  current: () => SessionState
  // The session this page is signed in with, if any.
  id: () => string | undefined
  // Finds out whether the browser has a session. Does nothing once that is known.
  start: () => Promise<void>
  signIn: (credentials: Schemas['LoginRequest']) => Promise<void>
  register: (registration: Schemas['RegisterRequest']) => Promise<void>
  // Joins an organization with the token from an invite. Whoever is signed in
  // joins as themselves, otherwise the answer says who does.
  acceptInvite: (token: string, answer: Schemas['InviteAccept']) => Promise<void>
  // Continues in another organization. sessionId is the session of the page that
  // asks, a page of an earlier one may not switch the current one.
  switchTo: (organizationId: string, sessionId: string | undefined) => Promise<void>
  signOut: () => Promise<void>
  // Sends a request with the access token, and once more if the token expired.
  // A request that changes something has to name the session of its page in
  // X-Corong-Session, and is only sent if that is still the current one.
  fetch: (request: Request) => Promise<Response>
  // Called when the page gets another session or loses the one it had. A new
  // access token for the same session does not count.
  subscribe: (listener: () => void) => () => void
}

export const sessionHeader = 'X-Corong-Session'

// A change was about to be sent in the name of another session than the one its
// page was loaded in. It was not sent.
export class SessionChangedError extends Error {
  constructor() {
    super('the session has changed since this page was loaded')
    this.name = 'SessionChangedError'
  }
}

// Nothing came back for so long that nothing will.
export class GaveUpError extends Error {
  constructor() {
    super('the API did not answer in time')
    this.name = 'GaveUpError'
  }
}

// A question that is never answered would leave its page loading for good. A change goes on
// until the browser gives up, because it may be done although the answer is missing. The
// limit is for the first byte: a file may take longer to arrive.
async function answerTo(request: Request): Promise<Response> {
  if (request.method !== 'GET') {
    // Asked before, because a connection that breaks later is also offline by then. Without one
    // nothing is sent.
    const online = navigator.onLine
    try {
      return await fetch(request)
    } catch (error) {
      throw online ? new LostAnswerError(error) : error
    }
  }
  const limit = new AbortController()
  const stop = () => {
    limit.abort(request.signal.reason)
  }
  if (request.signal.aborted) stop()
  request.signal.addEventListener('abort', stop)
  const timer = setTimeout(() => {
    limit.abort(new GaveUpError())
  }, wakingMs)
  try {
    return await fetch(request, { signal: limit.signal })
  } finally {
    clearTimeout(timer)
  }
}

// Gets the profile that comes with every new access token.
export type OnMe = (me: Schemas['Me']) => void

const lockName = 'corong-session'
const sentAtKey = 'corong-session-sent-at'
const cookieDelayMs = 1_000

// The other tabs wait while one holds the lock, so it must not hang forever.
const timeoutMs = 15_000

const clientHeader = { header: { 'X-Corong-Client': 'web' } }

// All tabs share one refresh cookie, and each token in it works once. Two tabs
// presenting the same token looks like theft and ends the session. So every
// call that reads or replaces the cookie waits for its turn across tabs.
function inTurn(call: () => Promise<void>): Promise<void> {
  return navigator.locks.request(lockName, async () => {
    await cookieOfClosedPage()
    localStorage.setItem(sentAtKey, String(Date.now()))
    try {
      await call()
    } catch (error) {
      // Without an answer the note stays. A page that is going away sees its
      // request fail too, although the API still handles it.
      if (error instanceof ApiError || error instanceof SessionChangedError) {
        localStorage.removeItem(sentAtKey)
      }
      throw error
    }
    localStorage.removeItem(sentAtKey)
  })
}

// For the calls a visit begins with. The answer that the API is still waking up comes
// from the proxy in front of it, so the request can be sent again. Each try is a turn of
// its own: other tabs get theirs in between, and the note says when the last one began.
async function patiently(call: (signal: AbortSignal) => Promise<void>): Promise<void> {
  const signal = AbortSignal.timeout(wakingMs)
  const deadline = Date.now() + wakingMs
  for (;;) {
    try {
      await inTurn(() => call(signal))
      return
    } catch (error) {
      if (!isWaking(error) || Date.now() + askAgainMs > deadline) throw error
    }
    await new Promise((resolve) => setTimeout(resolve, askAgainMs))
  }
}

// A page that is closed or reloaded gives up its lock at once, but its request
// goes on and the new cookie is still on its way. Nobody removes the note it
// left, so the next one in turn sees it and waits for the cookie.
async function cookieOfClosedPage() {
  const age = Date.now() - Number(localStorage.getItem(sentAtKey) ?? 0)
  if (age >= 0 && age < cookieDelayMs) {
    await new Promise((resolve) => setTimeout(resolve, cookieDelayMs - age))
  }
}

// The page needs the session ID to notice that another tab signed in as
// someone else. The signature is the API's business.
function sessionId(accessToken: string): string {
  const payload = accessToken.split('.')[1] ?? ''
  const claims: unknown = JSON.parse(atob(payload.replaceAll('-', '+').replaceAll('_', '/')))
  if (typeof claims === 'object' && claims !== null && 'sid' in claims) {
    if (typeof claims.sid === 'string') return claims.sid
  }
  throw new Error('the access token names no session')
}

function withToken(request: Request, accessToken: string): Request {
  request.headers.set('Authorization', `Bearer ${accessToken}`)
  return request
}

// authApi sends requests as they are, without going through Session.fetch.
export function createSession(authApi: Client<paths>, onMe?: OnMe): Session {
  let state: SessionState = { status: 'starting' }
  let refreshing: Promise<void> | undefined
  const listeners = new Set<() => void>()

  const current = () => state
  const id = () => (state.status === 'signedIn' ? state.id : undefined)

  function change(next: SessionState) {
    const idBefore = id()
    const starting = state.status === 'starting'
    state = next
    if (!starting && idBefore !== id())
      listeners.forEach((listener) => {
        listener()
      })
  }

  function accept({ access_token: accessToken }: Schemas['AccessToken']) {
    change({ status: 'signedIn', id: sessionId(accessToken), accessToken })
  }

  // The form can be there before the browser's session is known, see WakingNotice.
  // Its page has to hear about the sign-in too.
  function acceptFromForm(token: Schemas['AccessToken']) {
    if (current().status === 'starting') change({ status: 'signedOut', reason: 'none' })
    accept(token)
  }

  // Only while it is this tab's turn.
  async function renew(signal: AbortSignal) {
    // Signed out while this call was waiting.
    if (current().status === 'signedOut') return
    const result = await authApi.POST('/api/v1/auth/refresh', {
      params: clientHeader,
      // Lets the new cookie arrive even if the page is reloaded meanwhile.
      keepalive: true,
      signal,
    })
    if (result.response.status === 401) {
      change({
        status: 'signedOut',
        reason: current().status === 'starting' ? 'none' : 'expired',
      })
      return
    }
    const refreshed = unwrap(result)
    accept(refreshed)
    // After accept: if this is another session, its listeners empty the cache first.
    onMe?.(refreshed.me)
  }

  function refresh(): Promise<void> {
    refreshing ??= (
      current().status === 'starting'
        ? patiently(async (signal) => {
            // The form may have signed in between two tries.
            if (current().status === 'starting') await renew(signal)
          })
        : inTurn(() => renew(AbortSignal.timeout(timeoutMs)))
    ).finally(() => {
      refreshing = undefined
    })
    return refreshing
  }

  // Trades the session of the page for another one. fetch below cannot do this: its
  // refresh would wait for the turn that this call has.
  function trade(
    page: string | undefined,
    send: (headers: Record<string, string>) => Promise<ApiResult<Schemas['AccessToken']>>,
  ): Promise<void> {
    return inTurn(async () => {
      const attempt = () => {
        const now = current()
        if (id() !== page) throw new SessionChangedError()
        return send(
          now.status === 'signedIn'
            ? { Authorization: `Bearer ${now.accessToken}`, [sessionHeader]: now.id }
            : {},
        )
      }
      let result = await attempt()
      if (result.response.status === 401 && page !== undefined) {
        await renew(AbortSignal.timeout(timeoutMs))
        result = await attempt()
      }
      accept(unwrap(result))
    })
  }

  async function start() {
    if (current().status === 'starting') await refresh()
  }

  return {
    current,
    id,
    start,

    signIn: (credentials) =>
      patiently(async (signal) => {
        acceptFromForm(
          unwrap(await authApi.POST('/api/v1/auth/login', { body: credentials, signal })),
        )
      }),

    register: (registration) =>
      patiently(async (signal) => {
        acceptFromForm(
          unwrap(await authApi.POST('/api/v1/auth/register', { body: registration, signal })),
        )
      }),

    acceptInvite: (token, answer) =>
      trade(id(), (headers) =>
        authApi.POST('/api/v1/invites/{token}/accept', {
          headers,
          params: { path: { token } },
          body: answer,
          keepalive: true,
          signal: AbortSignal.timeout(timeoutMs),
        }),
      ),

    switchTo: (organizationId, page) =>
      trade(page, (headers) =>
        authApi.POST('/api/v1/auth/switch', {
          headers,
          body: { organization_id: organizationId },
          keepalive: true,
          signal: AbortSignal.timeout(timeoutMs),
        }),
      ),

    signOut: () =>
      inTurn(async () => {
        const { response } = await authApi.POST('/api/v1/auth/logout', {
          params: clientHeader,
          keepalive: true,
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!response.ok) throw refusal(response)
        change({ status: 'signedOut', reason: 'left' })
      }),

    fetch: async (request) => {
      const page = request.headers.get(sessionHeader)
      if (page === null && request.method !== 'GET') {
        throw new Error(`${request.method} ${request.url} does not say which session it is for`)
      }
      await start()
      if (page !== null && page !== id()) throw new SessionChangedError()
      const sent = current()
      if (sent.status !== 'signedIn') return answerTo(request)

      const again = request.clone()
      const response = await answerTo(withToken(request, sent.accessToken))
      if (response.status !== 401) return response

      // Another request may have fetched a new token already.
      if (current() === sent) await refresh()
      const now = current()
      // Never repeat a request in the name of whoever signed in since.
      if (now.status !== 'signedIn' || now.id !== sent.id) return response
      return answerTo(withToken(again, now.accessToken))
    },

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
