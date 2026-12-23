import { useLoaderData } from 'react-router'

import type { components } from '../lib/api/schema.gen'

export function Home() {
  const me = useLoaderData<components['schemas']['Me']>()

  return (
    <main className="px-4 py-6 sm:px-6">
      <h1 className="text-title font-semibold">{me.organization.name}</h1>
    </main>
  )
}
