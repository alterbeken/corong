import { useMutation } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { saveAs } from '../../lib/download'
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
  const running = useRef<AbortController>(undefined)
  useEffect(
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
          onClick={() => {
            download.mutate()
          }}
        >
          {t(download.isPending ? 'export.busy' : 'export.action')}
        </Button>
        <p className="text-label text-karbon">{t('export.what')}</p>
      </div>
      {/* Always there: screen readers miss a text that arrives together with its region. */}
      <div aria-live="polite">
        {download.isSuccess && (
          <p className="mt-3 w-fit rounded-nota border border-tinta px-2.5 py-1.5">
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
