import { wallTimeIn } from './calendar'
import { t } from './i18n'

// What people in Indonesia call their timezones.
export const indonesianZones = () => [
  { value: 'Asia/Jakarta', label: t('settings.wib') },
  { value: 'Asia/Pontianak', label: t('settings.wibWest') },
  { value: 'Asia/Makassar', label: t('settings.wita') },
  { value: 'Asia/Jayapura', label: t('settings.wit') },
]

export const timezoneName = (zone: string) =>
  indonesianZones().find(({ value }) => value === zone)?.label ?? zone.replaceAll('_', ' ')

// For a time in a sentence, such as 09.10 WIB. Zones elsewhere keep their full name.
export const timezoneShort = (zone: string) => timezoneName(zone).replace(/ \(.*\)$/, '')

const dayMinutes = 24 * 60
const halfYearMs = 182 * dayMinutes * 60_000

// How many minutes the clocks of the second zone are ahead of the first.
function minutesAhead(from: string, to: string, now: Date): number {
  const clock = (zone: string) => Date.parse(`${wallTimeIn(zone, now)}Z`)
  return (clock(to) - clock(from)) / 60_000
}

const twoDigits = (value: number) => String(value).padStart(2, '0')
const clockOf = (minutes: number) =>
  `${twoDigits(Math.floor(minutes / 60))}.${twoDigits(minutes % 60)}`

export interface ClockShift {
  before: string
  after: string
  // The day it is there, seen from the first zone.
  day: 'same' | 'before' | 'after'
}

// What nine in the morning of one zone is called in another. Undefined if their clocks
// always agree, as in Jakarta and Pontianak.
export function clockShift(from: string, to: string, now = new Date()): ClockShift | undefined {
  // Two zones may only differ while one of them has summer time.
  const ahead =
    minutesAhead(from, to, now) || minutesAhead(from, to, new Date(now.getTime() + halfYearMs))
  if (ahead === 0) return undefined
  const minutes = 9 * 60 + ahead
  let day: ClockShift['day'] = 'same'
  if (minutes < 0) day = 'before'
  if (minutes >= dayMinutes) day = 'after'
  return { before: clockOf(9 * 60), after: clockOf((minutes + dayMinutes) % dayMinutes), day }
}
