import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Card } from '../../components/Card'
import { QueryFallback, type QueryState } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { t } from '../../lib/i18n'
import { reportSearch } from '../reports/filters'
import { breakdownQuery, responseTimeQuery } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { insightsFrom, winRate, type Insight } from './rules'

// Where the numbers behind it are.
const paths = { source: '/asal-prospek', partner: '/asal-prospek', wait: '/respons' } as const

const headline = ({ about, name = '', group, rest }: Insight) =>
  t(`insights.${about}.${winRate(group) > winRate(rest) ? 'more' : 'less'}`, { name })

// Several reports that count as one: it has failed when one of them has, and trying
// again asks for what is missing.
function together(queries: (QueryState & { data: unknown })[]): QueryState {
  const missing = queries.filter(({ data }) => data === undefined)
  return {
    error: missing.find(({ error }) => error !== null)?.error ?? null,
    errorUpdateCount: Math.max(0, ...missing.map((query) => query.errorUpdateCount)),
    isFetching: missing.some(({ isFetching }) => isFetching),
    refetch: () => {
      for (const query of missing) void query.refetch()
    },
  }
}

// What is worth a look, as links to the pages with the numbers. Not there at all while
// nothing stands out, which is also what it looks like while that is not known yet.
export function InsightsCard({ api }: { api: Api }) {
  const titleId = useId()
  const { filters, params } = useReportFilters()
  const { source_id, partner_id, ...period } = filters
  const bySource = source_id === undefined
  const byPartner = partner_id === undefined
  // The same questions as on the pages about them, so those open without waiting.
  const sources = useQuery({
    ...breakdownQuery(api, { ...period, partner_id }, 'source'),
    enabled: bySource,
  })
  const partners = useQuery({
    ...breakdownQuery(api, { ...period, source_id }, 'partner'),
    enabled: byPartner,
  })
  const waits = useQuery(responseTimeQuery(api, filters))
  const asked = [...(bySource ? [sources] : []), ...(byPartner ? [partners] : []), waits]
  const state = together(asked)

  let content
  let failed = false
  if (waits.data === undefined || asked.some(({ data }) => data === undefined)) {
    if (state.errorUpdateCount === 0) return null
    failed = true
    content = <QueryFallback query={state} loading={t('insights.loading')} />
  } else {
    const insights = insightsFrom({
      sources: bySource ? sources.data?.current.items : undefined,
      partners: byPartner ? partners.data?.current.items : undefined,
      responseTime: waits.data.current,
    })
    if (insights.length === 0) return null
    content = (
      <ul className="flex flex-col gap-2">
        {insights.map((insight) => (
          <li key={insight.about}>
            <TextLink
              to={{ pathname: paths[insight.about], search: reportSearch(params.toString()) }}
            >
              {headline(insight)}
            </TextLink>
          </li>
        ))}
      </ul>
    )
  }

  return (
    <Card aria-labelledby={titleId} tone={failed ? 'plain' : 'note'}>
      <h2 id={titleId} className="text-title">
        {t('insights.title')}
      </h2>
      {content}
    </Card>
  )
}
