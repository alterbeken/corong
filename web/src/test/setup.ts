import '@testing-library/jest-dom/vitest'
import { cleanup, configure } from '@testing-library/react'
import { afterAll, afterEach, vi } from 'vitest'

import { LockQueue } from './locks'
import { server } from './server'

// Started at import time, not in beforeAll: the API client keeps a reference
// to fetch when its module loads, so interception has to be in place first.
server.listen({ onUnhandledFrame: 'error' })

// The first page with a chart loads the chart library, which can hold up the
// tests after it for longer than the usual second.
configure({ asyncUtilTimeout: 5_000 })

// jsdom has no Web Locks and does not scroll.
Object.defineProperty(navigator, 'locks', { value: new LockQueue() })
window.scrollTo = () => undefined
Element.prototype.scrollIntoView = () => undefined

afterEach(() => {
  cleanup()
  vi.useRealTimers()
  vi.restoreAllMocks()
  server.resetHandlers()
})

afterAll(() => {
  server.close()
})
