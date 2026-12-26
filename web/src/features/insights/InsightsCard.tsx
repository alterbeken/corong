import { useQuery } from '@tanstack/react-query'
import { useId } from 'react'

import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { QueryFallback, type QueryState } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { formatNumber, formatPercent } from '../../lib/format'
import { t } from '../../lib/i18n'
import { reportSearch } from '../reports/filters'
import { breakdownQuery, responseTimeQuery } from '../reports/queries'
import { useReportFilters } from '../reports/useReportFilters'
import { fewestLeads, insightsFrom, openOf, winRate, type Group, type Insight } from './rules'

const texts = {
  source: { sentence: 'insights.source', path: '/perbandingan', link: 'insights.openComparison' },
  partner: { sentence: 'insights.partner', path: '/perbandingan', link: 'insights.openComparison' },
  wait: { sentence: 'insights.wait', path: '/kecepatan', link: 'insights.openSpeed' },
} as const

const counts = (group: Group) => {
  const open = openOf(group)
  const won = t('kpi.of', { part: formatNumber(group.won), whole: formatNumber(group.leads) })
  return open === 0 ? won : `${won} (${t('funnel.openCount', { count: formatNumber(open) })})`
}

const tones = { source: 'note', partner: 'note', wait: 'info' } as const

function InsightCard({ insight, search }: { insight: Insight; search: string }) {
  const { about, name = '', group, rest } = insight
  const { sentence, path, link } = texts[about]
  const more = winRate(group) > winRate(rest)
  return (
    <li className="grid">
      <Card as="div" tone={tones[about]}>
        <div className="flex grow flex-col gap-1">
          <h3 className="font-bold">{t(`${sentence}.${more ? 'more' : 'less'}`, { name })}</h3>
          <p>
            {t(sentence, {
              name,
              rate: formatPercent(winRate(group)),
              rest: formatPercent(winRate(rest)),
            })}
          </p>
          <p className="text-label text-redup">
            {t('insights.counts', { group: counts(group), rest: counts(rest) })}
          </p>
        </div>
        <div>
          <TextLink to={{ pathname: path, search }}>{t(link)}</TextLink>
        </div>
      </Card>
    </li>
  )
}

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

  const loading = asked.some(({ data }) => data === undefined)
  let content
  if (waits.data === undefined || loading) {
    content = (
      <Card as="div">
        <div
          className={`flex flex-col gap-4 ${state.errorUpdateCount === 0 ? 'min-h-32 max-sm:min-h-60' : ''}`}
        >
          <QueryFallback query={state} loading={t('insights.loading')} />
        </div>
      </Card>
    )
  } else if (waits.data.current.leads === 0) {
    // What to do about it is said next to the funnel.
    content = (
      <Card as="div">
        <p>{t('insights.none')}</p>
      </Card>
    )
  } else {
    const insights = insightsFrom({
      sources: bySource ? sources.data?.current.items : undefined,
      partners: byPartner ? partners.data?.current.items : undefined,
      responseTime: waits.data.current,
    })
    content =
      insights.length === 0 ? (
        <Card as="div">
          <EmptyState title={t('insights.empty')}>
            <p>{t('insights.emptyAdvice', { count: fewestLeads })}</p>
          </EmptyState>
        </Card>
      ) : (
        <>
          <ul className="grid gap-3 md:grid-cols-[repeat(auto-fit,minmax(17rem,1fr))] md:gap-4.5">
            {insights.map((insight) => (
              <InsightCard
                key={insight.about}
                insight={insight}
                search={reportSearch(params.toString())}
              />
            ))}
          </ul>
          <p className="max-w-prose text-label text-redup">{t('insights.note')}</p>
        </>
      )
  }

  return (
    <section aria-labelledby={titleId} className="flex flex-col gap-3">
      <h2 id={titleId} className="text-title">
        {t('insights.title')}
      </h2>
      {content}
    </section>
  )
}
