import { useEffect, useRef, useState } from 'react'

import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { ButtonLink } from '../../components/ButtonLink'
import type { Api } from '../../lib/api/client'
import { addDays, todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { formatDayWithWeekday } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'
import {
  followUpFailure,
  movedText,
  nextStep,
  quickDays,
  stepFailure,
  undoFailure,
  useFollowUp,
  useStep,
} from './steps'
import { WhatsappLink } from './WhatsappLink'

// Where the form that moves a lead opens with won picked.
export const winHash = '#menang'

interface PostponeProps {
  name: string
  busy: boolean
  failure: string | undefined
  onPick: (days: number) => void
  onCancel: () => void
}

// Takes the place of the buttons of a row, so that none of them is pressed by mistake.
function Postpone({ name, busy, failure, onPick, onCancel }: PostponeProps) {
  const first = useRef<HTMLButtonElement>(null)
  useEffect(() => {
    first.current?.focus({ preventScroll: true })
  }, [])
  return (
    <div
      role="group"
      aria-label={t('contact.postponeAbout', { name })}
      className="flex flex-wrap gap-2 md:justify-end"
    >
      {quickDays.map(({ label, days }, index) => (
        <Button
          key={label}
          ref={index === 0 ? first : undefined}
          variant="secondary"
          busy={busy}
          onClick={() => {
            onPick(days)
          }}
        >
          {t(label)}
        </Button>
      ))}
      <Button variant="text" busy={busy} onClick={onCancel}>
        {t('action.cancel')}
      </Button>
      {failure !== undefined && (
        <p role="alert" className="w-full text-label text-buruk">
          {failure}
        </p>
      )}
    </div>
  )
}

// What to do with a lead without opening it: write to them, then say that it happened. After
// that the row keeps its place, with the way back instead of the buttons.
interface RowActionsProps {
  api: Api
  lead: Lead
  // Whether to offer another day to get in touch.
  canPostpone: boolean
  // The lead as it is now, also after a change was taken back.
  onChanged: (after: Lead) => void
}

export function RowActions({ api, lead, canPostpone, onChanged }: RowActionsProps) {
  const { organization, user } = useMe()
  const { move, undo, press, changes } = useStep(api, lead)
  const later = useFollowUp(api, lead)
  const [choosing, setChoosing] = useState(false)
  const next = nextStep(lead.stage)
  // Not anymore once the list was loaded again and has the lead with another stage.
  const moved =
    move.data !== undefined && move.context?.from === lead.stage && !undo.isSuccess
      ? move.data
      : undefined

  // The button that had the focus is gone.
  const done = useRef<HTMLParagraphElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const postpone = useRef<HTMLButtonElement>(null)
  const cancelled = useRef(false)
  const isMoved = moved !== undefined
  // The day that was picked, and the one of the lead before. Not later.data, which is gone as soon
  // as another day is tried.
  const [picked, setPicked] = useState<{ day: string | null; before: string | null }>()
  // The same here: a tab that stays open has the lead back on the day that was picked.
  const day = choosing || picked?.before !== lead.follow_up_on ? undefined : picked.day
  useEffect(() => {
    const justCancelled = cancelled.current
    cancelled.current = false
    if (document.activeElement !== document.body) return
    if (isMoved || day != null) done.current?.focus({ preventScroll: true })
    else if (justCancelled) postpone.current?.focus({ preventScroll: true })
    else if (undo.isSuccess) button.current?.focus({ preventScroll: true })
  }, [isMoved, day, undo.isSuccess, choosing])

  const failure = (undo.error ?? move.error) !== null && (
    <p role="alert" className="w-full text-label text-buruk">
      {undo.error !== null
        ? undoFailure(undo.error)
        : move.error !== null && stepFailure(move.error)}
    </p>
  )
  if (moved !== undefined) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:justify-end">
        <p ref={done} tabIndex={-1} role="status">
          {movedText(lead, moved, true, {
            today: todayIn(organization.timezone),
            timeZone: organization.timezone,
          })}
        </p>
        {/* Not the button that was just pressed: a second press would take the move back. */}
        <Button
          key="undo"
          variant="secondary"
          busy={undo.isPending}
          onClick={() => {
            press(() => {
              undo.mutate(moved, {
                onSuccess: ({ lead: after }) => {
                  onChanged(after)
                },
              })
            })
          }}
        >
          {t('lead.quickUndo')} <span className="sr-only">{lead.contact_name}</span>
        </Button>
        {failure}
      </div>
    )
  }

  const name = <span className="sr-only">{lead.contact_name}</span>
  if (choosing) {
    return (
      <Postpone
        name={lead.contact_name}
        busy={later.isPending}
        failure={later.error === null ? undefined : followUpFailure(later.error)}
        onPick={(days) => {
          press(() => {
            later.mutate(addDays(todayIn(organization.timezone), days), {
              onSuccess: ({ lead: after }) => {
                changes()
                setPicked({ day: after.follow_up_on, before: lead.follow_up_on })
                setChoosing(false)
                onChanged(after)
              },
            })
          })
        }}
        onCancel={() => {
          press(() => {
            changes()
            later.reset()
            cancelled.current = true
            setChoosing(false)
          })
        }}
      />
    )
  }
  // The day that was there before may be over, and nobody can pick that again. So there is no
  // way back, only another day.
  if (day != null) {
    return (
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 md:justify-end">
        <p ref={done} tabIndex={-1} role="status">
          {t('contact.postponed', { day: formatDayWithWeekday(day) })}
        </p>
        <Button
          variant="secondary"
          onClick={() => {
            press(() => {
              changes()
              setChoosing(true)
            })
          }}
        >
          {t('action.edit')} {name}
        </Button>
      </div>
    )
  }
  return (
    // Next to each other if both fit, otherwise each in a row of its own.
    <div className="flex flex-wrap gap-2 *:max-md:grow *:max-md:justify-center md:justify-end">
      <WhatsappLink lead={lead} />
      {next !== undefined &&
        (isDemoAccount(user.email) ? (
          <Button variant="secondary" disabled>
            {next.label} {name}
          </Button>
        ) : next.to === 'won' ? (
          // Its value has to be asked for, and a row has no room for that.
          <ButtonLink variant="secondary" to={`/prospek/${lead.id}${winHash}`}>
            <span>
              {next.label} {name}
            </span>
          </ButtonLink>
        ) : (
          <Button
            ref={button}
            variant="secondary"
            busy={move.isPending}
            onClick={() => {
              press(() => {
                undo.reset()
                move.mutate(next.to, {
                  onSuccess: ({ lead: after }) => {
                    onChanged(after)
                  },
                })
              })
            }}
          >
            {move.isPending ? t('lead.moving') : next.label} {name}
          </Button>
        ))}
      {canPostpone && (
        // A line of its own on every row, so the buttons above are where one looks for them.
        <div className="flex max-md:justify-center md:basis-full md:justify-end">
          <Button
            ref={postpone}
            variant="text"
            disabled={isDemoAccount(user.email)}
            onClick={() => {
              press(() => {
                changes()
                // Both, or the move that was taken back would seem to be there again.
                undo.reset()
                move.reset()
                setChoosing(true)
              })
            }}
          >
            {t('contact.postpone')} {name}
          </Button>
        </div>
      )}
      {undo.data !== undefined && (
        <p role="status" className="w-full text-label text-sekunder md:text-right">
          {t('lead.undone', { to: t(`stage.${undo.data.lead.stage}`) })}
        </p>
      )}
      {failure}
    </div>
  )
}
