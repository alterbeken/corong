import { delay, http, HttpResponse } from 'msw'

import type { components } from '../lib/api/schema.gen'
import { apiUrl } from './server'

type Schemas = components['schemas']

export const owner: Schemas['Me'] = {
  user: {
    id: '0197a1c0-0000-7000-8000-000000000001',
    email: 'sari@renovasirapi.id',
    display_name: 'Sari Wulandari',
  },
  role: 'owner',
  organization: {
    id: '0197a1c0-0000-7000-8000-000000000002',
    name: 'Renovasi Rapi',
    slug: 'renovasi-rapi',
    plan: 'free',
    timezone: 'Asia/Jakarta',
    store_contact_phones: false,
  },
}

export const password = 'kopi tubruk pagi'

export const biliar: Schemas['Me'] = {
  ...owner,
  role: 'admin',
  organization: {
    ...owner.organization,
    id: '0197a1c0-0000-7000-8000-000000000003',
    name: 'Biliar 88',
    slug: 'biliar-88',
  },
}

export function problem(
  status: number,
  errors?: Schemas['FieldError'][],
  headers?: Record<string, string>,
) {
  return HttpResponse.json(
    { type: 'about:blank', title: 'Refused', status, errors },
    { status, headers: { 'Content-Type': 'application/problem+json', ...headers } },
  )
}

interface FakeSession {
  me: Schemas['Me']
  revoked: boolean
}

// Follows the API's session rules: a refresh token works once, a second use
// ends the session, and signing in ends the session the browser had. All
// clients in a test share its one cookie, as tabs do.
export class FakeApi {
  me = owner
  // The other organizations of whoever is signed in.
  others: Schemas['Me'][] = []
  // An invite to Biliar 88 for this email, and whether that has an account.
  invite = { token: 'token-undangan', email: owner.user.email, hasAccount: true, used: false }
  refreshes = 0
  // True once two calls that touch the cookie ran at the same time.
  overlapped = false
  private touchingCookie = 0
  authorized: string[] = []
  private cookie: string | undefined
  private issued = 0
  private readonly sessions = new Map<string, FakeSession>()
  private readonly refreshTokens = new Map<string, { sid: string; used: boolean }>()
  private readonly accessTokens = new Map<string, string>()

  // As if the browser had signed in on an earlier visit.
  signedInBefore(me = this.me) {
    this.open(me)
  }

  expireAccessTokens() {
    this.accessTokens.clear()
  }

  changeRole(role: Schemas['Role']) {
    for (const session of this.sessions.values()) session.me = { ...session.me, role }
  }

  changeOrganization(organization: Schemas['Organization']) {
    for (const session of this.sessions.values()) session.me = { ...session.me, organization }
  }

  revokeSessions() {
    for (const session of this.sessions.values()) session.revoked = true
  }

  // The session behind a request, for handlers of other operations.
  sessionOf(request: Request): FakeSession | undefined {
    const token = request.headers.get('Authorization')?.replace('Bearer ', '') ?? ''
    const session = this.sessions.get(this.accessTokens.get(token) ?? '')
    return session?.revoked === false ? session : undefined
  }

  readonly handlers = [
    http.post(apiUrl('/api/v1/auth/refresh'), async ({ request }) => {
      this.refreshes += 1
      if (request.headers.get('X-Corong-Client') === null) return problem(400)
      const presented = this.refreshTokens.get(this.cookie ?? '')
      await this.touchCookie()
      const session = this.sessions.get(presented?.sid ?? '')
      if (presented === undefined || session === undefined || session.revoked) return problem(401)
      if (presented.used) {
        session.revoked = true
        return problem(401)
      }
      presented.used = true
      return HttpResponse.json({ ...this.issue(presented.sid), me: session.me })
    }),

    http.post(apiUrl('/api/v1/auth/login'), async ({ request }) => {
      const body = (await request.json()) as Schemas['LoginRequest']
      await this.touchCookie()
      if (body.email !== this.me.user.email || body.password !== password) return problem(401)
      return HttpResponse.json(this.open(this.me))
    }),

    http.post(apiUrl('/api/v1/auth/register'), async ({ request }) => {
      const body = (await request.json()) as Schemas['RegisterRequest']
      await this.touchCookie()
      this.me = {
        role: 'owner',
        user: { ...owner.user, email: body.email, display_name: body.display_name },
        organization: { ...owner.organization, name: body.organization_name },
      }
      return HttpResponse.json(this.open(this.me), { status: 201 })
    }),

    http.post(apiUrl('/api/v1/auth/logout'), async ({ request }) => {
      if (request.headers.get('X-Corong-Client') === null) return problem(400)
      await this.touchCookie()
      this.revokeCookieSession()
      this.cookie = undefined
      return new HttpResponse(null, { status: 204 })
    }),

    http.get(apiUrl('/api/v1/me/organizations'), ({ request }) => {
      const session = this.sessionOf(request)
      if (session === undefined) return problem(401)
      const items = [session.me, ...this.others].map(({ organization, role }) => ({
        id: organization.id,
        name: organization.name,
        role,
      }))
      return HttpResponse.json({ items })
    }),

    http.post(apiUrl('/api/v1/auth/switch'), async ({ request }) => {
      const session = this.sessionOf(request)
      const body = (await request.json()) as Schemas['OrganizationSwitch']
      await this.touchCookie()
      if (session === undefined) return problem(401)
      const next = this.others.find(({ organization }) => organization.id === body.organization_id)
      if (next === undefined) return problem(404)
      this.others = [...this.others.filter((other) => other !== next), session.me]
      return HttpResponse.json(this.open(next))
    }),

    http.post(apiUrl('/api/v1/invites/:token/accept'), async ({ request, params }) => {
      const body = (await request.json()) as Schemas['InviteAccept']
      const session = this.sessionOf(request)
      await this.touchCookie()
      if (request.headers.has('Authorization') && session === undefined) return problem(401)
      const { token, email, hasAccount, used } = this.invite
      if (params.token !== token || used) return problem(404)
      if (session !== undefined) {
        if (session.me.user.email !== email) return problem(403)
      } else if (body.display_name !== undefined) {
        if (hasAccount) return problem(409)
      } else if (!hasAccount) {
        return problem(422, [{ field: 'display_name', code: 'required', message: '' }])
      } else if (body.password !== password) {
        return problem(401)
      }
      this.invite.used = true
      const name = body.display_name ?? owner.user.display_name
      return HttpResponse.json(
        this.open({ ...biliar, user: { ...owner.user, email, display_name: name } }),
      )
    }),

    http.get(apiUrl('/api/v1/me'), ({ request }) => {
      const session = this.sessionOf(request)
      if (session === undefined) return problem(401)
      this.authorized.push(session.me.user.email)
      return HttpResponse.json(session.me)
    }),
  ]

  // Long enough for a second tab to get in between if nothing stops it.
  private async touchCookie() {
    this.touchingCookie += 1
    this.overlapped ||= this.touchingCookie > 1
    await delay(20)
    this.touchingCookie -= 1
  }

  private revokeCookieSession() {
    const session = this.sessions.get(this.refreshTokens.get(this.cookie ?? '')?.sid ?? '')
    if (session !== undefined) session.revoked = true
  }

  private open(me: Schemas['Me']) {
    this.revokeCookieSession()
    const sid = `session-${String(this.sessions.size + 1)}`
    this.sessions.set(sid, { me, revoked: false })
    return this.issue(sid)
  }

  private issue(sid: string): Schemas['AccessToken'] {
    this.issued += 1
    this.cookie = `refresh-${String(this.issued)}`
    this.refreshTokens.set(this.cookie, { sid, used: false })
    const accessToken = `e30.${btoa(JSON.stringify({ sid, n: this.issued }))}.signature`
    this.accessTokens.set(accessToken, sid)
    return { access_token: accessToken, expires_in: 900 }
  }
}
