import { todayIn } from '../../lib/calendar'
import { formatDay, formatDuration, formatShortDay } from '../../lib/format'
import { t } from '../../lib/i18n'
import type { Lead } from './queries'

type Times = Pick<Lead, 'stage' | 'created_at' | 'closed_at'>

const minute = 60_000

// How long ago, in words that are true for every stage. Only a new lead is waiting for sure.
// The list does not know when the others reached their stage, so it says when they came in.
export function waiting({ stage, created_at, closed_at }: Times, now: Date, timeZone: string) {
  if (stage === 'won' || stage === 'lost') {
    if (closed_at === null) return t('leads.closed')
    const day = todayIn(timeZone, new Date(closed_at))
    const isThisYear = day.slice(0, 4) === todayIn(timeZone, now).slice(0, 4)
    return t('leads.closedOn', { day: isThisYear ? formatShortDay(day) : formatDay(day) })
  }
  // Also when the clock of this device is behind the one of the server.
  if (now.getTime() - Date.parse(created_at) < minute) return t('leads.justNow')
  const duration = formatDuration(created_at, now.toISOString())
  return t(stage === 'new' ? 'leads.waitingFor' : 'leads.cameIn', { duration })
}
