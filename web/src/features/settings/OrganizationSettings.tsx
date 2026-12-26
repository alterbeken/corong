import { useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { CheckboxField } from '../../components/CheckboxField'
import { Notice } from '../../components/Notice'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { t } from '../../lib/i18n'
import { clockShift, indonesianZones, timezoneName, timezoneShort } from '../../lib/timezones'
import { zodResolver } from '../../lib/zodResolver'
import { SettingsPage } from './SettingsPage'

const schema = z.object({
  name: z
    .string()
    .trim()
    .min(1, { error: () => t('field.required') })
    .max(120, { error: () => t('field.tooLong') }),
  timezone: z.string().min(1, { error: () => t('field.pickOne') }),
  store_contact_phones: z.boolean(),
})

type Values = z.infer<typeof schema>

// Chromium lists these places by an old name that the API does not know.
const renamed: Partial<Record<string, string>> = {
  'Africa/Asmera': 'Africa/Asmara',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Catamarca': 'America/Argentina/Catamarca',
  'America/Cordoba': 'America/Argentina/Cordoba',
  'America/Godthab': 'America/Nuuk',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Jujuy': 'America/Argentina/Jujuy',
  'America/Louisville': 'America/Kentucky/Louisville',
  'America/Mendoza': 'America/Argentina/Mendoza',
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Europe/Kiev': 'Europe/Kyiv',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Truk': 'Pacific/Chuuk',
}

function timezoneOptions(current: string) {
  const indonesian = indonesianZones()
  const known = new Set(indonesian.map(({ value }) => value))
  const listed = Intl.supportedValuesOf('timeZone').map((zone) => renamed[zone] ?? zone)
  // Not every browser has to know the one that is stored.
  const others = new Set([...listed, current])
  return [
    ...indonesian,
    ...[...others]
      .filter((zone) => !known.has(zone))
      .sort()
      .map((zone) => ({ value: zone, label: timezoneName(zone) })),
  ]
}

// Times are stored as moments, so another timezone only changes what the clock says.
function shiftWarning(from: string, to: string): string | undefined {
  const shift = clockShift(from, to)
  if (shift === undefined) return undefined
  const time = `${shift.after} ${timezoneShort(to)}`
  const days = {
    same: time,
    before: t('settings.dayBefore', { time }),
    after: t('settings.dayAfter', { time }),
  }
  return t('settings.timezoneShift', {
    before: `${shift.before} ${timezoneShort(from)}`,
    after: days[shift.day],
  })
}

function OrganizationForm({ api }: { api: Api }) {
  const { organization } = useMe()
  const headers = useChangeHeaders()
  const queryClient = useQueryClient()
  const [saved, setSaved] = useState(false)
  // Only read once: the list is long and does not change while someone types.
  const [timezones] = useState(() => timezoneOptions(organization.timezone))
  const { register, handleSubmit, setError, reset, control, formState } = useForm<Values>({
    resolver: zodResolver(schema),
    defaultValues: {
      name: organization.name,
      timezone: organization.timezone,
      store_contact_phones: organization.store_contact_phones,
    },
  })
  const { errors, isSubmitting, dirtyFields } = formState
  const zone = useWatch({ control, name: 'timezone' })
  const warning = shiftWarning(organization.timezone, zone)

  async function submit(values: Values) {
    setSaved(false)
    // Only what was changed here, or this would undo what someone else saved
    // since the page was opened.
    const body = {
      ...(dirtyFields.name === true && { name: values.name }),
      ...(dirtyFields.timezone === true && { timezone: values.timezone }),
      ...(dirtyFields.store_contact_phones === true && {
        store_contact_phones: values.store_contact_phones,
      }),
    }
    try {
      const { name, timezone, store_contact_phones } = unwrap(
        await api.PATCH('/api/v1/org', { headers, body }),
      )
      reset({ name, timezone, store_contact_phones })
      // The name is in the header, and the timezone moves the days of every report.
      await queryClient.invalidateQueries()
      setSaved(true)
    } catch (error) {
      if (showFieldErrors(error, ['name', 'timezone'], setError)) return
      setError('root.server', { message: failureMessage(error) })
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
      <TextField
        label={t('field.organizationName')}
        autoComplete="organization"
        error={errors.name?.message}
        {...register('name')}
      />
      <SelectField
        label={t('settings.timezone')}
        hint={t('settings.timezoneHint')}
        options={timezones}
        error={errors.timezone?.message}
        {...register('timezone')}
      />
      {/* Stays on the page, so screen readers notice when it is filled. */}
      <div role="status" className={warning === undefined ? 'sr-only' : ''}>
        {warning !== undefined && (
          <p className="max-w-prose rounded-unsur bg-catatan px-4 py-2.5">{warning}</p>
        )}
      </div>
      <CheckboxField
        label={t('settings.phones')}
        hint={t('settings.phonesHint')}
        {...register('store_contact_phones')}
      />
      {saved && <Notice>{t('settings.saved')}</Notice>}
      <div>
        <Button type="submit" busy={isSubmitting}>
          {t(isSubmitting ? 'action.saving' : 'action.save')}
        </Button>
      </div>
    </form>
  )
}

export function OrganizationSettings({ api }: { api: Api }) {
  return (
    <SettingsPage title={t('settings.organizationTitle')}>
      <Card as="div">
        <OrganizationForm api={api} />
      </Card>
    </SettingsPage>
  )
}
