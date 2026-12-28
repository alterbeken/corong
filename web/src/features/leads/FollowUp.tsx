import { useEffect, useRef, useState } from 'react'

import { useCanEdit, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { Notice } from '../../components/Notice'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { addDays, isDay, todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { formatDayWithWeekday, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { daysSince, lastFollowUpDay } from './followUpDays'
import type { Lead } from './queries'
import { nextStages } from './stages'
import { followUpFailure, quickDays, useFollowUp } from './steps'

function dayText(day: string | null, today: string): string {
  if (day === null) return t('followUp.none')
  const text = formatDayWithWeekday(day)
  if (day === today) return `${text}, ${t('contact.today')}`
  return day > today
    ? text
    : `${text}, ${t('contact.late', { days: formatNumber(daysSince(day, today)) })}`
}

// When to get in touch again. One day, on the calendar of the business.
export function FollowUp({ api, lead }: { api: Api; lead: Lead }) {
  const { organization, user } = useMe()
  const canEdit = useCanEdit()
  const isDemo = isDemoAccount(user.email)
  const [picking, setPicking] = useState(false)
  const [refused, setRefused] = useState<string>()
  const title = useRef<HTMLHeadingElement>(null)
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (picking) field.current?.focus()
  }, [picking])
  // Asked again on every click, because the page can be open since yesterday.
  const today = () => todayIn(organization.timezone)

  const save = useFollowUp(api, lead)
  const pick = (day: string | null) => {
    save.mutate(day, {
      onSuccess: () => {
        // The button or the field that had the focus is gone.
        if (picking || day === null) title.current?.focus()
        setPicking(false)
      },
    })
  }

  if (nextStages(lead.stage).length === 0) return null
  if (!canEdit && !isDemo && lead.follow_up_on === null) return null

  const off = isDemo || save.isPending
  return (
    <Card>
      <h2 ref={title} tabIndex={-1} className="text-title">
        {t('followUp.title')}
      </h2>
      <p role="status" className={lead.follow_up_on === null ? 'text-redup' : 'font-semibold'}>
        {dayText(lead.follow_up_on, today())}
      </p>
      {save.error !== null && <Notice tone="error">{followUpFailure(save.error)}</Notice>}
      {(canEdit || isDemo) && (
        <div className="flex flex-wrap gap-3">
          {quickDays.map(({ label, days }) => (
            <Button
              key={label}
              variant="secondary"
              disabled={isDemo}
              busy={save.isPending}
              onClick={() => {
                pick(addDays(today(), days))
              }}
            >
              {t(label)}
            </Button>
          ))}
          <Button
            variant="secondary"
            disabled={isDemo}
            busy={save.isPending}
            aria-expanded={picking}
            onClick={() => {
              setRefused(undefined)
              setPicking(!picking)
            }}
          >
            {t('followUp.pick')}
          </Button>
          {lead.follow_up_on !== null && (
            <Button
              variant="secondary"
              disabled={isDemo}
              busy={save.isPending}
              onClick={() => {
                pick(null)
              }}
            >
              {t('followUp.clear')}
            </Button>
          )}
        </div>
      )}
      {picking && (
        <form
          noValidate
          onSubmit={(event) => {
            event.preventDefault()
            if (off) return
            const day = field.current?.value ?? ''
            const [first, last] = [today(), lastFollowUpDay(today())]
            const isFine = isDay(day) && day >= first && day <= last
            setRefused(isFine ? undefined : t('followUp.outOfRange'))
            if (isFine) pick(day)
            else field.current?.focus()
          }}
          className="flex flex-wrap items-start gap-3"
        >
          <TextField
            ref={field}
            type="date"
            label={t('followUp.date')}
            min={today()}
            max={lastFollowUpDay(today())}
            defaultValue={lead.follow_up_on ?? ''}
            error={refused}
          />
          <div className="pt-6.75">
            <Button type="submit" busy={save.isPending}>
              {t(save.isPending ? 'action.saving' : 'action.save')}
            </Button>
          </div>
        </form>
      )}
    </Card>
  )
}
