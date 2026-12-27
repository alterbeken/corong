import { todayIn } from '../../lib/calendar'
import { formatDay, formatDuration, formatShortDay, formatWholeDays } from '../../lib/format'
import { t } from '../../lib/i18n'
import { daysSince } from './followUpDays'
import type { Lead } from './queries'

type Times = Pick<Lead, 'stage' | 'created_at' | 'stage_since'>

const minute = 60_000

// The year only if it is another one. Both are those of the organization.
function dayOf(time: string, now: Date, timeZone: string) {
  const day = todayIn(timeZone, new Date(time))
  const isThisYear = day.slice(0, 4) === todayIn(timeZone, now).slice(0, 4)
  return isThisYear ? formatShortDay(day) : formatDay(day)
}

// Since when a lead is in its stage. Only a new one is waiting for an answer for sure.
export function waiting({ stage, stage_since: since }: Times, now: Date, timeZone: string) {
  if (stage === 'won' || stage === 'lost') {
    return t('leads.closedOn', { day: dayOf(since, now, timeZone) })
  }
  const isNew = stage === 'new'
  // Also when the clock of this device is behind the one of the server.
  if (now.getTime() - Date.parse(since) < minute) {
    return t(isNew ? 'leads.justArrived' : 'leads.justNow')
  }
  // From a week on in whole days, as whom to contact counts them.
  const days = daysSince(todayIn(timeZone, new Date(since)), todayIn(timeZone, now))
  const duration = days < 7 ? formatDuration(since, now.toISOString()) : formatWholeDays(days)
  return t(isNew ? 'leads.waitingFor' : 'leads.since', { duration })
}

// The list can be in the order the leads came in, and past new that is another time.
export const cameIn = (
  { stage, created_at }: Times,
  now: Date,
  timeZone: string,
): string | undefined =>
  stage === 'new' ? undefined : t('leads.cameIn', { day: dayOf(created_at, now, timeZone) })
