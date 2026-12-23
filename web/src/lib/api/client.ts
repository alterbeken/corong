import createClient from 'openapi-fetch'

import type { paths } from './schema.gen'

// Resolved against the page origin so a relative default like /api works
// everywhere a Request is built, including the test environment.
const baseUrl = new URL(import.meta.env.VITE_API_BASE_URL ?? '/api', window.location.origin)

export const api = createClient<paths>({ baseUrl: baseUrl.href.replace(/\/$/, '') })
