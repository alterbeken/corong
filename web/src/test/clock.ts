import { vi } from 'vitest'

// What a page shows depends on the day, most of all in the first two weeks of a quarter.
// Only the date stands still, so everything that waits goes on. setup.ts starts it again.
export function stopClock(now = '2026-12-26T03:00:00Z') {
  vi.useFakeTimers({ toFake: ['Date'], now: new Date(now) })
}
