import { useEffect, useRef } from 'react'

import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { ButtonLink } from '../../components/ButtonLink'
import type { Api } from '../../lib/api/client'
import { todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'
import { movedText, nextStep, stepFailure, useStep } from './steps'
import { WhatsappLink } from './WhatsappLink'

// Where the form that moves a lead opens with won picked.
export const winHash = '#menang'

// What to do with a lead without opening it: write to them, then say that it happened. After
// that the row keeps its place, with the way back instead of the buttons.
interface RowActionsProps {
  api: Api
  lead: Lead
  onMoved: () => void
}

export function RowActions({ api, lead, onMoved }: RowActionsProps) {
  const { organization, user } = useMe()
  const { move, undo, press } = useStep(api, lead)
  const next = nextStep(lead.stage)
  // Not anymore once the list was loaded again and has the lead with its new stage.
  const moved =
    move.data !== undefined && move.data.lead.stage !== lead.stage && !undo.isSuccess
      ? move.data
      : undefined

  // The button that had the focus is gone.
  const done = useRef<HTMLParagraphElement>(null)
  const button = useRef<HTMLButtonElement>(null)
  const isMoved = moved !== undefined
  useEffect(() => {
    if (document.activeElement !== document.body) return
    if (isMoved) done.current?.focus({ preventScroll: true })
    else if (undo.isSuccess) button.current?.focus({ preventScroll: true })
  }, [isMoved, undo.isSuccess])

  const error = undo.error ?? move.error
  const failure = error !== null && (
    <p role="alert" className="w-full text-label text-buruk">
      {stepFailure(error)}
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
              undo.mutate(moved)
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
                move.mutate(next.to, { onSuccess: onMoved })
              })
            }}
          >
            {move.isPending ? t('lead.moving') : next.label} {name}
          </Button>
        ))}
      {undo.data !== undefined && (
        <p role="status" className="w-full text-label text-sekunder md:text-right">
          {t('lead.undone', { to: t(`stage.${undo.data.lead.stage}`) })}
        </p>
      )}
      {failure}
    </div>
  )
}
