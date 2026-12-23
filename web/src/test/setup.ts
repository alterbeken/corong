import '@testing-library/jest-dom/vitest'
import { cleanup } from '@testing-library/react'
import { afterAll, afterEach } from 'vitest'

import { LockQueue } from './locks'
import { server } from './server'

// Started at import time, not in beforeAll: the API client keeps a reference
// to fetch when its module loads, so interception has to be in place first.
server.listen({ onUnhandledFrame: 'error' })

// jsdom has no Web Locks and does not scroll.
Object.defineProperty(navigator, 'locks', { value: new LockQueue() })
window.scrollTo = () => undefined

afterEach(() => {
  cleanup()
  server.resetHandlers()
})

afterAll(() => {
  server.close()
})
