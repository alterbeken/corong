import { useQuery } from '@tanstack/react-query'
import { useRef, useState } from 'react'
import { useLocation, useParams } from 'react-router'

import { useCanEdit, useLeadsPath, useMe } from '../../app/useMe'
import { Card } from '../../components/Card'
import { EmptyState } from '../../components/EmptyState'
import { FactList, type Fact } from '../../components/FactList'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { TextLink } from '../../components/TextLink'
import { Timeline, type TimelineEntry } from '../../components/Timeline'
import type { Api } from '../../lib/api/client'
import { ApiError } from '../../lib/api/errors'
import { todayIn } from '../../lib/calendar'
import { isDemoAccount } from '../../lib/deployment'
import { formatDateTime, formatRupiah } from '../../lib/format'
import { t } from '../../lib/i18n'
import { usePageTitle } from '../../lib/usePageTitle'
import { useSourceColor } from '../reference/sourceColors'
import { SourceName } from '../reference/SourceName'
import { DeleteLead } from './DeleteLead'
import { EditLead } from './EditLead'
import { isToContact, matches, readFilters } from './filters'
import { firstContact } from './firstContact'
import { contactDays, daysSince } from './followUpDays'
import { FollowUp } from './FollowUp'
import { isJustAdded } from './justAdded'
import { reasonText } from './lostReasons'
import { MoveLead } from './MoveLead'
import { AddNote, DeleteNote } from './Notes'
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

interface HistoryProps {
  api: Api
  detail: LeadDetail
  timeZone: string
  canEdit: boolean
  onDeleted: () => void
}

// Moves and notes, the newest on top: that is what somebody needs who picks up the phone. A note
// of the same moment is above the move it is about.
function History({ api, detail, timeZone, canEdit, onDeleted }: HistoryProps) {
  const moves = detail.events.map((event) => ({
    at: Date.parse(event.occurred_at),
    entry: {
      id: event.id,
      time: formatDateTime(event.occurred_at, timeZone),
      title:
        event.stage_to === 'new'
          ? t('lead.created')
          : t('lead.movedTo', { stage: t(`stage.${event.stage_to}`) }),
      note: eventNote(event),
    } satisfies TimelineEntry,
  }))
  const notes = detail.notes.map((note) => ({
    at: Date.parse(note.created_at),
    entry: {
      id: note.id,
      time: formatDateTime(note.created_at, timeZone),
      title: <p className="whitespace-pre-wrap wrap-anywhere">{note.text}</p>,
      note: (
        <>
          {t('note.by', { name: note.author_name })}
          {canEdit && (
            <DeleteNote api={api} leadId={detail.lead.id} noteId={note.id} onDeleted={onDeleted} />
          )}
        </>
      ),
      aside: true,
    } satisfies TimelineEntry,
  }))
  const entries = [...moves, ...notes].sort((a, b) => a.at - b.at).reverse()
  return <Timeline label={t('lead.history')} entries={entries.map(({ entry }) => entry)} />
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
  if (lead.stage === 'lost') {
    const reason = reasonText(detail.events.at(-1) ?? {})
    list.splice(1, 0, { label: t('lead.lostFact'), value: reason ?? t('leads.unknown') })
  }
  if (lead.external_id !== null) list.push({ label: t('lead.code'), value: lead.external_id })
  return list
}

// The list may still have the filters of a report, and then a new lead is not in it.
function Added({ lead }: { lead: Lead }) {
  const { organization } = useMe()
  const [, search] = useLeadsPath().split('?')
  const { timezone } = organization
  const today = todayIn(timezone)
  const params = new URLSearchParams(search)
  // Whom to contact leaves out what came in too long ago, whatever its filters are.
  const isOld =
    isToContact(params) &&
    daysSince(todayIn(timezone, new Date(lead.created_at)), today) > contactDays
  if (!isOld && matches(readFilters(params, today), lead, timezone)) {
    return <Notice>{t('lead.added')}</Notice>
  }
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
      <Notice>{t(isOld ? 'lead.addedOld' : 'lead.addedHidden')}</Notice>
      <TextLink to="/prospek">{t('lead.allLeads')}</TextLink>
    </div>
  )
}

export function LeadPage({ api }: { api: Api }) {
  const { leadId = '' } = useParams()
  const { organization, user } = useMe()
  const canEdit = useCanEdit()
  const isDemo = isDemoAccount(user.email)
  const [noteGone, setNoteGone] = useState(false)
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
              <EditLead api={api} detail={detail}>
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
            {(canEdit || isDemo) && <MoveLead api={api} detail={detail} />}
            <FollowUp api={api} lead={detail.lead} />
            <Card>
              <h2 ref={history} tabIndex={-1} className="text-title">
                {t('lead.history')}
              </h2>
              {(canEdit || isDemo) && (
                <AddNote
                  api={api}
                  leadId={detail.lead.id}
                  onAdded={() => {
                    setNoteGone(false)
                  }}
                />
              )}
              {noteGone && <Notice>{t('note.deleted')}</Notice>}
              {canEdit && (
                <UndoMove api={api} detail={detail} focusAbove={() => history.current?.focus()} />
              )}
              <History
                api={api}
                detail={detail}
                timeZone={organization.timezone}
                canEdit={canEdit}
                onDeleted={() => {
                  setNoteGone(true)
                  history.current?.focus()
                }}
              />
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
