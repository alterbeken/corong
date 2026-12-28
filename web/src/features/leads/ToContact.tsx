import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { Link } from 'react-router'

import { useCanEdit, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { Notice } from '../../components/Notice'
import { QueryFallback } from '../../components/QueryFallback'
import { Table, type Column } from '../../components/Table'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { failureMessage } from '../../lib/api/failureMessage'
import type { components } from '../../lib/api/schema.gen'
import { todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { formatList, formatNumber, formatShortDay } from '../../lib/format'
import { t } from '../../lib/i18n'
import { MoreFilters } from '../reference/MoreFilters'
import { ActiveFilters } from './ActiveFilters'
import { daysSince } from './followUpDays'
import { olderPath, readFilters, withFilter } from './filters'
import {
  contactCountsQuery,
  toContactQuery,
  type ContactFilters,
  type ContactItem,
  type Lead,
} from './queries'
import { RowActions } from './RowActions'
import { useSteadyList } from './steps'
import type { ChangeParams } from './useListParams'
import { waiting } from './waiting'
import { DemoNote } from './WhatsappLink'

// One button is not worth a card of its own. What it opens gets one on every width.
const toContactBar =
  'flex flex-wrap items-start gap-3 *:data-open:rounded-kartu *:data-open:bg-kartu *:data-open:p-4'

const groups = ['due', 'new', 'quiet'] as const

// What somebody did with the lead of a row, which stays where it is until the page is opened
// again. before is the lead the row was made of.
interface Changed {
  before: Lead
  after: Lead
}

// Since when somebody should have been called, in the words of the group.
function whenText({ group, lead, last_activity_at: last }: ContactItem, now: Date, zone: string) {
  const today = todayIn(zone, now)
  if (group === 'due') {
    const days = lead.follow_up_on === null ? 0 : daysSince(lead.follow_up_on, today)
    return days === 0 ? t('contact.today') : t('contact.late', { days: formatNumber(days) })
  }
  if (group === 'new' || last === null) return waiting(lead, now, zone)
  const days = daysSince(todayIn(zone, new Date(last)), today)
  return t('contact.quietFor', { days: formatNumber(days) })
}

// The words of the group are about the time before somebody did something.
function changedText({ before, after }: Changed) {
  if (after.stage !== before.stage) return t('leads.justNow')
  return after.follow_up_on === null ? '' : formatShortDay(after.follow_up_on)
}

// The start of the last note: what was promised, without opening the lead.
function LastNote({ note, zone }: { note: ContactItem['last_note']; zone: string }) {
  if (note == null) return null
  return (
    <p className="line-clamp-2 text-label font-normal wrap-anywhere text-sekunder max-md:pb-1 md:line-clamp-3">
      <span className="text-redup">
        {formatShortDay(todayIn(zone, new Date(note.created_at)))}:
      </span>{' '}
      {note.text}
    </p>
  )
}

const missing = (text: string) => <span className="text-redup">{text}</span>

interface Shown {
  api: Api
  now: Date
  zone: string
  changedOf: (lead: Lead) => Changed | undefined
  // Undefined without buttons.
  onChanged: ((before: Lead, after: Lead) => void) | undefined
  onSwap: () => void
}

const columnsFor = ({
  api,
  now,
  zone,
  changedOf,
  onChanged,
  onSwap,
}: Shown): Column<ContactItem>[] => [
  {
    header: t('leads.name'),
    cell: ({ lead, last_note: note }) => (
      <>
        <Link
          to={`/prospek/${lead.id}`}
          className="inline-flex items-center rounded-titik font-semibold text-aksen underline underline-offset-2 hover:decoration-2 max-md:min-h-11"
        >
          <span className="min-w-0 max-md:wrap-anywhere md:wrap-break-word">
            {lead.contact_name}
          </span>
        </Link>
        <LastNote note={note} zone={zone} />
      </>
    ),
  },
  {
    header: t('leads.stage'),
    short: true,
    width: 'md:w-[13%] xl:w-[12%]',
    cell: ({ lead }) => t(`stage.${changedOf(lead)?.after.stage ?? lead.stage}`),
  },
  {
    header: t('contact.when'),
    short: true,
    width: 'md:w-[15%] xl:w-[14%]',
    cell: (item) => {
      const changed = changedOf(item.lead)
      const text = changed === undefined ? whenText(item, now, zone) : changedText(changed)
      return <span className="text-sekunder">{text}</span>
    },
  },
  {
    header: t('leads.partner'),
    spare: true,
    width: 'xl:w-[11%]',
    cell: ({ lead }) => lead.partner?.name ?? missing(t('leads.noPartner')),
  },
  {
    header: t('leads.value'),
    numeric: true,
    spare: true,
    width: 'xl:w-[10%]',
    cell: ({ lead }) =>
      lead.value_idr === null ? missing(t('leads.unknown')) : formatNumber(lead.value_idr),
  },
  ...(onChanged !== undefined
    ? [
        {
          header: t('contact.actions'),
          action: true,
          width: 'md:w-[44%] xl:w-[34%]',
          cell: ({ lead, group }: ContactItem) => (
            <RowActions
              api={api}
              lead={lead}
              // Nobody has talked to a new one yet, so there is no "again".
              canPostpone={group !== 'new'}
              onChanged={(after) => {
                onSwap()
                onChanged(lead, after)
              }}
              onSwap={onSwap}
            />
          ),
        },
      ]
    : []),
]

// Says how many there are in each group before the first of many pages. The new ones can be far
// below the promises.
function AllGroups({ counts }: { counts: components['schemas']['ContactCounts'] }) {
  const some = groups.filter((group) => counts[group] > 0)
  return (
    <p className="text-sekunder">
      {t('contact.all', {
        count: formatNumber(counts.due + counts.new + counts.quiet),
        groups: formatList(
          some.map((group) => t(`contact.some.${group}`, { count: formatNumber(counts[group]) })),
        ),
      })}
    </p>
  )
}

interface OlderProps {
  counts: components['schemas']['ContactCounts'] | undefined
  filters: ContactFilters
}

function Older({ counts, filters }: OlderProps) {
  const parts = [
    { which: 'new', key: 'contact.olderNew', count: counts?.new_over_30 ?? 0 },
    { which: 'quiet', key: 'contact.olderQuiet', count: counts?.quiet_over_30 ?? 0 },
  ] as const
  const shown = parts.filter(({ count }) => count > 0)
  if (shown.length === 0) return null
  return (
    <p>
      {t('contact.older')}{' '}
      {shown.map(({ which, key, count }, index) => (
        <span key={which}>
          {index > 0 && ', '}
          <TextLink inline to={olderPath(filters, which)}>
            {t(key, { count: formatNumber(count) })}
          </TextLink>
        </span>
      ))}
      .
    </p>
  )
}

interface ToContactProps {
  api: Api
  params: URLSearchParams
  change: ChangeParams
}

// The leads that wait for something from the business today, each of them once.
export function ToContact({ api, params, change }: ToContactProps) {
  const { organization, user } = useMe()
  const canEdit = useCanEdit()
  const zone = organization.timezone
  // Stage, period and search are of the other view. Here the groups decide them.
  const { source_id, partner_id } = readFilters(params, todayIn(zone))
  const filters: ContactFilters = {
    ...(source_id !== undefined && { source_id }),
    ...(partner_id !== undefined && { partner_id }),
  }
  const isFiltered = Object.keys(filters).length > 0
  // Somebody writes to a lead in another tab and comes back. Once a row was moved the list stays as
  // it is, or the next button would be that of somebody else. A new day has another list anyway.
  const [movedOn, setMovedOn] = useState<string>()
  const [changes, setChanges] = useState<ReadonlyMap<string, Changed>>(new Map())
  const onReturn = () => movedOn !== todayIn(zone)
  const reloads = { refetchOnWindowFocus: onReturn, refetchOnReconnect: onReturn }
  const query = useInfiniteQuery({ ...toContactQuery(api, filters), ...reloads })
  const counts = useQuery({ ...contactCountsQuery(api, filters), ...reloads })
  // When the groups were made, so the words in the rows are about the same day. It also draws the
  // page again after midnight if the leads are the same.
  const now = new Date(query.dataUpdatedAt)
  const items = query.data?.pages.flatMap((page) => page.items)

  const bar = useRef<HTMLDivElement>(null)
  const active = useRef<HTMLDivElement>(null)
  const end = useRef<HTMLParagraphElement>(null)
  const set = (name: string, value: string) => change((now) => withFilter(now, name, value))
  // The chip that was clicked is about to disappear, and with the last one its group.
  const focusAfter = (next: URLSearchParams) => {
    if (next.has('source_id') || next.has('partner_id')) active.current?.focus()
    else bar.current?.querySelector('button')?.focus()
  }
  const steady = useSteadyList()
  const showMore = async () => {
    const { hasNextPage, isError } = await query.fetchNextPage()
    // Where the button was are the buttons of other leads now.
    steady.changes()
    if (!hasNextPage && !isError) end.current?.focus()
  }

  const columns = columnsFor({
    api,
    onSwap: steady.changes,
    now,
    zone,
    // Not anymore once the list was loaded again and has another lead there.
    changedOf: (lead) => {
      const changed = changes.get(lead.id)
      const isSame =
        changed?.before.stage === lead.stage && changed.before.follow_up_on === lead.follow_up_on
      return isSame ? changed : undefined
    },
    onChanged:
      canEdit || isDemoAccount(user.email)
        ? (before, after) => {
            setMovedOn(todayIn(zone))
            setChanges((current) => {
              const next = new Map(current)
              const isBack =
                after.stage === before.stage && after.follow_up_on === before.follow_up_on
              if (isBack) next.delete(before.id)
              else next.set(before.id, { before, after })
              return next
            })
          }
        : undefined,
  })
  let content
  let summary = ''
  if (items === undefined || (items.length === 0 && counts.isPending)) {
    content = (
      <Card as="div">
        <QueryFallback query={query} loading={t('contact.loading')} />
      </Card>
    )
  } else if (items.length === 0) {
    const none = counts.data?.any_leads === false
    summary = t(none ? 'leads.empty' : isFiltered ? 'contact.nobodyFiltered' : 'contact.nobody')
    content = (
      <Card as="div">
        <EmptyState title={summary}>
          {none && <p>{t(canEdit ? 'leads.emptyAdvice' : 'leads.emptyViewer')}</p>}
          {!none && isFiltered && <p>{t('leads.noMatchAll')}</p>}
        </EmptyState>
        <Older counts={counts.data} filters={filters} />
      </Card>
    )
  } else {
    summary = t(query.hasNextPage ? 'leads.shown' : 'leads.shownAll', {
      count: formatNumber(items.length),
    })
    content = (
      <>
        <DemoNote />
        {counts.data !== undefined && query.data?.pages[0]?.next_cursor != null && (
          <AllGroups counts={counts.data} />
        )}
        {groups.map((group) => {
          const rows = items.filter((item) => item.group === group)
          if (rows.length === 0) return null
          const count = counts.data?.[group]
          return (
            <Card key={group} aria-labelledby={`kelompok-${group}`}>
              <div>
                <h2 id={`kelompok-${group}`} className="text-title">
                  {t(`contact.${group}`)}{' '}
                  {count !== undefined && (
                    <span className="tabular-nums">({formatNumber(count)})</span>
                  )}
                </h2>
                <p className="text-label text-redup">{t(`contact.${group}.about`)}</p>
              </div>
              <Table
                caption={t(`contact.${group}`)}
                hideCaption
                columns={columns}
                rows={rows}
                rowKey={({ lead }) => lead.id}
                rowName={({ lead }) => lead.contact_name}
                narrow="tall"
              />
            </Card>
          )
        })}
        <Card as="div">
          <p ref={end} tabIndex={-1}>
            {summary}
          </p>
          {query.isFetchNextPageError && (
            <Notice tone="error">{failureMessage(query.error)}</Notice>
          )}
          {query.hasNextPage && (
            <div>
              <Button
                variant="secondary"
                busy={query.isFetchingNextPage}
                onClick={() => void showMore()}
              >
                {t(query.isFetchingNextPage ? 'leads.loadingMore' : 'leads.more')}
              </Button>
            </div>
          )}
          <Older counts={counts.data} filters={filters} />
        </Card>
      </>
    )
  }

  return (
    <>
      <div className="flex flex-col gap-3">
        <div ref={bar} role="search" aria-label={t('filter.label')} className={toContactBar}>
          <MoreFilters api={api} sourceId={source_id} partnerId={partner_id} onChange={set} />
        </div>
        {isFiltered && (
          <ActiveFilters
            ref={active}
            api={api}
            filters={filters}
            onRemove={(name) => {
              focusAfter(set(name, ''))
            }}
            onClear={() => {
              focusAfter(
                change((now) => withFilter(withFilter(now, 'source_id', ''), 'partner_id', '')),
              )
            }}
          />
        )}
      </div>
      <p role="status" className="sr-only">
        {summary}
      </p>
      <div className="contents" {...steady.guard}>
        {content}
      </div>
    </>
  )
}
