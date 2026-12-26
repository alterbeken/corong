import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { mostlyOpen } from '../insights/rules'
import type { ResponseTime } from '../reports/queries'

export type WaitBucket = ResponseTime['buckets'][number]

const minute = 60
const hour = 60 * minute

// A lead that waited exactly 4 hours is in the group that starts at 4 hours, so
// the first one is below its limit and the last one starts at it.
export function waitLabel({ from_seconds: from, to_seconds: to }: WaitBucket): string {
  const inMinutes = (to ?? from) <= hour
  const write = (seconds: number) => formatNumber(seconds / (inMinutes ? minute : hour))
  const unit = t(inMinutes ? 'speed.minutes' : 'speed.hours')
  if (to === null) return t('speed.from', { from: write(from), unit })
  if (from === 0) return t('speed.below', { to: write(to), unit })
  return t('speed.between', { from: write(from), to: write(to), unit })
}

export interface WaitGroup {
  key: string
  label: string
  leads: number
  // Of all leads in the report, also those nobody contacted.
  share: number | null
  won: number
  winRate: number | null
  contacted: boolean
  // Its win rate can still go up a lot.
  mostlyOpen: boolean
}

const shareOf = (part: number, whole: number) => (whole === 0 ? null : part / whole)

// The groups in order of time, and after them the leads that have no time.
export function waitGroups({ leads, not_contacted, buckets }: ResponseTime): WaitGroup[] {
  return [
    ...buckets.map((bucket) => ({
      key: String(bucket.from_seconds),
      label: waitLabel(bucket),
      leads: bucket.leads,
      share: shareOf(bucket.leads, leads),
      won: bucket.won,
      winRate: bucket.win_rate,
      contacted: true,
      mostlyOpen: mostlyOpen(bucket),
    })),
    {
      key: 'none',
      label: t('speed.notContacted'),
      leads: not_contacted,
      share: shareOf(not_contacted, leads),
      won: 0,
      winRate: null,
      contacted: false,
      mostlyOpen: false,
    },
  ]
}
