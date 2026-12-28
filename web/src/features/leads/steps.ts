import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useRef, type KeyboardEvent, type MouseEvent } from 'react'

import { useChangeHeaders } from '../../app/useMe'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { changeFailure } from '../../lib/api/failureMessage'
import { formatClock, formatShortDay } from '../../lib/format'
import { t } from '../../lib/i18n'
import { leadChanged, othersChanged, type Lead, type LeadDetail } from './queries'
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

// The button for the way back can appear right under the finger, and the second half of a
// double click would take the move back without a word.
const doubleClick = 600
// How far a finger moves between the two, in pixels.
const sameSpot = 40

// For a list whose rows change under the finger, also in height, so that something of another row
// can be there. Whoever is quick and presses somewhere else is not held up. A key presses at 0,
// 0, so there it is another place once the focus was moved on.
export function useSteadyList() {
  const changed = useRef(-doubleClick)
  const last = useRef<{ x: number; y: number }>(undefined)
  const elsewhere = () => {
    last.current = undefined
  }
  return {
    changes: () => {
      changed.current = performance.now()
    },
    // For the element around the list.
    guard: {
      onClickCapture: (event: MouseEvent) => {
        const { clientX: x, clientY: y } = event
        const before = last.current
        last.current = { x, y }
        const isNear = before !== undefined && Math.hypot(x - before.x, y - before.y) < sameSpot
        if (!isNear || performance.now() - changed.current >= doubleClick) return
        event.preventDefault()
        event.stopPropagation()
      },
      onKeyDownCapture: (event: KeyboardEvent) => {
        if (event.key === 'Tab') elsewhere()
      },
      onWheelCapture: elsewhere,
    },
  }
}

// A move with the time of now and without a question, and the way back from it.
export function useStep(api: Api, lead: Pick<Lead, 'id' | 'stage'>) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const changed = useRef(-doubleClick)
  // The second of two clicks can come before the button knows that it is busy.
  const running = useRef(false)
  // For everything that can be pressed after a change, where no list does that.
  const press = (action: () => void) => {
    if (performance.now() - changed.current >= doubleClick) action()
  }
  const once =
    <Args extends unknown[]>(mutate: (...args: Args) => void) =>
    (...args: Args) => {
      if (running.current) return
      running.current = true
      mutate(...args)
    }
  const onSettled = () => {
    running.current = false
  }
  const onSuccess = (detail: LeadDetail) => {
    changed.current = performance.now()
    return leadChanged(queryClient, api, detail)
  }
  const onError = async (error: Error) => {
    // Whom to contact stays as it is, with the way back in its other rows.
    if (isOutdated(error)) await othersChanged(queryClient)
  }
  const move = useMutation({
    // An answer that is on its way would take the row that moves out of the list.
    onMutate: async () => {
      await queryClient.cancelQueries({ queryKey: ['leads', 'contact'] })
      return { from: lead.stage }
    },
    onError,
    mutationFn: async (stage: Stage) =>
      unwrap(
        await api.POST('/api/v1/leads/{lead_id}/events', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: { stage },
        }),
      ),
    onSuccess,
    onSettled,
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
    onSuccess,
    onSettled,
  })
  return {
    move: { ...move, mutate: once(move.mutate) },
    undo: { ...undo, mutate: once(undo.mutate) },
    press,
  }
}

// Picks the day to get in touch again, or removes it with null.
export function useFollowUp(api: Api, lead: Pick<Lead, 'id'>) {
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  return useMutation({
    // As for a move.
    onMutate: () => queryClient.cancelQueries({ queryKey: ['leads', 'contact'] }),
    mutationFn: async (day: string | null) =>
      unwrap(
        await api.PUT('/api/v1/leads/{lead_id}/follow-up', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: { follow_up_on: day },
        }),
      ),
    onSuccess: (detail) => leadChanged(queryClient, api, detail),
    onError: async (error) => {
      if (isOutdated(error)) await othersChanged(queryClient)
    },
  })
}

export function followUpFailure(error: Error): string {
  if (error instanceof ApiError && error.status === 409) return t('followUp.closed')
  if (error instanceof ApiError && error.status === 404) return t('lead.notFound')
  if (error instanceof ApiError && error.fields.length > 0) return t('followUp.outOfRange')
  return changeFailure(error)
}

// One click each. Another day is picked on the page of the lead.
export const quickDays = [
  { label: 'followUp.tomorrow', days: 1 },
  { label: 'followUp.inThree', days: 3 },
  { label: 'followUp.inSeven', days: 7 },
] as const

export function stepFailure(error: Error): string {
  if (!isOutdated(error)) return changeFailure(error)
  return t(
    error instanceof ApiError && error.status === 404 ? 'lead.notFound' : 'lead.moveConflict',
  )
}

// Not found can be the move as well, if it was taken back already.
export const undoFailure = (error: Error): string =>
  isOutdated(error) ? t('lead.undoConflict') : changeFailure(error)

interface Clock {
  today: string
  timeZone: string
}

// What a move did, in words. A follow-up day that had come goes with it. A move without a
// question says which time it wrote down: whoever called this morning may want another one.
export function movedText(
  before: Pick<Lead, 'follow_up_on'>,
  after: LeadDetail,
  quick: boolean,
  { today, timeZone }: Clock,
) {
  const day = before.follow_up_on
  const to = t(`stage.${after.lead.stage}`)
  const at = quick ? after.events.at(-1)?.occurred_at : undefined
  const text =
    at === undefined
      ? t('lead.moved', { to })
      : t('lead.movedAt', { to, time: formatClock(at, timeZone) })
  if (day === null || day > today || after.lead.follow_up_on !== null) return text
  return `${text} ${t('lead.followUpDone', { day: formatShortDay(day) })}`
}
