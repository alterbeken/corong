import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm } from 'react-hook-form'
import { useNavigate } from 'react-router'
import * as z from 'zod'

import { useCanEdit, useChangeHeaders, useLeadsPath, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { DateTimeField } from '../../components/DateTimeField'
import { Notice } from '../../components/Notice'
import { PageHeader } from '../../components/PageHeader'
import { QueryFallback } from '../../components/QueryFallback'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import { TextLink } from '../../components/TextLink'
import type { Api } from '../../lib/api/client'
import { mayHaveArrived, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { t } from '../../lib/i18n'
import { timezoneName } from '../../lib/timezones'
import { usePageTitle } from '../../lib/usePageTitle'
import { zodResolver } from '../../lib/zodResolver'
import { partnersQuery, sourcesQuery, type Partner, type Source } from '../reference/queries'
import { amountField, parseAmount } from './amount'
import { FirstSources } from './FirstSources'
import { justAdded } from './justAdded'
import { leadQuery } from './queries'
import { StorePhones } from './StorePhones'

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
  created_at: z.string(),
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

interface FormProps {
  api: Api
  sources: Source[]
  partners: Partner[]
}

function NewLeadForm({ api, sources, partners }: FormProps) {
  const headers = useChangeHeaders()
  const { organization } = useMe()
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const { register, handleSubmit, setError, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      contact_name: '',
      contact_phone: '',
      // With only one there is nothing to choose.
      source_id: sources.length === 1 ? (sources[0]?.id ?? '') : '',
      partner_id: '',
      value_idr: '',
      created_at: '',
    },
  })
  const { errors, isSubmitting } = formState

  async function submit(values: Values) {
    try {
      const created = unwrap(
        await api.POST('/api/v1/leads', {
          headers,
          body: {
            contact_name: values.contact_name,
            contact_phone: values.contact_phone || undefined,
            source_id: values.source_id,
            partner_id: values.partner_id || undefined,
            value_idr: parseAmount(values.value_idr),
            created_at: values.created_at || undefined,
          },
        }),
      )
      await queryClient.invalidateQueries({ queryKey: ['leads'] })
      queryClient.setQueryData(leadQuery(api, created.lead.id).queryKey, created)
      await navigate(`/prospek/${created.lead.id}`, { replace: true, state: justAdded })
    } catch (error) {
      if (showFieldErrors(error, fields, setError)) return
      const message = mayHaveArrived(error) ? t('newLead.maybeSaved') : failureMessage(error)
      setError('root.server', { message })
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex flex-col gap-5"
    >
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      <div className="grid items-start gap-x-8 gap-y-5 max-xl:max-w-3xl md:grid-cols-2 xl:grid-cols-3">
        <TextField
          label={t('newLead.name')}
          autoComplete="off"
          error={errors.contact_name?.message}
          {...register('contact_name')}
        />
        <div className="flex min-w-0 flex-col gap-2">
          <TextField
            label={t('newLead.phone')}
            type="tel"
            autoComplete="off"
            hint={t(
              organization.store_contact_phones ? 'newLead.phoneStored' : 'newLead.phoneHashed',
            )}
            error={errors.contact_phone?.message}
            {...register('contact_phone')}
          />
          <StorePhones api={api} />
        </div>
        <SelectField
          label={t('leads.source')}
          placeholder={t('newLead.pickSource')}
          options={sources.map(({ id, name }) => ({ value: id, label: name }))}
          error={errors.source_id?.message}
          {...register('source_id')}
        />
        <SelectField
          label={t('newLead.partner')}
          placeholder={t('newLead.noPartner')}
          options={partners
            .filter(({ active }) => active)
            .map(({ id, name }) => ({ value: id, label: name }))}
          error={errors.partner_id?.message}
          {...register('partner_id')}
        />
        <TextField
          label={t('newLead.value')}
          inputMode="numeric"
          autoComplete="off"
          hint={t('newLead.valueHint')}
          error={errors.value_idr?.message}
          {...register('value_idr')}
        />
        <DateTimeField
          label={t('newLead.created')}
          hint={t('newLead.createdHint', { zone: timezoneName(organization.timezone) })}
          timeZone={organization.timezone}
          error={errors.created_at?.message}
          {...register('created_at')}
        />
      </div>
      <div>
        <Button type="submit" busy={isSubmitting}>
          {t(isSubmitting ? 'action.saving' : 'newLead.submit')}
        </Button>
      </div>
    </form>
  )
}

export function NewLead({ api }: { api: Api }) {
  usePageTitle(t('newLead.title'))
  const canEdit = useCanEdit()
  const sources = useQuery(sourcesQuery(api))
  const partners = useQuery(partnersQuery(api))
  const leadsPath = useLeadsPath()
  const [incomplete, setIncomplete] = useState(false)

  let content
  if (!canEdit) {
    content = <Notice>{t('newLead.forbidden')}</Notice>
  } else if (sources.data === undefined || partners.data === undefined) {
    content = (
      <QueryFallback
        query={sources.data === undefined ? sources : partners}
        loading={t('reference.loading')}
      />
    )
  } else if (sources.data.length === 0) {
    content = (
      <FirstSources
        api={api}
        onIncomplete={() => {
          setIncomplete(true)
        }}
      />
    )
  } else {
    content = (
      <>
        {incomplete && <Notice tone="error">{t('firstSources.incomplete')}</Notice>}
        <NewLeadForm api={api} sources={sources.data} partners={partners.data} />
      </>
    )
  }

  return (
    <>
      <PageHeader title={t('newLead.title')}>
        <TextLink to={leadsPath}>{t('lead.back')}</TextLink>
      </PageHeader>
      {canEdit ? <Card as="div">{content}</Card> : content}
    </>
  )
}
