import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useForm, useWatch } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DateTimeField } from '../../components/DateTimeField'
import { Notice } from '../../components/Notice'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import type { components } from '../../lib/api/schema.gen'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { wallTimeIn } from '../../lib/calendar'
import { formatNumber } from '../../lib/format'
import { t } from '../../lib/i18n'
import { timezoneName } from '../../lib/timezones'
import { countCharacters } from '../../lib/countCharacters'
import { zodResolver } from '../../lib/zodResolver'
import { partnersQuery, sourcesQuery, type Partner, type Source } from '../reference/queries'
import { amountField, parseAmount } from './amount'
import { isLostReason, maxReasonText, reasonOptions, type LostReason } from './lostReasons'
import { leadChanged, type Lead, type LeadDetail } from './queries'

const fieldsSchema = z.object({
  contact_name: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') })
    .max(120, { error: () => t('field.tooLong') }),
  contact_phone: z.string().trim(),
  source_id: z.string().min(1, { error: () => t('field.pickOne') }),
  partner_id: z.string(),
  value_idr: amountField,
  created_at: z.string().min(1, { error: () => t('field.required') }),
  // Of a lost lead. Empty if nobody gave one.
  lost_reason: z.string(),
  lost_reason_text: z.string().trim(),
})
// Only while its field is there, or an error in it would stop the form without a word.
const schema = fieldsSchema.refine(
  (values) =>
    values.lost_reason !== 'other' || countCharacters(values.lost_reason_text) <= maxReasonText,
  { path: ['lost_reason_text'], error: () => t('lead.lostReasonTooLong') },
)

type Values = z.infer<typeof schema>

const fields = [
  'contact_name',
  'contact_phone',
  'source_id',
  'partner_id',
  'value_idr',
  'created_at',
  'lost_reason',
  'lost_reason_text',
] as const

interface Reason {
  reason: LostReason | undefined
  text: string
}

// What the last move of a lost lead says about why.
const reasonOf = ({ lead, events }: LeadDetail): Reason => {
  const last = lead.stage === 'lost' ? events.at(-1) : undefined
  return { reason: last?.lost_reason, text: last?.lost_reason_text ?? '' }
}

const valuesOf = (lead: Lead, { reason, text }: Reason, timeZone: string): Values => ({
  contact_name: lead.contact_name,
  contact_phone: lead.contact_phone ?? '',
  source_id: lead.source.id,
  partner_id: lead.partner?.id ?? '',
  value_idr: lead.value_idr === null ? '' : formatNumber(lead.value_idr),
  created_at: wallTimeIn(timeZone, new Date(lead.created_at)),
  lost_reason: reason ?? '',
  lost_reason_text: text,
})

// Only what differs from what the form started with. The rest may have changed
// elsewhere since, and the field for the time does not show its seconds.
function changesOf(before: Values, after: Values): components['schemas']['LeadUpdate'] {
  const changes: components['schemas']['LeadUpdate'] = {}
  if (after.contact_name !== before.contact_name) changes.contact_name = after.contact_name
  if (after.contact_phone !== before.contact_phone) {
    changes.contact_phone = after.contact_phone || null
  }
  if (after.source_id !== before.source_id) changes.source_id = after.source_id
  if (after.partner_id !== before.partner_id) changes.partner_id = after.partner_id || null
  const value = parseAmount(after.value_idr)
  if (value !== parseAmount(before.value_idr)) changes.value_idr = value ?? null
  if (after.created_at !== before.created_at) changes.created_at = after.created_at
  // Only one of them has a text, and the field is not there for the others.
  const textOf = (one: Values) => (one.lost_reason === 'other' ? one.lost_reason_text : '')
  if (after.lost_reason !== before.lost_reason || textOf(after) !== textOf(before)) {
    changes.lost_reason = isLostReason(after.lost_reason) ? after.lost_reason : null
    if (textOf(after) !== '') changes.lost_reason_text = textOf(after)
  }
  return changes
}

interface FormProps {
  api: Api
  detail: LeadDetail
  sources: Source[]
  partners: Partner[]
  onDone: (outcome?: 'lead.edited' | 'lead.notEdited') => void
}

function EditLeadForm({ api, detail: shown, sources, partners, onDone }: FormProps) {
  const { lead } = shown
  const headers = useChangeHeaders()
  const { organization } = useMe()
  const queryClient = useQueryClient()
  // From when the form opened, also if the lead is loaded again meanwhile.
  const [before] = useState(() => valuesOf(lead, reasonOf(shown), organization.timezone))
  const [phoneHidden] = useState(lead.contact_phone === null)
  const { register, handleSubmit, setError, setFocus, control, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: before,
  })
  const { errors, isSubmitting } = formState
  const reason = useWatch({ control, name: 'lost_reason' })
  useEffect(() => {
    setFocus('contact_name')
  }, [setFocus])

  async function submit(values: Values) {
    const changes = changesOf(before, values)
    if (Object.keys(changes).length === 0) {
      onDone('lead.notEdited')
      return
    }
    try {
      const detail = unwrap(
        await api.PATCH('/api/v1/leads/{lead_id}', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: changes,
        }),
      )
      await leadChanged(queryClient, api, detail)
      onDone('lead.edited')
    } catch (error) {
      if (showFieldErrors(error, fields, setError)) return
      setError('root.server', { message: failureMessage(error) })
      // Someone deleted it. The page says so once it has asked again.
      if (error instanceof ApiError && error.status === 404) {
        await queryClient.invalidateQueries({ queryKey: ['leads'] })
      }
    }
  }

  const phoneHint = [
    phoneHidden && t('lead.editPhoneHidden'),
    t(organization.store_contact_phones ? 'newLead.phoneStored' : 'lead.editPhoneHashed'),
  ]
    .filter((text) => text !== false)
    .join(' ')

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex flex-col gap-4"
    >
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      <div className="grid max-w-2xl items-start gap-4 sm:grid-cols-2">
        <TextField
          label={t('newLead.name')}
          autoComplete="off"
          error={errors.contact_name?.message}
          {...register('contact_name')}
        />
        <TextField
          label={t('newLead.phone')}
          type="tel"
          autoComplete="off"
          hint={phoneHint}
          error={errors.contact_phone?.message}
          {...register('contact_phone')}
        />
        <SelectField
          label={t('leads.source')}
          options={sources.map(({ id, name }) => ({ value: id, label: name }))}
          error={errors.source_id?.message}
          {...register('source_id')}
        />
        <SelectField
          label={t('newLead.partner')}
          placeholder={t('newLead.noPartner')}
          options={partners
            .filter(({ id, active }) => active || id === before.partner_id)
            .map(({ id, name }) => ({ value: id, label: name }))}
          error={errors.partner_id?.message}
          {...register('partner_id')}
        />
        <TextField
          label={t('lead.editValue')}
          hint={t('lead.editValueHint')}
          inputMode="numeric"
          autoComplete="off"
          error={errors.value_idr?.message}
          {...register('value_idr')}
        />
        <DateTimeField
          label={t('lead.editCreated')}
          hint={t('lead.editCreatedHint', { zone: timezoneName(organization.timezone) })}
          timeZone={organization.timezone}
          error={errors.created_at?.message}
          {...register('created_at')}
        />
        {lead.stage === 'lost' && (
          <SelectField
            label={t('lead.editLostReason')}
            placeholder={t('lost.none')}
            options={reasonOptions()}
            error={errors.lost_reason?.message}
            {...register('lost_reason')}
          />
        )}
        {lead.stage === 'lost' && reason === 'other' && (
          <TextField
            label={t('lead.lostReasonText')}
            autoComplete="off"
            error={errors.lost_reason_text?.message}
            {...register('lost_reason_text')}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={isSubmitting}>
          {t(isSubmitting ? 'action.saving' : 'action.save')}
        </Button>
        <Button
          variant="secondary"
          disabled={isSubmitting}
          onClick={() => {
            onDone()
          }}
        >
          {t('action.cancel')}
        </Button>
      </div>
    </form>
  )
}

interface EditLeadProps {
  api: Api
  detail: LeadDetail
  // What is known about the lead. The form takes its place.
  children: ReactNode
}

export function EditLead({ api, detail, children }: EditLeadProps) {
  const [editing, setEditing] = useState(false)
  const [outcome, setOutcome] = useState<'lead.edited' | 'lead.notEdited'>()
  const sources = useQuery({ ...sourcesQuery(api), enabled: editing })
  const partners = useQuery({ ...partnersQuery(api), enabled: editing })
  const opener = useRef<HTMLButtonElement>(null)
  const open = editing && sources.data !== undefined && partners.data !== undefined

  return (
    <Card>
      <h2 className="text-title">{t(open ? 'lead.editTitle' : 'lead.facts')}</h2>
      {open ? (
        <EditLeadForm
          api={api}
          detail={detail}
          sources={sources.data}
          partners={partners.data}
          onDone={(result) => {
            // The button is only back once the form is gone.
            flushSync(() => {
              setEditing(false)
              setOutcome(result)
            })
            opener.current?.focus()
          }}
        />
      ) : (
        <>
          {children}
          {outcome !== undefined && <Notice>{t(outcome)}</Notice>}
          <div>
            <Button
              ref={opener}
              variant="secondary"
              busy={editing}
              onClick={() => {
                setOutcome(undefined)
                setEditing(true)
              }}
            >
              {t('lead.edit')}
            </Button>
          </div>
          {editing && (
            <QueryFallback
              query={sources.data === undefined ? sources : partners}
              loading={t('reference.loading')}
            />
          )}
        </>
      )}
    </Card>
  )
}
