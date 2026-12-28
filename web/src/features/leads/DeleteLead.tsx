import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useNavigate } from 'react-router'

import { useChangeHeaders, useLeadsPath } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Confirm } from '../../components/Confirm'
import { Notice } from '../../components/Notice'
import type { Api } from '../../lib/api/client'
import { refusal } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { t } from '../../lib/i18n'
import { justDeleted } from './justAdded'
import type { Lead } from './queries'
import { nextStages } from './stages'

export function DeleteLead({ api, lead }: { api: Api; lead: Lead }) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const leadsPath = useLeadsPath()
  const [asking, setAsking] = useState(false)

  const remove = useMutation({
    mutationFn: async () => {
      const { response } = await api.DELETE('/api/v1/leads/{lead_id}', {
        headers,
        params: { path: { lead_id: lead.id } },
      })
      // Gone already is what was asked for.
      if (!response.ok && response.status !== 404) throw refusal(response)
    },
    onSuccess: async () => {
      await navigate(leadsPath, { replace: true, state: justDeleted(lead.contact_name) })
      queryClient.removeQueries({ queryKey: ['leads', 'detail', lead.id] })
      await queryClient.invalidateQueries({ queryKey: ['leads'] })
    },
    onError: () => {
      setAsking(false)
    },
  })

  return (
    <div className="flex flex-col items-start gap-4">
      {remove.error !== null && <Notice tone="error">{failureMessage(remove.error)}</Notice>}
      <Button
        variant="secondary"
        busy={asking}
        onClick={() => {
          remove.reset()
          setAsking(true)
        }}
      >
        {t('lead.delete')}
      </Button>
      {asking && (
        <Confirm
          tone="danger"
          question={t('lead.deleteQuestion', { name: lead.contact_name })}
          action={t(remove.isPending ? 'lead.deleting' : 'lead.delete')}
          cancel={t('action.cancel')}
          busy={remove.isPending}
          onConfirm={() => {
            remove.mutate()
          }}
          onCancel={() => {
            setAsking(false)
          }}
        >
          <p>{t('lead.deleteWarning')}</p>
          <p>{t('lead.deleteReports')}</p>
          {nextStages(lead.stage).includes('lost') && <p>{t('lead.deleteOrLost')}</p>}
        </Confirm>
      )}
    </div>
  )
}
