import { useMutation, useQueryClient } from '@tanstack/react-query'

import { useChangeHeaders } from '../../app/useMe'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { formatShortDay } from '../../lib/format'
import { t } from '../../lib/i18n'
import { leadChanged, type Lead, type LeadDetail } from './queries'
import type { Stage } from './stages'

const following = {
  new: 'contacted',
  contacted: 'qualified',
  qualified: 'proposal',
  proposal: 'won',
} as const

// The next stage and the words on its button. Undefined for a lead that is over.
export function nextStep(stage: Stage) {
  if (stage === 'won' || stage === 'lost') return undefined
  return { to: following[stage], label: t(`lead.next.${stage}`) }
}

// Someone else moved the lead (409) or deleted it (404). What the page shows is out of date.
export const isOutdated = (error: unknown) =>
  error instanceof ApiError && (error.status === 409 || error.status === 404)

// A move with the time of now and without a question, and the way back from it.
export function useStep(api: Api, lead: Pick<Lead, 'id'>) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const onError = async (error: Error) => {
    if (isOutdated(error)) await queryClient.invalidateQueries({ queryKey: ['leads'] })
  }
  const move = useMutation({
    onError,
    mutationFn: async (stage: Stage) =>
      unwrap(
        await api.POST('/api/v1/leads/{lead_id}/events', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: { stage },
        }),
      ),
    onSuccess: (detail) => leadChanged(queryClient, api, detail),
  })
  const undo = useMutation({
    onError,
    mutationFn: async (moved: LeadDetail) =>
      unwrap(
        await api.DELETE('/api/v1/leads/{lead_id}/events/{event_id}', {
          headers,
          params: { path: { lead_id: lead.id, event_id: moved.events.at(-1)?.id ?? 0 } },
        }),
      ),
    onSuccess: (detail) => leadChanged(queryClient, api, detail),
  })
  return { move, undo }
}

export function stepFailure(error: Error): string {
  if (!isOutdated(error)) return failureMessage(error)
  return t(
    error instanceof ApiError && error.status === 404 ? 'lead.notFound' : 'lead.moveConflict',
  )
}

// What a move did, in words. A follow-up day that had come goes with it.
export function movedText(before: Pick<Lead, 'follow_up_on'>, after: LeadDetail, today: string) {
  const day = before.follow_up_on
  const text = t('lead.moved', { to: t(`stage.${after.lead.stage}`) })
  if (day === null || day > today || after.lead.follow_up_on !== null) return text
  return `${text} ${t('lead.followUpDone', { day: formatShortDay(day) })}`
}
