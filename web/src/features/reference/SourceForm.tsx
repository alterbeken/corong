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
import type { Source } from './queries'

const kinds = [
  'whatsapp',
  'website',
  'ads',
  'referral',
  'other',
] as const satisfies Source['kind'][]

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') })
    .max(80, { error: () => t('field.tooLong') }),
  kind: z.string().min(1, { error: () => t('field.pickOne') }),
})

interface SourceFormProps {
  api: Api
  // Changes this one, or adds a new one.
  source?: Source
  onSaved: (source: Source) => Promise<void>
  onCancel: () => void
}

export function SourceForm({ api, source, onSaved, onCancel }: SourceFormProps) {
  const headers = useChangeHeaders()
  const { register, handleSubmit, setError, reset, formState } = useForm<z.infer<typeof schema>>({
    resolver: zodResolver(schema),
    defaultValues: { name: source?.name ?? '', kind: source?.kind ?? '' },
  })
  const { errors, isSubmitting } = formState

  async function submit({ name, kind: chosen }: z.infer<typeof schema>) {
    const kind = kinds.find((candidate) => candidate === chosen)
    if (kind === undefined) return
    const body = { name, kind }
    try {
      const saved = unwrap(
        source === undefined
          ? await api.POST('/api/v1/sources', { headers, body })
          : await api.PATCH('/api/v1/sources/{source_id}', {
              headers,
              params: { path: { source_id: source.id } },
              body,
            }),
      )
      await onSaved(saved)
      if (source === undefined) reset()
    } catch (error) {
      if (showFieldErrors(error, ['name', 'kind'], setError)) return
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
        {source === undefined ? t('sources.add') : t('sources.edit', { name: source.name })}
      </h3>
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      <div className="grid max-w-2xl items-start gap-4 sm:grid-cols-2">
        <TextField
          label={t('reference.name')}
          autoComplete="off"
          hint={source === undefined ? undefined : t('reference.renameHint')}
          error={errors.name?.message}
          {...register('name')}
        />
        <SelectField
          label={t('sources.kind')}
          placeholder={t('sources.pickKind')}
          options={kinds.map((kind) => ({ value: kind, label: t(`kind.${kind}`) }))}
          error={errors.kind?.message}
          {...register('kind')}
        />
      </div>
      <div className="flex flex-wrap gap-3">
        <Button type="submit" busy={isSubmitting}>
          {isSubmitting
            ? t('action.saving')
            : t(source === undefined ? 'sources.add' : 'action.save')}
        </Button>
        {source !== undefined && (
          <Button variant="secondary" disabled={isSubmitting} onClick={onCancel}>
            {t('action.cancel')}
          </Button>
        )}
      </div>
    </form>
  )
}
