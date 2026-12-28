import { useId, useState, type ReactNode } from 'react'

import { t } from '../lib/i18n'
import { Button } from './Button'
import { Card } from './Card'
import { QueryFallback, type QueryState } from './QueryFallback'

interface ChartPanelProps<Report> {
  title: string
  // Above the chart and the table, such as a choice of what they show. Stays while a report
  // is loading.
  controls?: ReactNode
  // Needs more room than a line chart, with a list below it.
  tall?: boolean
  query: QueryState & { data: Report | undefined }
  loading: string
  // What to say instead of the chart, or undefined if there is something to draw.
  empty: (report: Report) => ReactNode
  chart: (report: Report) => ReactNode
  // The same numbers as a Table.
  table: (report: Report) => ReactNode
  // Below both of them, such as a list that goes with the numbers.
  footer?: (report: Report) => ReactNode
}

// Every chart goes in one of these. It has the states a chart can be in and the
// way to read it as a table.
export function ChartPanel<Report>({
  title,
  controls,
  tall = false,
  query,
  loading,
  empty,
  chart,
  table,
  footer,
}: ChartPanelProps<Report>) {
  const titleId = useId()
  const [asTable, setAsTable] = useState(false)
  const { data } = query

  const isComing = data === undefined && query.errorUpdateCount === 0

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
    <Card aria-labelledby={titleId}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 id={titleId} className="text-title">
          {title}
        </h2>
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
      {controls}
      {/* As high as a chart while one is coming, so the page does not jump. */}
      <div
        className={`flex flex-col items-start gap-3 *:w-full ${isComing ? (tall ? 'min-h-180' : 'min-h-64') : ''}`}
      >
        {content}
      </div>
      {data !== undefined && drawn && footer?.(data)}
    </Card>
  )
}
