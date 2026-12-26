import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { flushSync } from 'react-dom'
import { useForm } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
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
import { zodResolver } from '../../lib/zodResolver'
import { partnersQuery, sourcesQuery, type Partner, type Source } from '../reference/queries'
import { amountField, parseAmount } from './amount'
import { leadChanged, type Lead } from './queries'

const schema = z.object({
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
})

type Values = z.infer<typeof schema>

const fields = [
  'contact_name',
  'contact_phone',
  'source_id',
  'partner_id',
  'value_idr',
  'created_at',
] as const

const valuesOf = (lead: Lead, timeZone: string): Values => ({
  contact_name: lead.contact_name,
  contact_phone: lead.contact_phone ?? '',
  source_id: lead.source.id,
  partner_id: lead.partner?.id ?? '',
  value_idr: lead.value_idr === null ? '' : formatNumber(lead.value_idr),
  created_at: wallTimeIn(timeZone, new Date(lead.created_at)),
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
  return changes
}

interface FormProps {
  api: Api
  lead: Lead
  sources: Source[]
  partners: Partner[]
  onDone: (outcome?: 'lead.edited' | 'lead.notEdited') => void
}

function EditLeadForm({ api, lead, sources, partners, onDone }: FormProps) {
  const headers = useChangeHeaders()
  const { organization } = useMe()
  const queryClient = useQueryClient()
  // From when the form opened, also if the lead is loaded again meanwhile.
  const [before] = useState(() => valuesOf(lead, organization.timezone))
  const [phoneHidden] = useState(lead.contact_phone === null)
  const { register, handleSubmit, setError, setFocus, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: before,
  })
  const { errors, isSubmitting } = formState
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
  lead: Lead
  // What is known about the lead. The form takes its place.
  children: ReactNode
}

export function EditLead({ api, lead, children }: EditLeadProps) {
  const [editing, setEditing] = useState(false)
  const [outcome, setOutcome] = useState<'lead.edited' | 'lead.notEdited'>()
  const sources = useQuery({ ...sourcesQuery(api), enabled: editing })
  const partners = useQuery({ ...partnersQuery(api), enabled: editing })
  const opener = useRef<HTMLButtonElement>(null)
  const open = editing && sources.data !== undefined && partners.data !== undefined

  return (
    <section className="flex flex-col gap-3">
      <h2 className="text-title font-semibold">{t(open ? 'lead.editTitle' : 'lead.facts')}</h2>
      {open ? (
        <EditLeadForm
          api={api}
          lead={lead}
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
    </section>
  )
}
