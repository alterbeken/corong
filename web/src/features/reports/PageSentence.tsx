import { formatDay } from '../../lib/format'
import { t } from '../../lib/i18n'
import { isYoung, type Period } from './filters'
import { isTooEarly, type Compared } from './notes'

// The one sentence a page has room for, below its period.
export function PageSentence({ children }: { children: string }) {
  return <p className="max-w-prose text-sekunder">{children}</p>
}

interface EarlySentenceProps {
  period: Period
  today: string
  compared: Compared
  // Those numbers can still arrive.
  waiting: boolean
}

// Says for the whole page why nothing has a change, or only the win rate and the revenue have
// none. The figures, the chart and the tables only leave it out.
export function EarlySentence({ period, today, compared, waiting }: EarlySentenceProps) {
  const { now, since } = compared
  if (since !== undefined && now !== undefined && now.leads > 0) {
    return <PageSentence>{t('report.begun', { day: formatDay(since) })}</PageSentence>
  }
  if (isTooEarly(period, today, compared)) return <PageSentence>{t('report.early')}</PageSentence>
  // Nearly always it is about to come, so the figures do not have to move for it.
  if (waiting && isYoung(period, today)) {
    return <div className="min-h-12 max-sm:min-h-18" />
  }
  return null
}
