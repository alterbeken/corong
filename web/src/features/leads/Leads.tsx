import { useInfiniteQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { Link, useSearchParams } from 'react-router'

import { useCanEdit, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { ButtonLink } from '../../components/ButtonLink'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { Table, type Column } from '../../components/Table'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { failureMessage } from '../../lib/api/failureMessage'
import { formatDateTime, formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { useSourceColor } from '../reference/sourceColors'
import { SourceName } from '../reference/SourceName'
import { ExportLeads } from './ExportLeads'
import { readFilters } from './filters'
import { firstContact } from './firstContact'
import { LeadFilterBar } from './LeadFilterBar'
import { leadsQuery, type Lead } from './queries'

const missing = (text: string) => <span className="text-redup">{text}</span>

// Breaks between date and time only, so it takes two lines at most.
function CreatedAt({ time }: { time: string }) {
  const [date, clock] = time.split(', ')
  return (
    <span className="tabular-nums">
      <span className="whitespace-nowrap">{date},</span>{' '}
      <span className="whitespace-nowrap">{clock}</span>
    </span>
  )
}

const columns = (timeZone: string, colorOf: (id: string) => string | undefined): Column<Lead>[] => [
  {
    header: t('leads.name'),
    cell: (lead) => (
      <Link
        to={`/prospek/${lead.id}`}
        // The limit lets a very long word break without breaking normal names.
        className="inline-flex items-center rounded-titik font-semibold text-aksen underline underline-offset-2 hover:decoration-2 max-md:min-h-11 sm:max-w-40 lg:max-w-60"
      >
        <span className="min-w-0 max-sm:wrap-anywhere sm:wrap-break-word">{lead.contact_name}</span>
      </Link>
    ),
  },
  {
    header: t('leads.created'),
    cell: (lead) => <CreatedAt time={formatDateTime(lead.created_at, timeZone)} />,
  },
  {
    header: t('leads.source'),
    cell: ({ source }) => (
      <span className="sm:block sm:min-w-26">
        <SourceName name={source.name} color={colorOf(source.id)} />
      </span>
    ),
  },
  {
    header: t('leads.partner'),
    cell: ({ partner }) => partner?.name ?? missing(t('leads.noPartner')),
  },
  { header: t('leads.stage'), cell: ({ stage }) => t(`stage.${stage}`) },
  {
    header: t('leads.firstContact'),
    cell: (lead) =>
      lead.first_contacted_at === null ? missing(firstContact(lead)) : firstContact(lead),
  },
  {
    header: t('leads.value'),
    numeric: true,
    cell: (lead) =>
      lead.value_idr === null ? missing(t('leads.unknown')) : formatNumber(lead.value_idr),
  },
]

export function Leads({ api }: { api: Api }) {
  usePageTitle(t('leads.title'))
  const { organization } = useMe()
  const colorOf = useSourceColor(api)
  const canEdit = useCanEdit()
  const [params] = useSearchParams()
  const filters = readFilters(params)
  const query = useInfiniteQuery(leadsQuery(api, filters))
  const leads = query.data?.pages.flatMap((page) => page.items)
  const filtered = Object.keys(filters).length > 0
  const count = useRef<HTMLParagraphElement>(null)

  const showMore = async () => {
    const { hasNextPage, isError } = await query.fetchNextPage()
    // The button is gone after the last page.
    if (!hasNextPage && !isError) count.current?.focus()
  }

  let summary = ''
  if (leads?.length === 0) summary = t(filtered ? 'leads.noMatch' : 'leads.empty')
  else if (leads !== undefined) {
    summary = t(query.hasNextPage ? 'leads.shown' : 'leads.shownAll', {
      count: formatNumber(leads.length),
    })
  }

  let content
  if (leads === undefined) {
    content = <QueryFallback query={query} loading={t('leads.loading')} />
  } else if (leads.length === 0) {
    content = filtered ? (
      <EmptyState title={t('leads.noMatch')}>
        <p>{t('leads.noMatchAdvice')}</p>
      </EmptyState>
    ) : (
      <EmptyState title={t('leads.empty')}>
        <p>{t(canEdit ? 'leads.emptyAdvice' : 'leads.emptyViewer')}</p>
        {canEdit && <TextLink to="/impor">{t('import.title')}</TextLink>}
      </EmptyState>
    )
  } else {
    content = (
      <>
        <Table
          caption={t('leads.caption')}
          columns={columns(organization.timezone, colorOf)}
          rows={leads}
          rowKey={(lead) => lead.id}
        />
        <div className="flex flex-col items-start gap-3">
          <p ref={count} tabIndex={-1}>
            {summary}
          </p>
          {query.isFetchNextPageError && (
            <Notice tone="error">{failureMessage(query.error)}</Notice>
          )}
          {query.hasNextPage && (
            <Button
              variant="secondary"
              busy={query.isFetchingNextPage}
              onClick={() => void showMore()}
            >
              {t(query.isFetchingNextPage ? 'leads.loadingMore' : 'leads.more')}
            </Button>
          )}
        </div>
      </>
    )
  }

  return (
    <>
      <PageHeader
        title={t('leads.title')}
        action={canEdit && <ButtonLink to="/prospek/baru">{t('leads.add')}</ButtonLink>}
      />
      <LeadFilterBar api={api} />
      <Card as="div">
        {leads?.length !== 0 && (
          <ExportLeads
            key={JSON.stringify(filters)}
            api={api}
            filters={filters}
            ready={leads !== undefined || query.isError}
          />
        )}
        {/* Stays on the page, so screen readers notice when the text changes. */}
        <p role="status" className="sr-only">
          {summary}
        </p>
        {content}
      </Card>
    </>
  )
}
