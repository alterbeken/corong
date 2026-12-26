import { useSearchParams } from 'react-router'

import { focusTitle } from '../../app/focusTitle'
import { useMe } from '../../app/useMe'
import { TextLink } from '../../components/TextLink'
import { todayIn } from '../../lib/calendar'
import { t } from '../../lib/i18n'
import { datesOf, isNewQuarter, quarterOf } from '../../lib/quarters'
import { withPeriod } from '../reports/filters'
import { quarterName, type ShownPeriod } from './periodText'

// In the first days of a quarter the pages still show the one before. Without this the newest
// leads would be missing without a word.
export function NewQuarterLink({ period: { to } }: { period: ShownPeriod }) {
  const { timezone } = useMe().organization
  const [params] = useSearchParams()
  const today = todayIn(timezone)
  const quarter = quarterOf(today)
  const dates = datesOf(quarter)
  if (!isNewQuarter(today) || to === undefined || to >= dates.from) return null
  return (
    <TextLink
      replace
      to={{ search: withPeriod(params, dates).toString() }}
      onClick={() => {
        focusTitle()
      }}
    >
      {t('period.openNew', { quarter: quarterName(quarter) })}
    </TextLink>
  )
}
