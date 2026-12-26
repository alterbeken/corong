import { useQuery } from '@tanstack/react-query'
import { useRef } from 'react'
import { useParams } from 'react-router'

import { useCanEdit, useLeadsPath, useMe } from '../../app/useMe'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { FactList, type Fact } from '../../components/FactList'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import { Timeline } from '../../components/Timeline'
import type { Api } from '../../lib/api/client'
import { ApiError } from '../../lib/api/errors'
import { formatDateTime, formatRupiah } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { DeleteLead } from './DeleteLead'
import { EditLead } from './EditLead'
import { firstContact } from './firstContact'
import { MoveLead } from './MoveLead'
import { leadQuery, type LeadDetail } from './queries'
import { UndoMove } from './UndoMove'

type Event = LeadDetail['events'][number]

const actorText = { user: 'lead.byUser', api_key: 'lead.byKey', import: 'lead.byImport' } as const

function eventNote(event: Event): string {
  const actor = t(actorText[event.actor_kind], { name: event.actor_name })
  return event.value_idr === null
    ? actor
    : `${actor}, ${t('lead.valueSet', { value: formatRupiah(event.value_idr) })}`
}

function facts({ lead, same_phone_leads: samePhone }: LeadDetail, timeZone: string): Fact[] {
  const list: Fact[] = [
    { label: t('leads.stage'), value: t(`stage.${lead.stage}`) },
    {
      label: t('lead.value'),
      value: lead.value_idr === null ? t('leads.unknown') : formatRupiah(lead.value_idr),
    },
    { label: t('leads.source'), value: lead.source.name },
    { label: t('leads.partner'), value: lead.partner?.name ?? t('leads.noPartner') },
    { label: t('leads.created'), value: formatDateTime(lead.created_at, timeZone) },
    { label: t('leads.firstContact'), value: firstContact(lead) },
    {
      label: t('lead.phone'),
      value: (
        <>
          {lead.contact_phone ?? t('lead.phoneNotStored')}
          {samePhone > 0 && <>, {t('lead.samePhone', { count: samePhone })}</>}
        </>
      ),
    },
  ]
  if (lead.external_id !== null) list.push({ label: t('lead.code'), value: lead.external_id })
  return list
}

export function LeadPage({ api }: { api: Api }) {
  const { leadId = '' } = useParams()
  const { organization } = useMe()
  const canEdit = useCanEdit()
  const leadsPath = useLeadsPath()
  const query = useQuery(leadQuery(api, leadId))
  // 400 is an address that holds no ID at all.
  const gone =
    query.error instanceof ApiError && (query.error.status === 404 || query.error.status === 400)
  const detail = gone ? undefined : query.data
  const title = detail?.lead.contact_name ?? t(gone ? 'lead.notFound' : 'lead.title')
  usePageTitle(title)
  const known = detail && <FactList facts={facts(detail, organization.timezone)} />
  const history = useRef<HTMLHeadingElement>(null)

  return (
    <>
      <PageHeader title={title}>
        <TextLink to={leadsPath}>{t('lead.back')}</TextLink>
      </PageHeader>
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
        <div className="grid items-start gap-4.5 xl:grid-cols-2">
          <div className="flex min-w-0 flex-col gap-4.5">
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
            {canEdit && <MoveLead api={api} detail={detail} />}
          </div>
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
