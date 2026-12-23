import type { Client } from 'openapi-fetch'

import { ApiError, unwrap } from './errors'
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
  // Finds out whether the browser has a session. Does nothing once that is known.
  start: () => Promise<void>
  signIn: (credentials: Schemas['LoginRequest']) => Promise<void>
  register: (registration: Schemas['RegisterRequest']) => Promise<void>
  signOut: () => Promise<void>
  // Sends a request with the access token, and once more if the token expired.
  fetch: (request: Request) => Promise<Response>
  // Called when the page gets another session or loses the one it had. A new
  // access token for the same session does not count.
  subscribe: (listener: () => void) => () => void
}

const lockName = 'corong-session'

// The other tabs wait while one holds the lock, so it must not hang forever.
const timeoutMs = 15_000

const clientHeader = { header: { 'X-Corong-Client': 'web' } }

// All tabs share one refresh cookie, and each token in it works once. Two tabs
// presenting the same token looks like theft and ends the session. So every
// call that reads or replaces the cookie waits for its turn across tabs.
function inTurn(call: () => Promise<void>): Promise<void> {
  return navigator.locks.request(lockName, call)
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
export function createSession(authApi: Client<paths>): Session {
  let state: SessionState = { status: 'starting' }
  let refreshing: Promise<void> | undefined
  const listeners = new Set<() => void>()

  const current = () => state

  function change(next: SessionState) {
    const before = state
    state = next
    if (before.status === 'starting') return
    const idBefore = before.status === 'signedIn' ? before.id : undefined
    const idNow = next.status === 'signedIn' ? next.id : undefined
    if (idBefore !== idNow)
      listeners.forEach((listener) => {
        listener()
      })
  }

  function accept({ access_token: accessToken }: Schemas['AccessToken']) {
    change({ status: 'signedIn', id: sessionId(accessToken), accessToken })
  }

  function refresh(): Promise<void> {
    refreshing ??= inTurn(async () => {
      // Signed out while this call was waiting.
      if (current().status === 'signedOut') return
      const result = await authApi.POST('/api/v1/auth/refresh', {
        params: clientHeader,
        // Lets the new cookie arrive even if the page is reloaded meanwhile.
        keepalive: true,
        signal: AbortSignal.timeout(timeoutMs),
      })
      if (result.response.status === 401) {
        change({
          status: 'signedOut',
          reason: current().status === 'starting' ? 'none' : 'expired',
        })
        return
      }
      accept(unwrap(result))
    }).finally(() => {
      refreshing = undefined
    })
    return refreshing
  }

  async function start() {
    if (current().status === 'starting') await refresh()
  }

  return {
    current,
    start,

    signIn: (credentials) =>
      inTurn(async () => {
        const signal = AbortSignal.timeout(timeoutMs)
        accept(unwrap(await authApi.POST('/api/v1/auth/login', { body: credentials, signal })))
      }),

    register: (registration) =>
      inTurn(async () => {
        const signal = AbortSignal.timeout(timeoutMs)
        accept(unwrap(await authApi.POST('/api/v1/auth/register', { body: registration, signal })))
      }),

    signOut: () =>
      inTurn(async () => {
        const { response } = await authApi.POST('/api/v1/auth/logout', {
          params: clientHeader,
          keepalive: true,
          signal: AbortSignal.timeout(timeoutMs),
        })
        if (!response.ok) throw new ApiError(response.status)
        change({ status: 'signedOut', reason: 'left' })
      }),

    fetch: async (request) => {
      await start()
      const sent = current()
      if (sent.status !== 'signedIn') return fetch(request)

      const again = request.clone()
      const response = await fetch(withToken(request, sent.accessToken))
      if (response.status !== 401) return response

      // Another request may have fetched a new token already.
      if (current() === sent) await refresh()
      const now = current()
      // Never repeat a request in the name of whoever signed in since.
      if (now.status !== 'signedIn' || now.id !== sent.id) return response
      return fetch(withToken(again, now.accessToken))
    },

    subscribe: (listener) => {
      listeners.add(listener)
      return () => {
        listeners.delete(listener)
      }
    },
  }
}
