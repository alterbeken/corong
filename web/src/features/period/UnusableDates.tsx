import { t } from '../../lib/i18n'
import { usualQuarter } from '../../lib/quarters'
import type { Unusable } from '../reports/filters'
import { quarterName } from './periodText'

const texts = {
  noStart: 'period.unusableNoStart',
  tooLong: 'period.unusableTooLong',
  other: 'period.unusable',
} as const

// The dates of the address are not the ones on the page.
export function UnusableDates({ reason, today }: { reason: Unusable; today: string }) {
  return (
    <p className="w-fit max-w-prose rounded-unsur bg-catatan px-4 py-2.5">
      {t(texts[reason], { quarter: quarterName(usualQuarter(today)) })}
    </p>
  )
}
