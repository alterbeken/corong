import { useMutation, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { flushSync } from 'react-dom'
import { useController, useForm, useWatch } from 'react-hook-form'
import * as z from 'zod'

import { useChangeHeaders, useMe } from '../../app/useMe'
import { Button } from '../../components/Button'
import { ChoiceField } from '../../components/ChoiceField'
import { Confirm } from '../../components/Confirm'
import { DateTimeField } from '../../components/DateTimeField'
import { Notice } from '../../components/Notice'
import { SelectField } from '../../components/SelectField'
import { TextField } from '../../components/TextField'
import type { Api } from '../../lib/api/client'
import { ApiError, unwrap } from '../../lib/api/errors'
import { changeFailure, failureMessage } from '../../lib/api/failureMessage'
import { showFieldErrors } from '../../lib/api/showFieldErrors'
import { formatDateTime, formatNumber, formatRupiah } from '../../lib/format'
import { t } from '../../lib/i18n'
import { timezoneName, timezoneShort } from '../../lib/timezones'
import { countCharacters } from '../../lib/countCharacters'
import { zodResolver } from '../../lib/zodResolver'
import { amountField, parseAmount } from './amount'
import {
  isLostReason,
  maxReasonText,
  reasonOptions,
  reasonText,
  type LostReason,
} from './lostReasons'
import { leadChanged, type LeadDetail } from './queries'
import { nextStages, type Stage } from './stages'
import { isOutdated } from './steps'

const schema = z.object({
  stage: z.string().min(1, { error: () => t('field.pickOne') }),
  // Null until someone types. Until then the field shows what suits the stage.
  value_idr: amountField.nullable(),
  occurred_at: z.string(),
  // Null as long as no answer is picked.
  was_contacted: z.enum(['', 'yes', 'no']).nullable(),
  lost_reason: z.string().nullable(),
  lost_reason_text: z.string().trim(),
})

type Values = z.infer<typeof schema>

const schemaFor = (from: Stage) =>
  schema.superRefine((values, context) => {
    if (values.stage !== 'lost') return
    const refuse = (path: keyof Values, message: string) => {
      context.addIssue({ code: 'custom', path: [path], message })
    }
    if (from === 'new' && !values.was_contacted) refuse('was_contacted', t('field.pickOne'))
    const never = from === 'new' && values.was_contacted === 'no'
    if (!values.lost_reason || (never && values.lost_reason === 'no_reply'))
      refuse('lost_reason', t('field.pickOne'))
    if (
      values.lost_reason === 'other' &&
      countCharacters(values.lost_reason_text) > maxReasonText
    ) {
      refuse('lost_reason_text', t('lead.lostReasonTooLong'))
    }
  })

const fields = [
  'stage',
  'value_idr',
  'occurred_at',
  'was_contacted',
  'lost_reason',
  'lost_reason_text',
] as const

interface Move {
  stage: Stage
  value: number | undefined
  occurredAt: string | undefined
  // Only for a lead that is lost straight from new.
  wasContacted: boolean | undefined
  // Only for a lead that is lost.
  reason: LostReason | undefined
  reasonText: string | undefined
}

// The time as it was typed. It already is on the clock of this zone, so it is not turned
// into another one here.
const typedTime = (time: string, zone: string) =>
  `${formatDateTime(`${time}Z`, 'UTC')} ${timezoneShort(zone)}`

const isAbout = (error: unknown, field: string) =>
  error instanceof ApiError && error.fields.some((one) => one.field === field)

interface MoveFormProps {
  api: Api
  detail: LeadDetail
  // What is picked when it opens. Another one can still be picked.
  preset: Stage | undefined
  onMoved: (moved: LeadDetail) => void
  // The lead is no longer as the page shows it, so the form makes no sense anymore.
  onOutdated: (message: string) => void
  onClose: () => void
}

export function MoveForm({ api, detail, preset, onMoved, onOutdated, onClose }: MoveFormProps) {
  const { lead } = detail
  const headers = useChangeHeaders()
  const { organization } = useMe()
  const queryClient = useQueryClient()
  const [asking, setAsking] = useState<Move>()
  const next = nextStages(lead.stage)
  const { register, handleSubmit, setError, setFocus, control, formState } = useForm<Values>({
    resolver: zodResolver(schemaFor(lead.stage)),
    defaultValues: {
      stage: preset ?? '',
      value_idr: null,
      occurred_at: '',
      was_contacted: '',
      lost_reason: '',
      lost_reason_text: '',
    },
  })
  useEffect(() => {
    setFocus('stage')
  }, [setFocus])
  const { errors } = formState
  const [stage, reason, contacted] = useWatch({
    control,
    name: ['stage', 'lost_reason', 'was_contacted'],
  })
  const chosen = next.find((candidate) => candidate === stage)
  const winning = stage === 'won'
  const { field: value } = useController({ control, name: 'value_idr' })
  const estimate = winning && lead.value_idr !== null ? formatNumber(lead.value_idr) : ''
  const shownValue = value.value ?? estimate

  const move = useMutation({
    mutationFn: async ({ stage: to, value: amount, ...asked }: Move) =>
      unwrap(
        await api.POST('/api/v1/leads/{lead_id}/events', {
          headers,
          params: { path: { lead_id: lead.id } },
          body: {
            stage: to,
            // A win has to say that there is no value.
            value_idr: to === 'won' ? (amount ?? null) : amount,
            occurred_at: asked.occurredAt,
            was_contacted: asked.wasContacted,
            lost_reason: asked.reason,
            lost_reason_text: asked.reasonText,
          },
        }),
      ),
    onSuccess: async (moved) => {
      onMoved(moved)
      await leadChanged(queryClient, api, moved)
    },
    onError: async (error) => {
      // Someone else moved or deleted it. What the page shows is out of date. A lead
      // that is back in new needs an answer this form had no question for.
      const unasked = lead.stage !== 'new' && isAbout(error, 'was_contacted')
      if (unasked || isOutdated(error)) {
        await queryClient.invalidateQueries({ queryKey: ['leads'] })
        onOutdated(
          error instanceof ApiError && error.status === 404
            ? failureMessage(error)
            : t('lead.moveConflict'),
        )
        return
      }
      // The fields cannot take the focus while the question is open.
      flushSync(() => {
        setAsking(undefined)
      })
      if (!showFieldErrors(error, fields, setError)) {
        setError('root.server', { message: changeFailure(error) })
      }
    },
    onSettled: () => {
      setAsking(undefined)
    },
  })

  return (
    <>
      {errors.root?.server !== undefined && (
        <Notice tone="error">{errors.root.server.message}</Notice>
      )}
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
                lead.stage === 'new' && to === 'lost' ? values.was_contacted === 'yes' : undefined,
              reason:
                to === 'lost' && isLostReason(values.lost_reason ?? '')
                  ? (values.lost_reason as LostReason)
                  : undefined,
              reasonText:
                to === 'lost' && values.lost_reason === 'other'
                  ? values.lost_reason_text || undefined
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
          {stage === 'lost' && (
            <ChoiceField
              label={t('lead.lostReason')}
              // Nobody can leave a call unanswered that was never made.
              options={reasonOptions().filter(
                (one) => one.value !== 'no_reply' || contacted !== 'no',
              )}
              error={errors.lost_reason?.message}
              {...register('lost_reason')}
            />
          )}
          {stage === 'lost' && reason === 'other' && (
            <TextField
              label={t('lead.lostReasonText')}
              autoComplete="off"
              error={errors.lost_reason_text?.message}
              {...register('lost_reason_text')}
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
        <div className="flex flex-wrap gap-3">
          <Button type="submit" busy={asking !== undefined}>
            {t('lead.moveSubmit')}
          </Button>
          <Button variant="secondary" disabled={asking !== undefined} onClick={onClose}>
            {t('action.cancel')}
          </Button>
        </div>
      </form>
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
          {lead.stage === 'new' && !['contacted', 'lost'].includes(asking.stage) && (
            <p>{t('lead.moveFirstContact')}</p>
          )}
          {asking.stage === 'won' && (
            <p>
              {asking.value === undefined
                ? t('lead.moveNoValue')
                : t('lead.moveFinalValue', { value: formatRupiah(asking.value) })}
            </p>
          )}
          {asking.reason !== undefined && (
            <p>
              {t('lead.lostFact')}:{' '}
              {reasonText({ lost_reason: asking.reason, lost_reason_text: asking.reasonText })}
            </p>
          )}
          {asking.wasContacted !== undefined && (
            <p>{t(asking.wasContacted ? 'lead.moveContacted' : 'lead.moveNotContacted')}</p>
          )}
          <p>{t(asking.wasContacted === true ? 'lead.moveWarningTwice' : 'lead.moveWarning')}</p>
        </Confirm>
      )}
    </>
  )
}
