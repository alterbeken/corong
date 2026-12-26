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
  maximumFractionDigits: 1,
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

const durationFormats = (['minute', 'hour', 'day'] as const).map(
  (unit) =>
    new Intl.NumberFormat('id-ID', {
      style: 'unit',
      unit,
      unitDisplay: 'long',
      maximumFractionDigits: 0,
    }),
)

// How long someone waited: minutes up to an hour, hours up to two days, then
// days. Rounded down, so a shown hour has really passed.
export function formatDuration(fromIso: string, toIso: string): string {
  const minutes = Math.max(0, (Date.parse(toIso) - Date.parse(fromIso)) / 60_000)
  const [value, format] =
    minutes < 60
      ? [minutes, durationFormats[0]]
      : minutes < 2 * 24 * 60
        ? [minutes / 60, durationFormats[1]]
        : [minutes / 60 / 24, durationFormats[2]]
  return format?.format(Math.floor(value)) ?? ''
}

// Takes the organization's timezone, so everyone in it reads the same date.
export const formatDateTime = (isoTime: string, timeZone: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeStyle: 'short', timeZone }).format(
    new Date(isoTime),
  )

export const formatDate = (isoTime: string, timeZone: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone }).format(new Date(isoTime))

const oneDecimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 1 })
const axisDecimal = new Intl.NumberFormat('id-ID', { maximumFractionDigits: 3 })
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
export const formatDecimal = (value: number) => withMinus(oneDecimal.format(value))
// For axes: 20% reads better than 20,0%, and a line at 0,25 must not say 0,3.
export const formatAxisDecimal = (value: number) => withMinus(axisDecimal.format(value))
export const formatShortPercent = (ratio: number) => withMinus(axisPercent.format(ratio))
// The difference between two percentages: from 16,2% to 18,4% is +2,2 poin.
export const formatPoints = (ratio: number) => `${withMinus(signedPoints.format(ratio * 100))} poin`

// A typical wait as one short figure. Unlike formatDuration it is rounded, and
// changes unit late, because 95 minutes and 1 hour are far apart.
export function formatWait(seconds: number): string {
  const minutes = Math.round(seconds / 60)
  if (Math.abs(minutes) < 120) return `${formatNumber(minutes)} menit`
  const hours = seconds / 3600
  if (Math.abs(hours) < 48) return `${formatDecimal(hours)} jam`
  return `${formatDecimal(hours / 24)} hari`
}

// Calendar days have no timezone, so they are read and written in UTC.
const calendar = (options: Intl.DateTimeFormatOptions) =>
  new Intl.DateTimeFormat('id-ID', { ...options, timeZone: 'UTC' })
const fullDay = calendar({ dateStyle: 'medium' })
const shortDay = calendar({ day: 'numeric', month: 'short' })
const monthOnly = calendar({ month: 'short', year: 'numeric' })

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
