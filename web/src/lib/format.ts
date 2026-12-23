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

// Takes the organization's timezone, so everyone in it reads the same date.
export const formatDate = (isoTime: string, timeZone: string) =>
  new Intl.DateTimeFormat('id-ID', { dateStyle: 'medium', timeZone }).format(new Date(isoTime))
