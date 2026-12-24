import { useId, useState, type ReactNode } from 'react'

import { t } from '../lib/i18n'
import { Button } from './Button'
import { QueryFallback, type QueryState } from './QueryFallback'

interface ChartPanelProps<Report> {
  title: string
  // What the chart shows can be chosen here. Stays while a report is loading.
  controls?: ReactNode
  query: QueryState & { data: Report | undefined }
  loading: string
  // What to say instead of the chart, or undefined if there is something to draw.
  empty: (report: Report) => ReactNode
  chart: (report: Report) => ReactNode
  // The same numbers as a Table.
  table: (report: Report) => ReactNode
}

// Every chart goes in one of these. It has the states a chart can be in and the
// way to read it as a table.
export function ChartPanel<Report>({
  title,
  controls,
  query,
  loading,
  empty,
  chart,
  table,
}: ChartPanelProps<Report>) {
  const titleId = useId()
  const [asTable, setAsTable] = useState(false)
  const { data } = query

  let content
  let drawn = false
  if (data === undefined) {
    content = <QueryFallback query={query} loading={loading} />
  } else {
    const nothing = empty(data)
    drawn = nothing === undefined
    content = nothing ?? (asTable ? table(data) : chart(data))
  }

  return (
    <section aria-labelledby={titleId} className="flex min-w-0 flex-col gap-4">
      <h2 id={titleId} className="text-title font-semibold">
        {title}
      </h2>
      <div className="flex flex-wrap items-end justify-between gap-3">
        {controls}
        {/* Not removed while loading, so it keeps the focus. */}
        <Button
          variant="secondary"
          disabled={data !== undefined && !drawn}
          busy={data === undefined}
          onClick={() => {
            setAsTable(!asTable)
          }}
        >
          {t(asTable ? 'chart.asChart' : 'chart.asTable')}
        </Button>
      </div>
      {/* As high as a chart while one is coming, so the page does not jump. */}
      <div
        className={`flex flex-col items-start gap-3 *:w-full ${drawn || (data === undefined && query.errorUpdateCount === 0) ? 'min-h-72' : ''}`}
      >
        {content}
      </div>
    </section>
  )
}
