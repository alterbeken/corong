import { perZone } from './calendar'

// Intl writes a hyphen for negatives. The real minus sign is as wide as the
// plus, so signed columns line up.
const withMinus = (text: string) => text.replace('-', '\u2212')

const numberFormat = new Intl.NumberFormat('id-ID')
const signedNumberFormat = new Intl.NumberFormat('id-ID', { signDisplay: 'exceptZero' })
const rupiahFormat = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
})
const compactRupiahFormat = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  notation: 'compact',
  // With one, 1.345.000 and 1.255.000 are both 1,3 jt.
  maximumFractionDigits: 2,
})
const percentFormat = new Intl.NumberFormat('id-ID', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const signedPercentFormat = new Intl.NumberFormat('id-ID', {
  style: 'percent',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})

export const formatNumber = (value: number) => withMinus(numberFormat.format(value))
export const formatSignedNumber = (value: number) => withMinus(signedNumberFormat.format(value))
export const formatRupiah = (value: number) => withMinus(rupiahFormat.format(value))
export const formatCompactRupiah = (value: number) => withMinus(compactRupiahFormat.format(value))
// Percent formatters take a ratio: 0.184 is 18,4%.
export const formatPercent = (ratio: number) => withMinus(percentFormat.format(ratio))
export const formatSignedPercent = (ratio: number) => withMinus(signedPercentFormat.format(ratio))

// How exact a duration is written: to the minute below two days, to the hour below a week,
// then to the day. Nobody needs the minutes of a wait of five days.
const stepOf = (minutes: number) => (minutes < 2 * 1440 ? 1 : minutes < 7 * 1440 ? 60 : 1440)

const inSteps = (minutes: number, round: (value: number) => number) => {
  const whole = round(minutes)
  const step = stepOf(whole)
  return round(whole / step) * step
}

// The one way durations are written, on every page: 1 jam 54 menit, 3 hari 4 jam.
function formatMinutes(minutes: number): string {
  const all = Math.abs(minutes)
  const parts: [number, string][] =
    all < 60
      ? [[all, 'menit']]
      : all < 2 * 1440
        ? [
            [Math.floor(all / 60), 'jam'],
            [all % 60, 'menit'],
          ]
        : [
            [Math.floor(all / 1440), 'hari'],
            [Math.floor((all % 1440) / 60), 'jam'],
          ]
  const text = parts
    .filter(([value], index) => index === 0 || value > 0)
    .map(([value, unit]) => `${formatNumber(value)} ${unit}`)
    .join(' ')
  return minutes < 0 ? `\u2212${text}` : text
}

// How long someone waited. Rounded down, so what is written has really passed.
export const formatDuration = (fromIso: string, toIso: string): string =>
  formatMinutes(
    inSteps(Math.max(0, (Date.parse(toIso) - Date.parse(fromIso)) / 60_000), Math.floor),
  )

export const formatWholeDays = (days: number): string => formatMinutes(days * 1440)

// A typical wait. Rounded to the nearest, because it is no single wait.
const shownWait = (seconds: number) => inSteps(seconds / 60, Math.round)
export const formatWait = (seconds: number): string => formatMinutes(shownWait(seconds))
// What a reader gets from two waits as they are written: 18 minutes after 17 is 1 minute
// more, also when it was 40 seconds.
export function formatWaitChange(current: number, previous: number): string {
  const change = shownWait(current) - shownWait(previous)
  return `${change > 0 ? '+' : ''}${formatMinutes(change)}`
}

// The way people write it here. The API has a number with its country code, or a masked one
// for viewers, which is written already.
export function formatPhone(phone: string): string {
  if (!/^\d+$/.test(phone)) return phone
  if (!phone.startsWith('62')) return `+${phone}`
  const local = `0${phone.slice(2)}`
  return local.startsWith('08') ? local.replace(/^(\d{4})(\d{4})(?=\d)/, '$1-$2-') : local
}

// Takes the organization's timezone, so everyone in it reads the same date.
const dayAndTime = perZone('id-ID', { dateStyle: 'medium', timeStyle: 'short' })
const timeOnly = perZone('id-ID', { timeStyle: 'short' })
const dayOnly = perZone('id-ID', { dateStyle: 'medium' })

export const formatDateTime = (isoTime: string, timeZone: string) =>
  dayAndTime(timeZone).format(new Date(isoTime))

export const formatClock = (isoTime: string, timeZone: string) =>
  timeOnly(timeZone).format(new Date(isoTime))

export const formatDate = (isoTime: string, timeZone: string) =>
  dayOnly(timeZone).format(new Date(isoTime))

const axisPercent = new Intl.NumberFormat('id-ID', { style: 'percent', maximumFractionDigits: 3 })
const readablePercent = new Intl.NumberFormat('en-US', {
  style: 'percent',
  maximumFractionDigits: 1,
  useGrouping: false,
})
const signedPoints = new Intl.NumberFormat('id-ID', {
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
  signDisplay: 'exceptZero',
})

// 0.0875 is 8.8, the number formatPercent writes. Taken from Intl, because
// rounding 0.0875 * 1000 here can come out one lower.
export const percentShown = (ratio: number) => parseFloat(readablePercent.format(ratio))
// Always with a decimal, for numbers that are compared with each other.
export const formatAverage = (value: number) =>
  value.toLocaleString('id-ID', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
// For axes: 20% reads better than 20,0%, and a line at 0,25% must not say 0,3%.
export const formatShortPercent = (ratio: number) => withMinus(axisPercent.format(ratio))
// The difference between two percentages: from 16,2% to 18,4% is +2,2 poin.
export const formatPoints = (ratio: number) => `${withMinus(signedPoints.format(ratio * 100))} poin`

// Calendar days have no timezone, so they are read and written in UTC.
const calendar = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'UTC' })
const fullDay = calendar({ dateStyle: 'medium' })
const shortDay = calendar({ day: 'numeric', month: 'short' })
const monthOnly = calendar({ month: 'short', year: 'numeric' })

const weekdayAndDay = calendar({
  weekday: 'short',
  day: 'numeric',
  month: 'short',
  year: 'numeric',
})

// For a day to come: Sel, 29 Des 2026.
export const formatDayWithWeekday = (day: string) => weekdayAndDay.format(new Date(day))
export const formatDay = (day: string) => fullDay.format(new Date(day))
export const formatShortDay = (day: string) => shortDay.format(new Date(day))
export const formatShortDays = (from: string, to: string) =>
  shortDay.formatRange(new Date(from), new Date(to))
export const formatMonth = (day: string) => monthOnly.format(new Date(day))

// The API counts weekdays from Monday, 1. The first of January 2024 was one.
const weekdayNames = { long: calendar({ weekday: 'long' }), short: calendar({ weekday: 'short' }) }
export const formatWeekday = (weekday: number, length: 'long' | 'short') =>
  weekdayNames[length].format(Date.UTC(2024, 0, weekday))
export const formatHour = (hour: number) => `${String(hour).padStart(2, '0')}.00`

const list = new Intl.ListFormat('id-ID')
export const formatList = (items: string[]) => list.format(items)

export const formatDays = (from: string, to: string) =>
  fullDay.formatRange(new Date(from), new Date(to))
