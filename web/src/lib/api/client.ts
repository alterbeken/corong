import createClient, { type Client } from 'openapi-fetch'

import type { paths } from './schema.gen'
import { createSession, type OnMe, type Session } from './session'

// Resolved against the page origin so a relative default works everywhere a
// Request is built, including the test environment.
const baseUrl = new URL(
  import.meta.env.VITE_API_BASE_URL ?? '/',
  window.location.origin,
).href.replace(/\/$/, '')

export type Api = Client<paths>

export function createApi(onMe?: OnMe): { api: Api; session: Session } {
  const session = createSession(createClient<paths>({ baseUrl }), onMe)
  return { api: createClient<paths>({ baseUrl, fetch: session.fetch }), session }
}
