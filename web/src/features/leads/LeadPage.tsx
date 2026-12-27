import { useQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { useLocation, useParams } from 'react-router'

import { useCanEdit, useLeadsPath, useMe } from '../../app/useMe'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { FactList, type Fact } from '../../components/FactList'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import { Timeline } from '../../components/Timeline'
import type { Api } from '../../lib/api/client'
import { ApiError } from '../../lib/api/errors'
import { todayIn } from '../../lib/calendar'
import { formatDateTime, formatRupiah } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { useSourceColor } from '../reference/sourceColors'
import { SourceName } from '../reference/SourceName'
import { DeleteLead } from './DeleteLead'
import { EditLead } from './EditLead'
import { matches, readFilters } from './filters'
import { firstContact } from './firstContact'
import { isJustAdded } from './justAdded'
import { MoveLead } from './MoveLead'
import { PhoneFact } from './PhoneFact'
import { leadQuery, type Lead, type LeadDetail } from './queries'
import { UndoMove } from './UndoMove'
import { DemoNote, WhatsappLink } from './WhatsappLink'

type Event = LeadDetail['events'][number]

const actorText = { user: 'lead.byUser', api_key: 'lead.byKey', import: 'lead.byImport' } as const

function eventNote(event: Event): string {
  const actor = t(actorText[event.actor_kind], { name: event.actor_name })
  return event.value_idr === null
    ? actor
    : `${actor}, ${t('lead.valueSet', { value: formatRupiah(event.value_idr) })}`
}

function facts(
  detail: LeadDetail,
  timeZone: string,
  colorOf: (id: string) => string | undefined,
): Fact[] {
  const { lead } = detail
  const list: Fact[] = [
    { label: t('leads.stage'), value: t(`stage.${lead.stage}`) },
    {
      label: t('lead.value'),
      value: lead.value_idr === null ? t('leads.unknown') : formatRupiah(lead.value_idr),
    },
    {
      label: t('leads.source'),
      value: <SourceName name={lead.source.name} color={colorOf(lead.source.id)} />,
    },
    { label: t('leads.partner'), value: lead.partner?.name ?? t('leads.noPartner') },
    { label: t('leads.created'), value: formatDateTime(lead.created_at, timeZone) },
    { label: t('leads.firstContact'), value: firstContact(lead) },
    { label: t('lead.phone'), value: <PhoneFact detail={detail} /> },
  ]
  if (lead.external_id !== null) list.push({ label: t('lead.code'), value: lead.external_id })
  return list
}

// The list may still have the filters of a report, and then a new lead is not in it.
function Added({ lead }: { lead: Lead }) {
  const { organization } = useMe()
  const [, search] = useLeadsPath().split('?')
  const today = todayIn(organization.timezone)
  if (matches(readFilters(new URLSearchParams(search), today), lead, organization.timezone)) {
    return <Notice>{t('lead.added')}</Notice>
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Notice>{t('lead.addedHidden')}</Notice>
      <TextLink to="/prospek">{t('lead.allLeads')}</TextLink>
    </div>
  )
}

export function LeadPage({ api }: { api: Api }) {
  const { leadId = '' } = useParams()
  const { organization } = useMe()
  const canEdit = useCanEdit()
  const colorOf = useSourceColor(api)
  const { state } = useLocation() as { state: unknown }
  const leadsPath = useLeadsPath()
  const query = useQuery(leadQuery(api, leadId))
  // 400 is an address that holds no ID at all.
  const gone =
    query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400)
  const detail = gone ? undefined : query.data
  const title = detail?.lead.contact_name ?? t(gone ? 'lead.notFound' : 'lead.title')
  usePageTitle(title)
  const known = detail && <FactList facts={facts(detail, organization.timezone, colorOf)} />
  const history = useRef<HTMLHeadingElement>(null)

  return (
    <>
      <PageHeader title={title} action={detail && <WhatsappLink lead={detail.lead} />}>
        <TextLink to={leadsPath}>{t('lead.back')}</TextLink>
      </PageHeader>
      {detail !== undefined && <DemoNote />}
      {/* Over once it moved. */}
      {isJustAdded(state) && detail?.events.length === 1 && <Added lead={detail.lead} />}
      {gone && (
        <Card as="div">
          <EmptyState title={t('lead.notFound')}>
            <p>{t('lead.notFoundAdvice')}</p>
          </EmptyState>
        </Card>
      )}
      {!gone && detail === undefined && (
        <Card as="div">
          <QueryFallback query={query} loading={t('lead.loading')} />
        </Card>
      )}
      {detail !== undefined && (
        // Beside the facts is what changes most: the stage, and what happened so far. The delete
        // button is below the facts there, and last on a narrow screen.
        <div className="grid items-start gap-4.5 xl:grid-cols-2 xl:grid-rows-[auto_1fr]">
          <div className="min-w-0">
            {canEdit ? (
              <EditLead api={api} lead={detail.lead}>
                {known}
              </EditLead>
            ) : (
              <Card>
                <h2 className="text-title">{t('lead.facts')}</h2>
                {known}
              </Card>
            )}
          </div>
          <div className="flex min-w-0 flex-col gap-4.5 xl:row-span-2">
            {canEdit && <MoveLead api={api} detail={detail} />}
            <Card>
              <h2 ref={history} tabIndex={-1} className="text-title">
                {t('lead.history')}
              </h2>
              <Timeline
                label={t('lead.history')}
                entries={detail.events.map((event) => ({
                  id: event.id,
                  time: formatDateTime(event.occurred_at, organization.timezone),
                  title:
                    event.stage_to === 'new'
                      ? t('lead.created')
                      : t('lead.movedTo', { stage: t(`stage.${event.stage_to}`) }),
                  note: eventNote(event),
                }))}
              />
              {canEdit && (
                <UndoMove api={api} detail={detail} focusAbove={() => history.current?.focus()} />
              )}
            </Card>
          </div>
          {canEdit && (
            <Card as="div">
              <DeleteLead api={api} lead={detail.lead} />
            </Card>
          )}
        </div>
      )}
    </>
  )
}
