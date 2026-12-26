// What differs between servers and is known when the pages are built. Read on every
// call, so a test can change it.

// The API refuses registrations by its own setting, REGISTRATION. This one only
// takes the links away.
export const registrationClosed = () => import.meta.env.VITE_REGISTRATION === 'closed'

// The most leads the API puts in one file, by its setting EXPORT_MAX_ROWS. It only says so
// when it refuses, and a refusal counts as a download. Undefined if nobody said it here.
export function exportMaxRows(): number | undefined {
  const text = import.meta.env.VITE_EXPORT_MAX_ROWS ?? ''
  return /^[1-9]\d*$/.test(text) ? Number(text) : undefined
}

// An account for everyone who wants to look around. Its password ends up in the
// JavaScript of the page, so it has to belong to a viewer.
export function demoAccount(): { email: string; password: string } | undefined {
  const email = import.meta.env.VITE_DEMO_EMAIL ?? ''
  const password = import.meta.env.VITE_DEMO_PASSWORD ?? ''
  return email === '' || password === '' ? undefined : { email, password }
}

export const isDemoAccount = (email: string) =>
  demoAccount()?.email.toLowerCase() === email.toLowerCase()
