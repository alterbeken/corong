import { useEffect, useRef, useState } from 'react'
import { useLocation } from 'react-router'

import { useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Notice } from '../../components/Notice'
import type { Api } from '../../lib/api/client'
import { todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { t } from '../../lib/i18n'
import { MoveForm } from './MoveForm'
import type { LeadDetail } from './queries'
import { winHash } from './RowActions'
import { nextStages, type Stage } from './stages'
import { movedText, nextStep, stepFailure, undoFailure, useStep } from './steps'

interface Moved {
  text: string
  detail: LeadDetail
  // A move without a question can be taken back without one too. The form asked first, and
  // the button in the history does the same for it.
  quick: boolean
}

export function MoveLead({ api, detail }: { api: Api; detail: LeadDetail }) {
  const { lead, events } = detail
  const { organization, user } = useMe()
  const { hash } = useLocation()
  const next = nextStep(lead.stage)
  // A link from the list of whom to contact, because a win needs its value.
  const [linked] = useState(hash === winHash && nextStages(lead.stage).includes('won'))
  const [form, setForm] = useState<{ preset: Stage | undefined } | undefined>(
    linked ? { preset: 'won' } : undefined,
  )
  const [moved, setMoved] = useState<Moved>()
  const [problem, setProblem] = useState<string>()
  const { move, undo, press } = useStep(api, lead)
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (linked) title.current?.focus()
  }, [linked])

  const start = () => {
    setProblem(undefined)
    setMoved(undefined)
    undo.reset()
  }
  const done = (after: LeadDetail, quick: boolean) => {
    const text = movedText(lead, after, quick, {
      today: todayIn(organization.timezone),
      timeZone: organization.timezone,
    })
    setMoved({ text, detail: after, quick })
    setForm(undefined)
    // The button or the form that had the focus is gone.
    title.current?.focus()
  }
  const failed = (text: string) => {
    setProblem(text)
    title.current?.focus()
  }
  // Not anymore once something else happened to the lead.
  const isLast = (one: LeadDetail | undefined) => one?.events.at(-1)?.id === events.at(-1)?.id
  const shown = moved !== undefined && isLast(moved.detail) ? moved : undefined

  if (isDemoAccount(user.email)) {
    if (next === undefined) return null
    return (
      <Card>
        <h2 className="text-title">{t('lead.move')}</h2>
        <div className="flex flex-wrap gap-3">
          <Button disabled>{next.label}</Button>
          <Button disabled>{t('stage.lost')}</Button>
        </div>
      </Card>
    )
  }

  return (
    <Card>
      <h2 ref={title} id={winHash.slice(1)} tabIndex={-1} className="text-title">
        {t('lead.move')}
      </h2>
      {shown !== undefined && (
        <div className="flex flex-wrap items-center gap-3">
          <Notice>{shown.text}</Notice>
          {shown.quick && (
            <Button
              variant="secondary"
              busy={undo.isPending}
              onClick={() => {
                press(() => {
                  setProblem(undefined)
                  undo.mutate(shown.detail, {
                    onSuccess: () => title.current?.focus(),
                    onError: (error) => {
                      failed(undoFailure(error))
                    },
                  })
                })
              }}
            >
              {t('lead.quickUndo')}
            </Button>
          )}
        </div>
      )}
      {undo.data !== undefined && isLast(undo.data) && (
        <Notice>{t('lead.undone', { to: t(`stage.${undo.data.lead.stage}`) })}</Notice>
      )}
      {problem !== undefined && <Notice tone="error">{problem}</Notice>}
      {next === undefined && <p>{t('lead.final')}</p>}
      {next !== undefined && form === undefined && (
        <div className="flex flex-wrap gap-3">
          <Button
            busy={move.isPending}
            onClick={() => {
              press(() => {
                start()
                if (next.to === 'won') setForm({ preset: 'won' })
                else {
                  move.mutate(next.to, {
                    onSuccess: (after) => {
                      done(after, true)
                    },
                    onError: (error) => {
                      failed(stepFailure(error))
                    },
                  })
                }
              })
            }}
          >
            {move.isPending ? t('lead.moving') : next.label}
          </Button>
          <Button
            variant="secondary"
            disabled={move.isPending}
            onClick={() => {
              start()
              setForm({ preset: 'lost' })
            }}
          >
            {t('stage.lost')}
          </Button>
          {/* After an offer the two above are all there is. */}
          {lead.stage !== 'proposal' && (
            <Button
              variant="secondary"
              disabled={move.isPending}
              onClick={() => {
                start()
                setForm({ preset: undefined })
              }}
            >
              {t('lead.nextOther')}
            </Button>
          )}
        </div>
      )}
      {next !== undefined && form !== undefined && (
        <MoveForm
          // Another stage has other questions.
          key={lead.stage}
          api={api}
          detail={detail}
          preset={form.preset}
          onMoved={(after) => {
            done(after, false)
          }}
          onOutdated={(message) => {
            setForm(undefined)
            setProblem(message)
            title.current?.focus()
          }}
          onClose={() => {
            setForm(undefined)
            title.current?.focus()
          }}
        />
      )}
    </Card>
  )
}
