// Runs at Cloudflare in front of the pages, see docs/deploy.md. The browser only sees
// one origin, as with web/Caddyfile: files come from the build, /api from the server
// that runs it.

export interface Env {
  // Where the API runs, without a path. Missing until someone sets it.
  API_ORIGIN?: string
  // The same value as PROXY_SECRET of the API.
  PROXY_SECRET?: string
  ASSETS: { fetch: (request: Request) => Promise<Response> }
}

// The names are in api/internal/http/middleware/gateway.go too.
const secretHeader = 'X-Corong-Proxy-Secret'
const clientHeader = 'X-Corong-Client-IP'

// For answers of this file itself, and of the API where it does not say otherwise.
// Cloudflare only adds public/_headers to files.
const ownHeaders = {
  'Cache-Control': 'no-store',
  'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
  'Referrer-Policy': 'same-origin',
  'Strict-Transport-Security': 'max-age=31536000',
  'X-Content-Type-Options': 'nosniff',
}

const wakingSeconds = 5

// Timeouts, from the host or from Cloudflare in between. Unlike a refused connection
// they do not say that the request never arrived.
const gaveUpWaiting = [504, 520, 522, 524]

const noAnswer = 'The API did not answer.'

function problem(status: number, title: string, headers: Record<string, string> = {}) {
  return new Response(JSON.stringify({ type: 'about:blank', title, status }), {
    status,
    headers: { ...ownHeaders, 'Content-Type': 'application/problem+json', ...headers },
  })
}

async function forward(request: Request, env: Env): Promise<Response> {
  if (!env.API_ORIGIN || !env.PROXY_SECRET) {
    return problem(500, 'API_ORIGIN and PROXY_SECRET are not set for this Worker.')
  }
  if (!/^https?:\/\/[^/]+\/?$/.test(env.API_ORIGIN)) {
    return problem(500, 'API_ORIGIN has to look like https://api.example.com.')
  }
  // Cloudflare sets this one itself, whatever the client sent.
  const client = request.headers.get('CF-Connecting-IP')
  if (client === null) return problem(400, 'The address of the client is not known.')

  const { pathname, search } = new URL(request.url)
  const forwarded = new Request(new URL(pathname + search, env.API_ORIGIN), request)
  forwarded.headers.set(clientHeader, client)
  forwarded.headers.set(secretHeader, env.PROXY_SECRET)
  forwarded.headers.delete('X-Forwarded-For')

  let answer: Response
  try {
    // A redirect is for the browser. Following it would send the secret along.
    answer = await fetch(forwarded, { redirect: 'manual' })
  } catch {
    // The request may have arrived, so the page must not send it again by itself.
    return problem(504, noAnswer)
  }
  // The API puts this on every answer. Without it the host spoke, which shows a page of
  // its own while it starts the API.
  if (!answer.headers.has('X-Request-Id')) {
    await answer.body?.cancel()
    if (gaveUpWaiting.includes(answer.status)) return problem(504, noAnswer)
    return problem(502, 'The API is still starting.', { 'Retry-After': String(wakingSeconds) })
  }
  const response = new Response(answer.body, answer)
  for (const [name, value] of Object.entries(ownHeaders)) {
    if (!response.headers.has(name)) response.headers.set(name, value)
  }
  return response
}

export default {
  // Only for addresses that are no file of the build.
  fetch(request: Request, env: Env): Promise<Response> | Response {
    const { pathname } = new URL(request.url)
    if (pathname.startsWith('/api/')) return forward(request, env)
    // A file of an earlier version. With index.html as the answer, a browser would keep
    // the page for a year as if it were a script.
    if (pathname.startsWith('/assets/')) {
      return new Response('404 Not Found', { status: 404, headers: ownHeaders })
    }
    return env.ASSETS.fetch(new Request(new URL('/', request.url), request))
  },
}
