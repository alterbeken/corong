import type { QueryClient } from '@tanstack/react-query'
import type { DataRouter } from 'react-router'

import type { Session } from '../lib/api/session'

// Whoever is signed in now must not see what was loaded for the previous
// person. Running the loaders again also sends the page where it belongs: to
// the sign-in form, or back from it.
export function followSession(session: Session, queryClient: QueryClient, router: DataRouter) {
  return session.subscribe(() => {
    queryClient.clear()
    void router.revalidate()
  })
}
