import { QueryClient, queryOptions, type QueryKey } from '@tanstack/react-query'

import type { Api } from '../lib/api/client'
import { ApiError, isWaking, unwrap } from '../lib/api/errors'
import { GaveUpError, type OnMe } from '../lib/api/session'
import { askAgainMs, wakingMs } from '../lib/patience'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A refusal stays a refusal, only trouble on the way is worth a retry. A server that
        // is starting says so and gets as long as at the beginning of a visit.
        retry: (failures, error) => {
          if (isWaking(error)) return failures < wakingMs / askAgainMs
          if (error instanceof GaveUpError) return false
          return failures < 2 && !(error instanceof ApiError && error.status < 500)
        },
        retryDelay: (failures, error) =>
          isWaking(error) ? askAgainMs : Math.min(1_000 * 2 ** failures, 30_000),
        // Otherwise a request without a connection waits and says nothing. This way it
        // fails like any other, and is sent again once there is a connection.
        networkMode: 'always',
        refetchOnReconnect: true,
      },
      // A change that waits for a connection could arrive long after somebody gave up on it.
      mutations: { networkMode: 'always' },
    },
  })
}

const meKey = ['me']

export const isMe = (queryKey: QueryKey) => queryKey[0] === meKey[0]

// A page that just opened gets the profile together with its access token, and does
// not have to ask for it before it can show anything.
export const keepMe =
  (queryClient: QueryClient): OnMe =>
  (me) => {
    queryClient.setQueryData(meKey, me)
  }

export const meQuery = (api: Api) =>
  queryOptions({
    queryKey: meKey,
    queryFn: async ({ signal }) => unwrap(await api.GET('/api/v1/me', { signal })),
  })
