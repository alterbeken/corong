import { queryOptions } from '@tanstack/react-query'

import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import type { components } from '../../lib/api/schema.gen'

export type ImportJob = components['schemas']['ImportJob']
export type Notices = NonNullable<ImportJob['notices']>
export type RowError = ImportJob['errors'][number]

export const importQuery = (api: Api, id: string) =>
  queryOptions({
    queryKey: ['imports', id],
    queryFn: async ({ signal }) =>
      unwrap(
        await api.GET('/api/v1/imports/{import_id}', {
          params: { path: { import_id: id } },
          signal,
        }),
      ),
  })

interface Upload {
  file: File
  dryRun: boolean
  headers: Record<string, string>
}

// The file on the computer is no longer the one that was chosen.
export class FileChangedError extends Error {
  override name = 'FileChangedError'
}

export async function sendFile(api: Api, { file, dryRun, headers }: Upload): Promise<ImportJob> {
  // A browser that cannot read it any more would only say that the request failed.
  await file
    .slice(0, 1)
    .arrayBuffer()
    .catch(() => {
      throw new FileChangedError()
    })
  return unwrap(
    await api.POST('/api/v1/imports', {
      headers,
      params: { query: { dry_run: dryRun } },
      // The contract can only call a file a string.
      body: { file: '' },
      bodySerializer: () => {
        const form = new FormData()
        form.append('file', file)
        return form
      },
    }),
  )
}
