import { useOutletContext } from 'react-router'

import type { components } from '../lib/api/schema.gen'
import { sessionHeader } from '../lib/api/session'

export type Me = components['schemas']['Me']

export interface ShellData {
  me: Me
  // The session me was loaded with.
  sessionId: string | undefined
}

// For pages inside AppShell, which has it loaded before they show.
export const useMe = () => useOutletContext<ShellData>().me

// The headers for every request that changes something. AppShell takes the page
// down when the session changes, so a page never sees a second value here.
export function useChangeHeaders(): Record<string, string> {
  return { [sessionHeader]: useOutletContext<ShellData>().sessionId ?? '' }
}

// Hides what the API would refuse, see docs/authz.md. The API still decides.
export const useCanEdit = () => useMe().role !== 'viewer'
