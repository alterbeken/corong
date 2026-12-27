// What the API of the pictures answers is about one month. A page can ask for any period, and
// says which one next to the numbers, so the answer has to be about the period that was asked.

interface Bucket {
  start: string
  end: string
  value: number | null
}

interface Part {
  from: string
  to: string
  buckets?: Bucket[]
}

interface Report {
  current: Part
  previous?: Part
}

const day = 86_400_000
const write = (time: number) => new Date(time).toISOString().slice(0, 10)

const sumOf = (values: number[]) => values.reduce((sum, one) => sum + one, 0)

// The same ups and downs over more or fewer days. Counts keep their total, because the
// figures above the chart have it too.
function stretchOver(buckets: Bucket[], from: string, length: number, counts: boolean): Bucket[] {
  const at = (index: number) => buckets[index % buckets.length]?.value ?? null
  const values = Array.from({ length }, (_, index) => at(index))
  const total = sumOf(buckets.map(({ value }) => value ?? 0))
  const drawn = sumOf(values.map((value) => value ?? 0))
  let before = 0
  return values.map((value, index) => {
    const start = write(Date.parse(from) + index * day)
    if (!counts || value === null || drawn === 0) return { start, end: start, value }
    const until = before + value
    const share = (upTo: number) => Math.round((upTo * total) / drawn)
    const scaled = share(until) - share(before)
    before = until
    return { start, end: start, value: scaled }
  })
}

// Months that are cut off by the period keep their dates, as in the API. A rate is about the
// middle of its days, everything else adds up.
function perMonth(days: Bucket[], counts: boolean): Bucket[] {
  return [...new Set(days.map(({ start }) => start.slice(0, 7)))].map((month) => {
    const within = days.filter(({ start }) => start.startsWith(month))
    const known = within.flatMap(({ value }) => (value === null ? [] : [value]))
    return {
      start: within[0]?.start ?? '',
      end: within.at(-1)?.end ?? '',
      value: known.length === 0 ? null : sumOf(known) / (counts ? 1 : known.length),
    }
  })
}

export function forPeriod(report: Report, asked: URLSearchParams): Report {
  const from = asked.get('from')
  const to = asked.get('to')
  if (from === null || to === null) return report
  const length = (Date.parse(to) - Date.parse(from)) / day + 1
  const metric = asked.get('metric') ?? 'leads'
  const counts = ['leads', 'revenue_idr'].includes(metric)
  const move = (part: Part, start: number): Part => {
    const moved = { ...part, from: write(start), to: write(start + (length - 1) * day) }
    // Only the trend asks for it. The buckets of the waiting times are no days.
    const granularity = asked.get('granularity')
    if (part.buckets === undefined || granularity === null) return moved
    const days = stretchOver(part.buckets, moved.from, length, counts)
    return { ...moved, buckets: granularity === 'month' ? perMonth(days, counts) : days }
  }
  const { current, previous } = report
  const begins = Date.parse(from)
  return {
    ...report,
    current: move(current, begins),
    // As many days, right before.
    ...(previous && { previous: move(previous, begins - length * day) }),
  }
}
