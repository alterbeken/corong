// A free host puts the API to sleep when nobody uses it, and waking it up takes about
// a minute.

// After this long without an answer the page says why nothing happens.
export const noticeAfterMs = 4_000

// How long the first request of a visit and a sign-in may take.
export const wakingMs = 100_000

// The proxy answers 502 while the API is not there yet.
export const askAgainMs = 3_000
