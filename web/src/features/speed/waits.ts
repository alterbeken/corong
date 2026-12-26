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
  won: number
  winRate: number | null
  // Its win rate can still go up a lot.
  mostlyOpen: boolean
}

// In order of time. Leads nobody contacted are in none of them.
export const waitGroups = ({ buckets }: ResponseTime): WaitGroup[] =>
  buckets.map((bucket) => ({
    key: String(bucket.from_seconds),
    label: waitLabel(bucket),
    leads: bucket.leads,
    won: bucket.won,
    winRate: bucket.win_rate,
    mostlyOpen: mostlyOpen(bucket),
  }))
