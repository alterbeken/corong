import { useMutation } from '@tanstack/react-query'
import { useLayoutEffect, useId, useRef } from 'react'

import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { exportMaxRows } from '../../lib/deployment'
import { saveAs } from '../../lib/download'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { LeadFilters } from './filters'

const filename = 'prospek.csv'

const tooMany = (error: Error) =>
  error instanceof ApiError && error.fields.some(({ code }) => code === 'too_many_rows')

interface ExportLeadsProps {
  api: Api
  filters: LeadFilters
  // False while nobody knows yet whether there are any.
  ready: boolean
}

// Needs the filters as its key. With other filters it starts over, and a file that was
// still on its way is not saved: it would look like the one for the list on the screen.

export function ExportLeads({ api, filters, ready }: ExportLeadsProps) {
  const limit = exportMaxRows()
  const aboutId = useId()
  const running = useRef<AbortController>(undefined)
  // A plain effect stops it a moment after the list has changed, and a file can arrive
  // in that moment.
  useLayoutEffect(
    () => () => {
      running.current?.abort()
    },
    [],
  )
  const download = useMutation({
    mutationFn: async () => {
      const { signal } = (running.current = new AbortController())
      const blob = unwrap(
        await api.GET('/api/v1/leads/export.csv', {
          params: { query: filters },
          parseAs: 'blob',
          signal,
        }),
      )
      if (!signal.aborted) saveAs(blob, filename)
    },
  })

  return (
    <div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="secondary"
          busy={!ready || download.isPending}
          aria-describedby={aboutId}
          onClick={() => {
            download.mutate()
          }}
        >
          {t(download.isPending ? 'export.busy' : 'export.action')}
        </Button>
        <div id={aboutId} className="max-w-prose text-label text-redup">
          <p>{t('export.what')}</p>
          {limit !== undefined && <p>{t('export.limit', { count: formatNumber(limit) })}</p>}
        </div>
      </div>
      {/* Always there: screen readers miss a text that arrives together with its region. */}
      <div aria-live="polite">
        {download.isSuccess && (
          <p className="mt-3 w-fit rounded-unsur bg-info px-4 py-2.5">
            {t('export.done', { filename })}
          </p>
        )}
      </div>
      {download.error !== null && (
        <div className="mt-3">
          <Notice tone="error">
            {tooMany(download.error) ? t('export.tooMany') : failureMessage(download.error)}
          </Notice>
        </div>
      )}
    </div>
  )
}
