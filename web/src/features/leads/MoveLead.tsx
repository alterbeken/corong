import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import { useController, useForm, useWatch } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { Card } from '../../components/Card'
import { ChoiceField } from '../../components/ChoiceField'
import { Confirm } from '../../components/Confirm'
import { DateTimeField } from '../../components/DateTimeField'
import { Notice } from '../../components/Notice'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { failureMessage } from '../../lib/api/failureMessage'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { formatDateTime, formatNumber, formatRupiah } from '../../lib/format'
import { t } from '../../lib/i18n'
import { timezoneName, timezoneShort } from '../../lib/timezones'
import { zodResolver } from '../../lib/zodResolver'
import { amountField, parseAmount } from './amount'
import { leadChanged, type LeadDetail } from './queries'
import { nextStages, type Stage } from './stages'

const schema = z.object({
  stage: z.string().min(1, { error: () => t('field.pickOne') }),
  // Null until someone types. Until then the field shows what suits the stage.
  value_idr: amountField.nullable(),
  occurred_at: z.string(),
  was_contacted: z.enum(['', 'yes', 'no']),
})

type Values = z.infer<typeof schema>

const schemaFromNew = schema.superRefine(({ stage, was_contacted: answer }, context) => {
  if (stage === 'lost' && answer === '') {
    context.addIssue({
      code: 'custom',
      path: ['was_contacted'],
      message: t('field.pickOne'),
    })
  }
})

const fields = ['stage', 'value_idr', 'occurred_at', 'was_contacted'] as const

interface Move {
  stage: Stage
  value: number | undefined
  occurredAt: string | undefined
  // Only for a lead that is lost straight from new.
  wasContacted: boolean | undefined
}

// The time as it was typed. It already is on the clock of this zone, so it is not turned
// into another one here.
const typedTime = (time: string, zone: string) =>
  `${formatDateTime(`${time}Z`, 'UTC')} ${timezoneShort(zone)}`

const isAbout = (error: unknown, field: string) =>
  error instanceof ApiError && error.fields.some((one) => one.field === field)

export function MoveLead({ api, detail }: { api: Api; detail: LeadDetail }) {
  const { lead, events } = detail
  const headers = useChangeHeaders()
  const { organization } = useMe()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<Move>()
  const next = nextStages(lead.stage)
  const { register, handleSubmit, reset, setError, control, formState } = useForm<Values>({
    resolver: zodResolver(lead.stage === 'new' ? schemaFromNew : schema),
    defaultValues: { stage: '', value_idr: null, occurred_at: '', was_contacted: '' },
  })
  const { errors } = formState
  const stage = useWatch({ control, name: 'stage' })
  const chosen = next.find((candidate) => candidate === stage)
  const winning = stage === 'won'
  const { field: value } = useController({ control, name: 'value_idr' })
  const estimate = winning && lead.value_idr !== null ? formatNumber(lead.value_idr) : ''
  const shownValue = value.value ?? estimate

  const move = useMutation({
    mutationFn: async ({ stage: to, value: amount, occurredAt, wasContacted }: Move) =>
      unwrap(
        await api.POST('/api/v1/leads/{lead_id}/events', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: {
            stage: to,
            // A win has to say that there is no value.
            value_idr: to === 'won' ? (amount ?? null) : amount,
            occurred_at: occurredAt,
            was_contacted: wasContacted,
          },
        }),
      ),
    onSuccess: async (moved) => {
      reset()
      await leadChanged(queryClient, api, moved)
    },
    onError: async (error) => {
      // Someone else moved or deleted it. What the page shows is out of date. A lead
      // that is back in new needs an answer this form had no question for.
      const unasked = lead.stage !== 'new' && isAbout(error, 'was_contacted')
      if (unasked || (error instanceof ApiError && [404, 409].includes(error.status))) {
        reset()
        await queryClient.invalidateQueries({ queryKey: ['leads'] })
        setError('root.server', {
          message:
            error instanceof ApiError && error.status === 404
              ? failureMessage(error)
              : t('lead.moveConflict'),
        })
        return
      }
      // The fields cannot take the focus while the question is open.
      flushSync(() => {
        setAsking(undefined)
      })
      if (!showFieldErrors(error, fields, setError)) {
        setError('root.server', { message: failureMessage(error) })
      }
    },
    onSettled: () => {
      setAsking(undefined)
    },
  })
  // The form may be gone by now, and the button that had the focus with it.
  const title = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (move.isSuccess) title.current?.focus()
  }, [move.isSuccess])
  // Not anymore once that move was undone.
  const moved = move.data?.events.at(-1)?.id === events.at(-1)?.id ? move.data : undefined

  return (
    <Card>
      <h2 ref={title} tabIndex={-1} className="text-title">
        {t('lead.move')}
      </h2>
      {moved !== undefined && (
        <Notice>{t('lead.moved', { to: t(`stage.${moved.lead.stage}`) })}</Notice>
      )}
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
      {next.length === 0 ? (
        <p>{t('lead.final')}</p>
      ) : (
        <form
          noValidate
          onSubmit={(event) =>
            void handleSubmit((values) => {
              const to = next.find((candidate) => candidate === values.stage)
              if (to === undefined) return
              move.reset()
              setAsking({
                stage: to,
                value: parseAmount(shownValue),
                occurredAt: values.occurred_at || undefined,
                wasContacted:
                  lead.stage === 'new' && to === 'lost'
                    ? values.was_contacted === 'yes'
                    : undefined,
              })
            })(event)
          }
          className="flex flex-col gap-4"
        >
          {/* What was asked about must not change while the question is open. */}
          <fieldset
            disabled={asking !== undefined}
            className="grid max-w-2xl min-w-0 items-start gap-4 sm:grid-cols-2"
          >
            <SelectField
              label={t('lead.moveTo')}
              hint={chosen && t(`stage.${chosen}.about`)}
              placeholder={t('lead.pickStage')}
              options={next.map((one) => ({ value: one, label: t(`stage.${one}`) }))}
              error={errors.stage?.message}
              {...register('stage')}
            />
            {lead.stage === 'new' && stage === 'lost' && (
              <ChoiceField
                label={t('lead.wasContacted')}
                options={[
                  { value: 'yes', label: t('lead.wasContactedYes') },
                  { value: 'no', label: t('lead.wasContactedNo') },
                ]}
                error={errors.was_contacted?.message}
                {...register('was_contacted')}
              />
            )}
            <TextField
              label={t(winning ? 'lead.finalValue' : 'lead.moveValue')}
              hint={t(winning ? 'lead.finalValueHint' : 'lead.moveValueHint')}
              inputMode="numeric"
              autoComplete="off"
              error={errors.value_idr?.message}
              {...value}
              value={shownValue}
              onChange={({ target }) => {
                // Emptied means no value for a won lead, and nothing typed for others.
                value.onChange(target.value === '' && !winning ? null : target.value)
              }}
            />
            <DateTimeField
              label={t('lead.moveTime')}
              hint={t('lead.moveTimeHint', { zone: timezoneName(organization.timezone) })}
              timeZone={organization.timezone}
              error={errors.occurred_at?.message}
              {...register('occurred_at')}
            />
          </fieldset>
          <div>
            <Button type="submit" busy={asking !== undefined}>
              {t('lead.moveSubmit')}
            </Button>
          </div>
        </form>
      )}
      {asking !== undefined && (
        <Confirm
          question={t('lead.moveQuestion', {
            from: t(`stage.${lead.stage}`),
            to: t(`stage.${asking.stage}`),
            time:
              asking.occurredAt === undefined
                ? t('lead.moveNow')
                : typedTime(asking.occurredAt, organization.timezone),
          })}
          action={
            move.isPending
              ? t('lead.moving')
              : t('lead.moveConfirm', { to: t(`stage.${asking.stage}`) })
          }
          cancel={t('action.cancel')}
          busy={move.isPending}
          onConfirm={() => {
            move.mutate(asking)
          }}
          onCancel={() => {
            setAsking(undefined)
          }}
        >
          {asking.stage === 'won' && (
            <p>
              {asking.value === undefined
                ? t('lead.moveNoValue')
                : t('lead.moveFinalValue', { value: formatRupiah(asking.value) })}
            </p>
          )}
          {asking.wasContacted !== undefined && (
            <p>{t(asking.wasContacted ? 'lead.moveContacted' : 'lead.moveNotContacted')}</p>
          )}
          <p>{t(asking.wasContacted === true ? 'lead.moveWarningTwice' : 'lead.moveWarning')}</p>
        </Confirm>
      )}
    </Card>
  )
}
