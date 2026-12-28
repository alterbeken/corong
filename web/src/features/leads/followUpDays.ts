import { daysFromTo } from '../../lib/calendar'

// Calendar days, so a day that was yesterday is 1, whatever the hour.
export const daysSince = (day: string, today: string) => daysFromTo(day, today) - 1

// How old a lead may be to be in the list of whom to contact, the same as in the API.
export const contactDays = 30

// The last day somebody can pick, a year from today.
export function lastFollowUpDay(today: string): string {
  const day = new Date(`${today}T00:00:00Z`)
  day.setUTCFullYear(day.getUTCFullYear() + 1)
  return day.toISOString().slice(0, 10)
}
