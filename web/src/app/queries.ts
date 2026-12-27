import { QueryClient, queryOptions, type QueryKey } from '@tanstack/react-query'

import type { Api } from '../lib/api/client'
import { ApiError, unwrap } from '../lib/api/errors'
import type { OnMe } from '../lib/api/session'

export function createQueryClient(): QueryClient {
  return new QueryClient({
    defaultOptions: {
      queries: {
        staleTime: 30_000,
        // A refusal stays a refusal, only trouble on the way is worth a retry.
        retry: (failures, error) =>
          failures < 2 && !(error instanceof ApiError && error.status < 500),
      },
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
