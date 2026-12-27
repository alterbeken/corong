import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, useState } from 'react'

import { useChangeHeaders } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Confirm } from '../../components/Confirm'
import { Notice } from '../../components/Notice'
import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { ImportJob } from './queries'

interface DeleteImportedProps {
  api: Api
  job: ImportJob
  refresh: () => Promise<{ data: ImportJob | undefined; error: Error | null }>
}

// For a file that should not have been imported. Its leads go, the result of the import stays.
export function DeleteImported({ api, job, refresh }: DeleteImportedProps) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const left = job.leads_left ?? 0
  // The numbers the question is about.
  const [asking, setAsking] = useState<{ left: number; workedOn: number }>()
  const [looking, setLooking] = useState(false)
  const [failure, setFailure] = useState<string>()
  const box = useRef<HTMLDivElement>(null)

  const remove = useMutation({
    mutationFn: async () =>
      unwrap(
        await api.DELETE('/api/v1/imports/{import_id}/leads', {
          headers,
          params: { path: { import_id: job.id ?? '' } },
        }),
      ),
    onSuccess: async () => {
      setAsking(undefined)
      // The button that opened the question is gone.
      box.current?.focus()
      await queryClient.invalidateQueries({ queryKey: ['imports'] })
      await queryClient.invalidateQueries({ queryKey: ['leads'] })
    },
    onError: (error) => {
      setAsking(undefined)
      setFailure(failureMessage(error))
    },
  })

  // Somebody may have worked on these leads since the page was opened.
  const ask = async () => {
    setFailure(undefined)
    setLooking(true)
    const { data, error } = await refresh()
    setLooking(false)
    if (error !== null || data === undefined) setFailure(failureMessage(error))
    else if (data.leads_left !== undefined && data.leads_left > 0) {
      setAsking({ left: data.leads_left, workedOn: data.leads_worked_on ?? 0 })
    }
  }

  const count = formatNumber(asking?.left ?? 0)
  return (
    <div ref={box} tabIndex={-1} className="outline-none">
      <Card as="div">
        {remove.data !== undefined && (
          <Notice>{t('import.deleted', { count: formatNumber(remove.data.deleted) })}</Notice>
        )}
        {failure !== undefined && <Notice tone="error">{failure}</Notice>}
        {left === 0 ? (
          <p>{t('import.allGone')}</p>
        ) : (
          <div>
            <Button
              variant="secondary"
              busy={looking || asking !== undefined}
              onClick={() => void ask()}
            >
              {t('import.deleteLeads')}
            </Button>
          </div>
        )}
        {asking !== undefined && (
          <Confirm
            tone="danger"
            question={t('import.deleteQuestion', { count })}
            action={remove.isPending ? t('lead.deleting') : t('import.deleteConfirm', { count })}
            cancel={t('action.cancel')}
            busy={remove.isPending}
            onConfirm={() => {
              remove.mutate()
            }}
            onCancel={() => {
              setAsking(undefined)
            }}
          >
            {asking.workedOn > 0 && (
              <p>{t('import.deleteWorkedOn', { count: formatNumber(asking.workedOn) })}</p>
            )}
            <p>{t('import.deleteWarning')}</p>
            <p>{t('lead.deleteReports')}</p>
          </Confirm>
        )}
      </Card>
    </div>
  )
}
