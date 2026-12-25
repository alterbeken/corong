import { useMutation } from '@tanstack/react-query'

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

export function ExportLeads({ api, filters, ready }: ExportLeadsProps) {
  const download = useMutation({
    mutationFn: async (query: LeadFilters) =>
      unwrap(await api.GET('/api/v1/leads/export.csv', { params: { query }, parseAs: 'blob' })),
    onSuccess: (blob) => {
      saveAs(blob, filename)
    },
  })
  // What came of it says nothing about a list with other filters.
  const current = JSON.stringify(download.variables) === JSON.stringify(filters)

  return (
    <div className="flex flex-col items-start gap-3">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button
          variant="secondary"
          busy={!ready || download.isPending}
          onClick={() => {
            download.mutate(filters)
          }}
        >
          {t(download.isPending ? 'export.busy' : 'export.action')}
        </Button>
        <p className="text-label text-karbon">{t('export.what')}</p>
      </div>
      {current && download.isSuccess && <Notice>{t('export.done', { filename })}</Notice>}
      {current && download.error !== null && (
        <Notice tone="error">
          {tooMany(download.error) ? t('export.tooMany') : failureMessage(download.error)}
        </Notice>
      )}
    </div>
  )
}
