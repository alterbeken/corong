// Calendar days as the API writes them: YYYY-MM-DD, without a timezone.

// The API has no leads before this day.
export const firstDay = '2000-01-01'

export function isDay(text: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text) || text < firstDay) return false
  const date = new Date(`${text}T00:00:00Z`)
  // 2026-02-31 would silently become 3 March.
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(text)
}
