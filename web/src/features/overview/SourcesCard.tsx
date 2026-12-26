import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Card } from '../../components/Card'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { mostlyOpen } from '../insights/rules'
import { useSourceColor } from '../reference/sourceColors'
import { SourceName } from '../reference/SourceName'
import { reportSearch } from '../reports/filters'
import { NoLeads } from '../reports/NoLeads'
import { breakdownQuery, type BreakdownItem } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'

interface SourceBarsProps {
  items: BreakdownItem[]
  colorOf: (id: string) => string | undefined
}

// The best win rate first. Without a track behind the bars, because a full one would
// look like 100%. They repeat the percentages, so screen readers skip them.
export function SourceBars({ items, colorOf }: SourceBarsProps) {
  const rate = ({ win_rate: share }: BreakdownItem) => share ?? 0
  const sorted = [...items].sort((a, b) => rate(b) - rate(a) || b.leads - a.leads)
  const highest = Math.max(0, ...items.map(rate))
  return (
    <ul className="flex flex-col gap-3">
      {sorted.map((item) => {
        const color = item.id === null ? undefined : colorOf(item.id)
        return (
          <li
            key={item.id}
            className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-1 md:grid-cols-[12rem_1fr_3.5rem_13rem]"
          >
            <SourceName name={item.name ?? '\u2013'} color={color} />
            <span aria-hidden="true" className="block h-3.5 max-md:order-1 max-md:col-span-2">
              <span
                className="block h-full rounded-dalam"
                style={{
                  width: `${String(highest === 0 ? 0 : (rate(item) / highest) * 100)}%`,
                  backgroundColor: color,
                }}
              />
            </span>
            <strong className="tabular-nums max-md:text-right">{formatPercent(rate(item))}</strong>
            <span className="text-label text-redup max-md:order-2 max-md:col-span-2">
              {t('sources.leads', { count: formatNumber(item.leads) })}
              {mostlyOpen(item) && `, ${t('sources.mostlyOpen')}`}
            </span>
          </li>
        )
      })}
    </ul>
  )
}

export function SourcesCard({ api }: { api: Api }) {
  const titleId = useId()
  const { filters, params } = useReportFilters()
  // The same question as for the insights and on the page about it.
  const query = useQuery(breakdownQuery(api, filters, 'source'))
  const colorOf = useSourceColor(api)
  const { data } = query
  return (
    <Card aria-labelledby={titleId}>
      <h2 id={titleId} className="text-title">
        {t('sources.whichWin')}
      </h2>
      {data === undefined ? (
        <div
          className={`flex flex-col gap-4 ${query.errorUpdateCount === 0 ? 'min-h-40 max-md:min-h-64' : ''}`}
        >
          <QueryFallback query={query} loading={t('comparison.loadingSources')} />
        </div>
      ) : data.current.items.length === 0 ? (
        <NoLeads />
      ) : (
        <>
          <p className="max-w-prose text-label text-redup">{t('sources.whichWinAbout')}</p>
          <SourceBars items={data.current.items} colorOf={colorOf} />
          <div>
            <TextLink to={{ pathname: '/perbandingan', search: reportSearch(params.toString()) }}>
              {t('insights.openComparison')}
            </TextLink>
          </div>
        </>
      )}
    </Card>
  )
}
