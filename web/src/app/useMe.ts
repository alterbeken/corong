import { useOutletContext } from 'react-router'

import type { components } from '../lib/api/schema.gen'

export type Me = components['schemas']['Me']

export interface ShellData {
  me: Me
  // The session me was loaded with.
  sessionId: string | undefined
}

// For pages inside AppShell, which has it loaded before they show.
export const useMe = () => useOutletContext<Me>()
