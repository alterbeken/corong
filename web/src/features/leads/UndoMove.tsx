import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { flushSync } from 'react-dom'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Confirm } from '../../components/Confirm'
import { Notice } from '../../components/Notice'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { formatDateTime } from '../../lib/format'
import { t } from '../../lib/i18n'
import { leadChanged, type LeadDetail } from './queries'
import type { Stage } from './stages'

interface Step {
  id: number
  from: Stage
  to: Stage
  time: string
}

// The event with which a lead came in is not a move.
function lastMove({ events }: LeadDetail): Step | undefined {
  const last = events.at(-1)
  const before = events.at(-2)
  if (last === undefined || before === undefined) return undefined
  return {
    id: last.id,
    from: last.stage_from ?? before.stage_to,
    to: last.stage_to,
    time: last.occurred_at,
  }
}

// Someone else moved the lead (409), undid the same move or deleted the lead (404).
const isOutdated = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.status === 404)

interface UndoMoveProps {
  api: Api
  detail: LeadDetail
  // Something above the button that can take the focus once the button is gone.
  focusAbove: () => void
}

export function UndoMove({ api, detail, focusAbove }: UndoMoveProps) {
  const { lead, events } = detail
  const headers = useChangeHeaders()
  const { organization } = useMe()
  const queryClient = useQueryClient()
  // The step that was asked about, also if a newer one comes in meanwhile. The
  // API refuses to undo it then.
  const [asking, setAsking] = useState<Step>()
  const last = lastMove(detail)

  const undo = useMutation({
    mutationFn: async ({ id }: Step) =>
      unwrap(
        await api.DELETE('/api/v1/leads/{lead_id}/events/{event_id}', {
          headers,
          params: { path: { lead_id: lead.id, event_id: id } },
        }),
      ),
    onSuccess: (undone) => leadChanged(queryClient, api, undone),
    onError: async (error) => {
      if (isOutdated(error)) await queryClient.invalidateQueries({ queryKey: ['leads'] })
    },
  })
  // Not anymore once the lead moved again.
  const undone = undo.data?.events.at(-1)?.id === events.at(-1)?.id ? undo.data : undefined

  return (
    <div className="flex flex-col items-start gap-4 empty:hidden">
      {undone !== undefined && (
        <Notice>{t('lead.undone', { to: t(`stage.${undone.lead.stage}`) })}</Notice>
      )}
      {undo.error !== null && (
        <Notice tone="error">
          {isOutdated(undo.error) ? t('lead.undoConflict') : failureMessage(undo.error)}
        </Notice>
      )}
      {last !== undefined && (
        <Button
          variant="secondary"
          busy={asking !== undefined}
          onClick={() => {
            undo.reset()
            setAsking(last)
          }}
        >
          {t('lead.undo')}
        </Button>
      )}
      {asking !== undefined && (
        <Confirm
          question={t('lead.undoQuestion', {
            from: t(`stage.${asking.from}`),
            to: t(`stage.${asking.to}`),
          })}
          action={
            undo.isPending
              ? t('lead.undoing')
              : t('lead.undoConfirm', { from: t(`stage.${asking.from}`) })
          }
          cancel={t('lead.undoKeep')}
          busy={undo.isPending}
          onConfirm={() => {
            undo.mutate(asking, {
              onSettled: (_data, error) => {
                // The question gives the focus back when it goes, so it goes first.
                flushSync(() => {
                  setAsking(undefined)
                })
                if (error === null || isOutdated(error)) focusAbove()
              },
            })
          }}
          onCancel={() => {
            setAsking(undefined)
          }}
        >
          <p>
            {t('lead.undoWarning', {
              from: t(`stage.${asking.from}`),
              to: t(`stage.${asking.to}`),
              time: formatDateTime(asking.time, organization.timezone),
            })}
          </p>
        </Confirm>
      )}
    </div>
  )
}
