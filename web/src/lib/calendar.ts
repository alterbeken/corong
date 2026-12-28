// Calendar days as the API writes them: YYYY-MM-DD, without a timezone.

// The API has no leads before this day.
export const firstDay = '2000-01-01'

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text < firstDay) return false
  const date = new Date(`${text}T00:00:00Z`)
  // 2026-02-31 would silently become 3 March.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}

const dayMs = 24 * 60 * 60 * 1000

export const addDays = (day: string, days: number): string =>
  new Date(Date.parse(`${day}T00:00:00Z`) + days * dayMs).toISOString().slice(0, 10)

// Both days count, so from a day to itself is 1.
export const daysFromTo = (from: string, to: string): number =>
  Math.round((Date.parse(to) - Date.parse(from)) / dayMs) + 1

// Making one takes far longer than using it, and a list needs a few for every row.
export function perZone(locale: string, options: Intl.DateTimeFormatOptions) {
  const made = new Map<string, Intl.DateTimeFormat>()
  return (timeZone: string) => {
    const format = made.get(timeZone) ?? new Intl.DateTimeFormat(locale, { ...options, timeZone })
    made.set(timeZone, format)
    return format
  }
}

const hour = perZone('en-US', { hour: '2-digit', hourCycle: 'h23' })
const clock = perZone('en-US', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' })
const calendarDay = perZone('en-US', { year: 'numeric', month: '2-digit', day: '2-digit' })

export const hourIn = (timeZone: string, now = new Date()): number =>
  Number(hour(timeZone).format(now))

// What a clock in this timezone shows, the way an input for date and time writes it.
export function wallTimeIn(timeZone: string, now = new Date()): string {
  return `${todayIn(timeZone, now)}T${clock(timeZone).format(now)}`
}

export function todayIn(timeZone: string, now = new Date()): string {
  const parts = calendarDay(timeZone).formatToParts(now)
  const part = (type: string) => parts.find((one) => one.type === type)?.value ?? ''
  return `${part('year')}-${part('month')}-${part('day')}`
}
