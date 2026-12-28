import { useForm } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Notice } from '../../components/Notice'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { t } from '../../lib/i18n'
import { zodResolver } from '../../lib/zodResolver'
import type { Partner } from './queries'

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') })
    .max(80, { error: () => t('field.tooLong') }),
  status: z.enum(['active', 'inactive']),
})

interface PartnerFormProps {
  api: Api
  // Changes this one, or adds a new one.
  partner?: Partner
  onSaved: (partner: Partner) => Promise<void>
  onCancel: () => void
}

export function PartnerForm({ api, partner, onSaved, onCancel }: PartnerFormProps) {
  const headers = useChangeHeaders()
  const { register, handleSubmit, setError, reset, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: partner?.name ?? '',
      status: partner?.active === false ? 'inactive' : 'active',
    },
  })
  const { errors, isSubmitting } = formState

  async function submit({ name, status }: z.infer<typeof schema>) {
    try {
      const saved = unwrap(
        partner === undefined
          ? await api.POST('/api/v1/partners', { headers, body: { name } })
          : await api.PATCH('/api/v1/partners/{partner_id}', {
              headers,
              params: { path: { partner_id: partner.id } },
              body: { name, active: status === 'active' },
            }),
      )
      await onSaved(saved)
      if (partner === undefined) reset()
    } catch (error) {
      if (showFieldErrors(error, ['name'], setError)) return
      setError('root.server', { message: failureMessage(error) })
    }
  }

  return (
    <form
      noValidate
      onSubmit={(event) => void handleSubmit(submit)(event)}
      className="flex flex-col gap-4"
    >
      <h3 className="font-semibold">
        {partner === undefined ? t('partners.add') : t('partners.edit', { name: partner.name })}
      </h3>
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      <div className="grid max-w-2xl items-start gap-4 sm:grid-cols-2">
        <TextField
          label={t('reference.name')}
          autoComplete="off"
          hint={partner === undefined ? undefined : t('reference.renameHint')}
          error={errors.name?.message}
          {...register('name')}
        />
        {partner !== undefined && (
          <SelectField
            label={t('partners.status')}
            hint={t('partners.statusHint')}
            options={[
              { value: 'active', label: t('partners.active') },
              { value: 'inactive', label: t('partners.inactive') },
            ]}
            {...register('status')}
          />
        )}
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={isSubmitting}>
          {isSubmitting
            ? t('action.saving')
            : t(partner === undefined ? 'partners.add' : 'action.save')}
        </Button>
        {partner !== undefined && (
          <Button variant="secondary" disabled={isSubmitting} onClick={onCancel}>
            {t('action.cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}
