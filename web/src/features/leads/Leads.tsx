import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { Link, useSearchParams } from 'react-router'

import { focusTitle } from '../../app/focusTitle'
import { useCanEdit, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { ButtonLink } from '../../components/ButtonLink'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { Table, type Column } from '../../components/Table'
import { segmentClass, segmentsClass } from '../../components/segmentClass'
import { SelectField } from '../../components/SelectField'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { failureMessage } from '../../lib/api/failureMessage'
import { todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { formatNumber, formatRupiah } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { useSourceColor } from '../reference/sourceColors'
import { SourceName } from '../reference/SourceName'
import { Deleted } from './Deleted'
import { ExportLeads } from './ExportLeads'
import {
  isFiltered,
  isOnlyImport,
  isToContact,
  readFilters,
  viewPath,
  withAllTime,
} from './filters'
import { LeadFilterBar } from './LeadFilterBar'
import { ordersFor, readOrder, withOrder, type LeadOrder } from './order'
import { leadsQuery, oldestLeadQuery, type Lead } from './queries'
import { useSteadyList } from './steps'
import { ToContact } from './ToContact'
import { useListParams, type ChangeParams } from './useListParams'
import { cameIn, waiting } from './waiting'
import { whatsappUrl } from './whatsapp'
import { DemoNote, WhatsappLink } from './WhatsappLink'

const orderNames = { '-created_at': 'leads.orderNewest', waiting: 'leads.orderWaiting' } as const
const captions = { '-created_at': 'leads.captionNewest', waiting: 'leads.captionWaiting' } as const

const missing = (text: string) => <span className="text-redup">{text}</span>

interface Shown {
  now: Date
  timeZone: string
  colorOf: (id: string) => string | undefined
  // Whether any lead has a button for a chat. Without one the column would be empty.
  chats: boolean
}

const columns = ({ now, timeZone, colorOf, chats }: Shown): Column<Lead>[] => [
  {
    header: t('leads.name'),
    cell: (lead) => (
      <Link
        to={`/prospek/${lead.id}`}
        // The limit lets a very long word break without breaking normal names.
        className="inline-flex items-center rounded-titik font-semibold text-aksen underline underline-offset-2 hover:decoration-2 max-md:min-h-11 md:max-w-40 lg:max-w-60"
      >
        <span className="min-w-0 max-md:wrap-anywhere md:wrap-break-word">{lead.contact_name}</span>
      </Link>
    ),
  },
  {
    header: t('leads.stage'),
    short: true,
    cell: ({ stage, value_idr: value }) => (
      <>
        {t(`stage.${stage}`)}
        {/* The reports send people here to find the won leads without a value. */}
        {stage === 'won' && (
          <span className="block text-label text-redup md:hidden">
            {value === null ? t('leads.noValue') : formatRupiah(value)}
          </span>
        )}
      </>
    ),
  },
  {
    header: t('leads.waiting'),
    short: true,
    cell: (lead) => (
      <div className="text-sekunder xl:whitespace-nowrap">
        {waiting(lead, now, timeZone)}
        {/* A short card has no room for it, and the detail has it too. */}
        <span className="block text-label text-redup empty:hidden max-md:hidden">
          {cameIn(lead, now, timeZone)}
        </span>
      </div>
    ),
  },
  {
    header: t('leads.source'),
    cell: ({ source }) => (
      <span className="md:block md:min-w-28">
        <SourceName name={source.name} color={colorOf(source.id)} />
      </span>
    ),
  },
  {
    header: t('leads.partner'),
    spare: true,
    cell: ({ partner }) => partner?.name ?? missing(t('leads.noPartner')),
  },
  {
    header: t('leads.value'),
    numeric: true,
    cell: (lead) =>
      lead.value_idr === null ? missing(t('leads.unknown')) : formatNumber(lead.value_idr),
  },
  ...(chats
    ? [
        {
          header: t('leads.whatsapp'),
          action: true,
          cell: (lead: Lead) => <WhatsappLink lead={lead} />,
        },
      ]
    : []),
]

// The search may be for somebody who came in long ago.
function AllTimeLink() {
  const [params] = useSearchParams()
  return (
    <TextLink
      replace
      to={{ search: withAllTime(params).toString() }}
      onClick={() => {
        focusTitle()
      }}
    >
      {t('leads.openAll')}
    </TextLink>
  )
}

interface AllLeadsProps {
  api: Api
  params: URLSearchParams
  change: ChangeParams
}

function AllLeads({ api, params, change }: AllLeadsProps) {
  const me = useMe()
  const { organization } = me
  const colorOf = useSourceColor(api)
  const canEdit = useCanEdit()
  const today = todayIn(organization.timezone)
  const filters = readFilters(params, today)
  const orders = ordersFor(filters.stage)
  const order = readOrder(params, filters)
  const query = useInfiniteQuery(leadsQuery(api, filters, order))
  const leads = query.data?.pages.flatMap((page) => page.items)
  const allTime = filters.from === undefined && filters.to === undefined
  // Without a lead now or ever there is something else to do than to change the filters.
  const oldest = useQuery(oldestLeadQuery(api))
  let nothing: 'leads.empty' | 'leads.noMatch' | 'leads.importGone' | 'report.empty' = 'leads.empty'
  if (oldest.data !== null) {
    nothing = isFiltered(withAllTime(params), today) ? 'leads.noMatch' : 'report.empty'
    if (isOnlyImport(filters)) nothing = 'leads.importGone'
  }
  const count = useRef<HTMLParagraphElement>(null)

  const steady = useSteadyList()
  const showMore = async () => {
    const { hasNextPage, isError } = await query.fetchNextPage()
    // Where the button was are other leads now.
    steady.changes()
    // The button is gone after the last page.
    if (!hasNextPage && !isError) count.current?.focus()
  }

  let summary = ''
  if (leads?.length === 0) summary = oldest.isPending ? '' : t(nothing)
  else if (leads !== undefined) {
    summary = t(query.hasNextPage ? 'leads.shown' : 'leads.shownAll', {
      count: formatNumber(leads.length),
    })
  }

  let content
  if (leads === undefined) {
    content = <QueryFallback query={query} loading={t('leads.loading')} />
  } else if (leads.length === 0 && oldest.isPending) {
    content = <p className="text-redup">{t('leads.loading')}</p>
  } else if (leads.length === 0) {
    content =
      nothing === 'leads.empty' ? (
        <EmptyState title={t('leads.empty')}>
          <p>{t(canEdit ? 'leads.emptyAdvice' : 'leads.emptyViewer')}</p>
        </EmptyState>
      ) : (
        <EmptyState title={t(nothing)}>
          {nothing === 'leads.noMatch' && (
            <p>{t(allTime ? 'leads.noMatchAll' : 'leads.noMatchAdvice')}</p>
          )}
          {nothing === 'leads.importGone' && canEdit && <p>{t('leads.importGoneAdvice')}</p>}
          {!allTime && <AllTimeLink />}
        </EmptyState>
      )
  } else {
    content = (
      <>
        <DemoNote />
        <Table
          caption={t(captions[order])}
          columns={columns({
            now: new Date(),
            timeZone: organization.timezone,
            colorOf,
            chats:
              isDemoAccount(me.user.email) ||
              leads.some((lead) => whatsappUrl(lead, me) !== undefined),
          })}
          rows={leads}
          rowKey={(lead) => lead.id}
          narrow="short"
        />
        <div className="flex flex-col items-start gap-3">
          <p ref={count} tabIndex={-1}>
            {summary}
          </p>
          {query.isFetchNextPageError && (
            <Notice tone="error">{failureMessage(query.error)}</Notice>
          )}
        </div>
      </>
    )
  }

  return (
    <>
      <LeadFilterBar api={api} params={params} change={change} />
      <Card as="div" {...steady.guard}>
        {/* Stays on the page, so screen readers notice when the text changes. */}
        <p role="status" className="sr-only">
          {summary}
        </p>
        {/* Stays while the list is loaded again, so the focus does too. */}
        {leads?.length !== 0 && orders.length > 1 && (
          <div className="w-full sm:w-60">
            <SelectField
              label={t('leads.order')}
              options={orders.map((one) => ({ value: one, label: t(orderNames[one]) }))}
              value={order}
              onChange={({ target }) => {
                change((current) =>
                  withOrder(current, readFilters(current, today), target.value as LeadOrder),
                )
              }}
            />
          </div>
        )}
        {content}
        {leads?.length !== 0 && (
          <div className="flex flex-wrap items-start gap-3">
            {query.hasNextPage && (
              <Button
                variant="secondary"
                busy={query.isFetchingNextPage}
                onClick={() => void showMore()}
              >
                {t(query.isFetchingNextPage ? 'leads.loadingMore' : 'leads.more')}
              </Button>
            )}
            <ExportLeads
              key={JSON.stringify([filters, order])}
              api={api}
              filters={filters}
              sort={order}
              ready={leads !== undefined || query.isError}
            />
          </div>
        )}
      </Card>
    </>
  )
}

// The same page twice: everybody, to look somebody up, and whom to contact today.
export function Leads({ api }: { api: Api }) {
  usePageTitle(t('leads.title'))
  const canEdit = useCanEdit()
  const { params, change } = useListParams()
  const toContact = isToContact(params)
  const views = [
    { view: 'all', label: 'leads.viewAll', on: !toContact },
    { view: 'contact', label: 'contact.title', on: toContact },
  ] as const

  return (
    <>
      <PageHeader
        title={t('leads.title')}
        action={
          canEdit && (
            <div className="flex flex-wrap gap-3">
              <ButtonLink to="/prospek/baru">{t('leads.add')}</ButtonLink>
              <ButtonLink variant="secondary" to="/prospek/impor">
                {t('leads.import')}
              </ButtonLink>
            </div>
          )
        }
      />
      <Deleted />
      <nav aria-label={t('leads.views')}>
        <ul className={`${segmentsClass} bg-kartu`}>
          {views.map(({ view, label, on }) => (
            <li key={view}>
              <Link
                to={viewPath(params, view)}
                aria-current={on ? 'page' : undefined}
                className={segmentClass(on)}
              >
                {t(label)}
              </Link>
            </li>
          ))}
        </ul>
      </nav>
      {toContact ? (
        <ToContact api={api} params={params} change={change} />
      ) : (
        <AllLeads api={api} params={params} change={change} />
      )}
    </>
  )
}
