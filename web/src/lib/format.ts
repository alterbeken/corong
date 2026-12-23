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
